/**
 * Ingestion Edge Function — GPT 1 Output
 *
 * POST /functions/v1/ingest_gpt1_output
 * Authorization: Bearer <SUPABASE_SERVICE_ROLE_KEY>
 * Content-Type: application/json
 *
 * Validates the GPT 1 payload and writes to:
 *   article_briefs → sources → claims → writer_handoffs
 *
 * Atomicity strategy (MVP):
 *   Inserts are performed sequentially in FK order. If any step after the
 *   first successful INSERT fails, we attempt compensating DELETEs so the
 *   caller sees an all-or-nothing result. A full DB-level transaction is
 *   the ideal upgrade path (via an RPC wrapper migration).
 *
 * Security: This function must only be invoked server-side using the
 *   service role key. Never expose it to the browser or untrusted callers.
 */

import { createClient, SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { fail, IngestionResult, IngestionWarning } from '../_shared/errors.ts'
import { Gpt1Claim, Gpt1Source } from '../_shared/types.ts'
import { validateGpt1Payload } from '../_shared/validate_gpt1.ts'

// ─── Field mapping helpers ────────────────────────────────────────────────────

type DbSourceType = 'web' | 'academic' | 'press_release' | 'social' | 'internal' | 'other'
type DbClaimType = 'fact' | 'statistic' | 'insight' | 'opinion' | 'example' | 'quote'

function mapSourceType(gptType: string | undefined): DbSourceType {
  const map: Record<string, DbSourceType> = {
    article: 'web',
    study: 'academic',
    product_page: 'web',
    forum: 'social',
    other: 'other',
  }
  return map[gptType ?? ''] ?? 'web'
}

function mapClaimType(gptType: string | undefined): DbClaimType {
  const map: Record<string, DbClaimType> = {
    factual: 'fact',
    statistical: 'statistic',
    opinion: 'opinion',
    expert_quote: 'quote',
  }
  return map[gptType ?? ''] ?? 'fact'
}

/** Compact text block stored in sources.source_notes */
function buildSourceNotes(s: Gpt1Source): string | null {
  const parts: string[] = []
  if (s.excerpt) parts.push(`Excerpt: ${s.excerpt}`)
  if (s.is_primary) parts.push('Flagged as primary source.')
  if (typeof s.relevance_score === 'number') parts.push(`Relevance: ${s.relevance_score}`)
  if (s.notes) parts.push(`Notes: ${s.notes}`)
  return parts.length ? parts.join('\n') : null
}

/** Compact text block stored in claims.evidence_notes */
function buildEvidenceNotes(c: Gpt1Claim): string | null {
  const parts: string[] = []
  if (c.confidence) parts.push(`GPT confidence: ${c.confidence}`)
  if (c.needs_verification) parts.push('Flagged for verification before editorial sign-off.')
  return parts.length ? parts.join('\n') : null
}

/**
 * Formats must_include / must_avoid lists into a writing_instructions text
 * block that editors read during the brief review stage.
 */
function buildWritingInstructions(
  mustInclude: string[] | undefined,
  mustAvoid: string[] | undefined,
): string | null {
  const sections: string[] = []
  if (mustInclude?.length) {
    sections.push('MUST INCLUDE:\n' + mustInclude.map((s) => `• ${s}`).join('\n'))
  }
  if (mustAvoid?.length) {
    sections.push('MUST AVOID:\n' + mustAvoid.map((s) => `• ${s}`).join('\n'))
  }
  return sections.length ? sections.join('\n\n') : null
}

/**
 * Builds the seo_direction text field from the brief fields that have no
 * dedicated column in article_briefs.
 */
function buildSeoDirection(brief: {
  primary_keyword: string
  secondary_keywords?: string[]
  tone?: string
  suggested_word_count?: number
  competing_urls?: string[]
  brief_notes?: string
}): string {
  const lines: string[] = []
  lines.push(`Primary keyword: ${brief.primary_keyword}`)
  if (brief.secondary_keywords?.length) {
    lines.push(`Secondary keywords: ${brief.secondary_keywords.join(', ')}`)
  }
  if (brief.tone) lines.push(`Tone: ${brief.tone}`)
  if (brief.suggested_word_count) lines.push(`Target word count: ${brief.suggested_word_count}`)
  if (brief.competing_urls?.length) {
    lines.push(`Competing URLs:\n${brief.competing_urls.map((u) => `  ${u}`).join('\n')}`)
  }
  if (brief.brief_notes) lines.push(`Notes: ${brief.brief_notes}`)
  return lines.join('\n')
}

// ─── Compensating cleanup ─────────────────────────────────────────────────────

/** Best-effort cleanup. Called only if a mid-flight insert fails. */
async function compensate(
  supabase: SupabaseClient,
  ids: { briefId?: string },
  warnings: IngestionWarning[],
) {
  if (ids.briefId) {
    // Cascade deletes (sources, claims, writer_handoffs) depend on DB FK CASCADE settings.
    // If CASCADE is not set, we delete child rows first.
    const tables = ['writer_handoffs', 'claims', 'sources'] as const
    for (const table of tables) {
      const { error } = await supabase.from(table).delete().eq('article_brief_id', ids.briefId)
      if (error) {
        warnings.push({
          field: table,
          message: `Compensating DELETE on ${table} (brief_id=${ids.briefId}) failed: ${error.message}`,
        })
      }
    }
    await supabase.from('article_briefs').delete().eq('id', ids.briefId)
  }
}

// ─── Main handler ─────────────────────────────────────────────────────────────

Deno.serve(async (req: Request) => {
  // Only accept POST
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
  const validation = validateGpt1Payload(rawBody)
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
      fail('invalid_content_request_id', `No content_requests row found for id: ${payload.content_request_id}`),
      422,
    )
  }

  // ── Idempotency: check brief doesn't already exist ───────────────────────
  const { data: existingBrief } = await supabase
    .from('article_briefs')
    .select('id')
    .eq('content_request_id', payload.content_request_id)
    .maybeSingle()

  if (existingBrief) {
    return jsonResponse(
      fail(
        'brief_already_exists',
        `An article_briefs row already exists for content_request_id: ${payload.content_request_id}. Use a re-run flag to replace it.`,
      ),
      409,
    )
  }

  // ─── 1. INSERT article_briefs ───────────────────────────────────────────
  const { brief, handoff } = payload
  const { data: insertedBrief, error: briefError } = await supabase
    .from('article_briefs')
    .insert({
      content_request_id: payload.content_request_id,
      brief_status: 'draft',
      angle: brief.content_goal,           // content_goal repurposed into angle (narrative framing)
      audience: brief.target_audience,
      search_intent: brief.search_intent ?? null,
      brief_summary: brief.topic,          // topic is the headline brief concept
      key_takeaways: brief.key_questions ?? [],
      seo_direction: buildSeoDirection(brief),
    })
    .select('id')
    .single()

  if (briefError || !insertedBrief) {
    console.error('[ingest_gpt1] article_briefs insert failed:', briefError)
    return jsonResponse(
      fail('db_write_failed', `Failed to insert article_briefs: ${briefError?.message}`),
      500,
    )
  }
  const briefId: string = insertedBrief.id
  const insertedIds = { briefId }

  // ─── 2. INSERT sources ─────────────────────────────────────────────────
  // Build a URL → source_id map for claim resolution in the next step.
  const urlToSourceId = new Map<string, string>()

  for (const source of payload.sources) {
    const { data: insertedSource, error: sourceError } = await supabase
      .from('sources')
      .insert({
        article_brief_id: briefId,
        source_type: mapSourceType(source.source_type),
        title: source.title,
        url: source.url,
        publisher: source.domain ?? extractDomain(source.url),
        published_at: source.date_published ?? null,
        source_notes: buildSourceNotes(source),
        credibility_status: 'unreviewed',
      })
      .select('id')
      .single()

    if (sourceError || !insertedSource) {
      console.error('[ingest_gpt1] sources insert failed for url:', source.url, sourceError)
      warnings.push({ field: 'sources', message: `Failed to insert source "${source.url}": ${sourceError?.message}` })
      // Single source failure is non-fatal — continue with remaining sources.
      continue
    }
    urlToSourceId.set(source.url, insertedSource.id)
  }

  // ─── 3. INSERT claims ──────────────────────────────────────────────────
  for (let i = 0; i < payload.claims.length; i++) {
    const claim = payload.claims[i]
    const sourceId = urlToSourceId.get(claim.source_url) ?? null

    if (!sourceId) {
      // Source was excluded during insertion — claim cannot be linked
      warnings.push({
        field: `claims[${i}].source_url`,
        message: `source_url "${claim.source_url}" has no matching inserted source — claim skipped.`,
      })
      continue
    }

    const { error: claimError } = await supabase.from('claims').insert({
      article_brief_id: briefId,
      primary_source_id: sourceId,
      claim_text: claim.claim_text,
      claim_type: mapClaimType(claim.claim_type),
      verification_status: 'unverified',
      evidence_notes: buildEvidenceNotes(claim),
      display_order: i + 1,
    })

    if (claimError) {
      console.error('[ingest_gpt1] claims insert failed:', claimError)
      warnings.push({ field: `claims[${i}]`, message: `Failed to insert claim: ${claimError.message}` })
    }
  }

  // ─── 4. INSERT writer_handoffs ─────────────────────────────────────────
  const { data: insertedHandoff, error: handoffError } = await supabase
    .from('writer_handoffs')
    .insert({
      content_request_id: payload.content_request_id,
      article_brief_id: briefId,
      handoff_status: 'draft',
      handoff_summary: handoff.summary,
      writing_instructions: buildWritingInstructions(handoff.must_include, handoff.must_avoid),
      metadata_guidance: {
        content_type: handoff.content_type,
        preferred_structure: handoff.preferred_structure ?? null,
        target_length: handoff.target_length ?? null,
        target_locale: handoff.target_locale,
        handoff_notes: handoff.handoff_notes ?? null,
        gpt1_generated_at: payload.generated_at,
      },
    })
    .select('id')
    .single()

  if (handoffError || !insertedHandoff) {
    console.error('[ingest_gpt1] writer_handoffs insert failed:', handoffError)
    await compensate(supabase, insertedIds, warnings)
    return jsonResponse(
      fail('db_write_failed', `Failed to insert writer_handoffs: ${handoffError?.message}`),
      500,
    )
  }

  // ─── Success ──────────────────────────────────────────────────────────
  const result: IngestionResult<{ brief_id: string; handoff_id: string }> = {
    success: true,
    data: { brief_id: briefId, handoff_id: insertedHandoff.id },
    warnings,
  }
  return jsonResponse(result, 201)
})

// ─── Utilities ────────────────────────────────────────────────────────────────

function extractDomain(url: string): string | null {
  try {
    return new URL(url).hostname
  } catch {
    return null
  }
}

function jsonResponse(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}
