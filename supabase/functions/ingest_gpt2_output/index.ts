/**
 * Ingestion Edge Function — GPT 2 Output
 *
 * POST /functions/v1/ingest_gpt2_output
 * Authorization: Bearer <SUPABASE_SERVICE_ROLE_KEY>
 * Content-Type: application/json
 *
 * Validates the GPT 2 payload and writes to:
 *   article_drafts (status: "raw")
 *   article_versions (version 1 — immutable snapshot of the initial draft)
 *
 * Atomicity strategy (MVP):
 *   Inserts article_drafts first, then article_versions. If the version
 *   insert fails, the draft row is deleted as a compensating action.
 *   No partial state is left in the database on failure.
 *
 * Security: Service role key only. Never expose to unauthenticated callers.
 */

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { fail, IngestionResult, IngestionWarning } from '../_shared/errors.ts'
import { validateGpt2Payload } from '../_shared/validate_gpt2.ts'

// ─── Main handler ─────────────────────────────────────────────────────────────

Deno.serve(async (req: Request) => {
  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), { status: 405 })
  }

  const warnings: IngestionWarning[] = []

  // ── Parse body ──────────────────────────────────────────────────────────
  let rawBody: unknown
  try {
    rawBody = await req.json()
  } catch {
    return jsonResponse(fail('invalid_payload_shape', 'Request body is not valid JSON.'), 400)
  }

  // ── Validate payload ────────────────────────────────────────────────────
  const validation = validateGpt2Payload(rawBody)
  if (!validation.ok) {
    return jsonResponse(validation, 422)
  }
  warnings.push(...validation.warnings)
  const { payload } = validation

  // ── Supabase client (service role) ──────────────────────────────────────
  const supabaseUrl = Deno.env.get('SUPABASE_URL')!
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
  const supabase = createClient(supabaseUrl, serviceKey)

  // ── FK: verify content_request exists ───────────────────────────────────
  const { data: contentRequest, error: crError } = await supabase
    .from('content_requests')
    .select('id')
    .eq('id', payload.content_request_id)
    .maybeSingle()

  if (crError || !contentRequest) {
    return jsonResponse(
      fail(
        'invalid_content_request_id',
        `No content_requests row found for id: ${payload.content_request_id}`,
      ),
      422,
    )
  }

  // ── FK: verify handoff exists and belongs to this content_request ────────
  const { data: handoff, error: handoffError } = await supabase
    .from('writer_handoffs')
    .select('id, content_request_id, article_brief_id')
    .eq('id', payload.handoff_id)
    .maybeSingle()

  if (handoffError || !handoff) {
    return jsonResponse(
      fail('invalid_handoff_id', `No writer_handoffs row found for id: ${payload.handoff_id}`),
      422,
    )
  }

  if (handoff.content_request_id !== payload.content_request_id) {
    return jsonResponse(
      fail(
        'handoff_request_mismatch',
        `handoff_id ${payload.handoff_id} belongs to content_request_id ${handoff.content_request_id}, ` +
          `not to the provided content_request_id ${payload.content_request_id}.`,
      ),
      422,
    )
  }

  // ── Idempotency: check draft doesn't already exist ───────────────────────
  const { data: existingDraft } = await supabase
    .from('article_drafts')
    .select('id')
    .eq('content_request_id', payload.content_request_id)
    .maybeSingle()

  if (existingDraft && !payload.force_new_version) {
    return jsonResponse(
      fail(
        'draft_already_exists',
        `An article_drafts row already exists for content_request_id: ${payload.content_request_id}. ` +
          `Include "force_new_version": true to create an additional version instead.`,
      ),
      409,
    )
  }

  const { article, body_structured, image_plan } = payload

  // Warn if layout_hint is present — we don't validate against the DB layouts
  // table during ingestion (advisory only). The editorial team handles binding.
  if (body_structured.layout_hint) {
    warnings.push({
      field: 'body_structured.layout_hint',
      message: `Layout hint "${body_structured.layout_hint}" is advisory. An editor must assign the hard layout_id FK before layout_approved.`,
    })
  }

  // Compute effective SEO fields with fallback defaults (per contract spec)
  const effectiveSeoTitle = article.seo_title?.trim() || article.title
  const effectiveSeoDescription = article.seo_description?.trim() || article.excerpt
  const effectiveSeoKeywords = article.seo_keywords ?? []

  // Shared metadata stored on both draft and version
  const gptMetadata = {
    target_locale: article.target_locale,
    gpt2_generated_at: payload.generated_at,
    contract_version: payload.contract_version,
    handoff_id: payload.handoff_id,
  }

  // ─── 1. INSERT article_drafts ───────────────────────────────────────────
  const draftPayload = {
    content_request_id: payload.content_request_id,
    article_brief_id: handoff.article_brief_id,
    writer_handoff_id: payload.handoff_id,
    draft_status: 'raw',
    title: article.title,
    slug: article.slug,
    excerpt: article.excerpt,
    body_structured: body_structured,
    seo_title: effectiveSeoTitle,
    seo_description: effectiveSeoDescription,
    seo_keywords: effectiveSeoKeywords,
    featured_image_plan: image_plan.length > 0 ? image_plan : null,
    metadata: gptMetadata,
    current_version_number: 1,
    layout_id: null,
  }

  const { data: insertedDraft, error: draftInsertError } = await supabase
    .from('article_drafts')
    .insert(draftPayload)
    .select('id')
    .single()

  if (draftInsertError || !insertedDraft) {
    console.error('[ingest_gpt2] article_drafts insert failed:', draftInsertError)
    return jsonResponse(
      fail('db_write_failed', `Failed to insert article_drafts: ${draftInsertError?.message}`),
      500,
    )
  }
  const draftId: string = insertedDraft.id

  // ─── 2. INSERT article_versions (version 1 — immutable snapshot) ────────
  //
  // This is the first version: the raw GPT 2 output exactly as ingested.
  // Every subsequent editor save creates a new version (2, 3 …).
  // article_drafts.current_version_number stays in sync with the latest
  // version_number — it is set to 1 at draft creation above.
  //
  const versionPayload = {
    article_draft_id: draftId,
    version_number: 1,
    version_status: 'raw',
    title: article.title,
    slug: article.slug,
    excerpt: article.excerpt,
    body_structured: body_structured,   // immutable snapshot — never changes
    seo_title: effectiveSeoTitle,
    seo_description: effectiveSeoDescription,
    seo_keywords: effectiveSeoKeywords,
    featured_image_plan: image_plan.length > 0 ? image_plan : null,
    metadata: gptMetadata,
    version_notes: article.version_notes ?? 'Initial GPT 2 draft. Awaiting editorial review.',
    layout_id: null,
    layout_key_snap: body_structured.layout_hint ?? null,
    created_by: null,
  }

  const { data: insertedVersion, error: versionInsertError } = await supabase
    .from('article_versions')
    .insert(versionPayload)
    .select('id')
    .single()

  if (versionInsertError || !insertedVersion) {
    console.error('[ingest_gpt2] article_versions insert failed:', versionInsertError)
    // Compensating: delete the draft so nothing is partially written
    await supabase.from('article_drafts').delete().eq('id', draftId)
    return jsonResponse(
      fail(
        'db_write_failed',
        `Failed to insert article_versions (version 1): ${versionInsertError?.message}`,
      ),
      500,
    )
  }

  // ─── Success ──────────────────────────────────────────────────────────
  const result: IngestionResult<{ draft_id: string; version_id: string }> = {
    success: true,
    data: { draft_id: draftId, version_id: insertedVersion.id },
    warnings,
  }
  return jsonResponse(result, 201)
})

// ─── Utilities ────────────────────────────────────────────────────────────────

function jsonResponse(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}
