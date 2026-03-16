/**
 * lib/actions/gpt2-action.ts
 *
 * Permanent server-side action for the GPT 2 Article Writing pipeline step.
 *
 * This module replaces the temporary dev-gpt2-test route. It is the canonical
 * backend entry point for triggering a GPT 2 run for a given writer handoff.
 *
 * PHASE 6 USAGE:
 *   Import `runGpt2ForWriterHandoff` from this module inside a Next.js
 *   Server Action or an admin-only API route handler. Do not call it from
 *   client components or public website code.
 *
 *   Example (Next.js server action):
 *     'use server'
 *     import { runGpt2ForWriterHandoff } from '@/lib/actions/gpt2-action'
 *
 *     export async function triggerGpt2Action(writerHandoffId: string, actorId: string) {
 *       const result = await runGpt2ForWriterHandoff(writerHandoffId, actorId)
 *       if (!result.ok) return { error: result.error }
 *       return { draftId: result.data.draftId, versionId: result.data.versionId }
 *     }
 *
 * SERVER-ONLY:
 *   This module imports 'server-only' and uses the OpenAI API key + Supabase
 *   service role key from environment variables. It must never be imported in
 *   client components or any code included in the browser bundle.
 *
 * WHAT THIS MODULE DOES:
 *   1. Validates required environment variables (Supabase URL/key, OpenAI key).
 *   2. Fetches the writer_handoff row from Supabase.
 *   3. Builds the GPT 2 prompt from the handoff context.
 *   4. Calls the OpenAI API with json_schema response enforcement.
 *   5. Parses and validates the response JSON.
 *   6. Persists the result to: article_drafts, article_versions.
 *   7. Returns a structured typed result — no NextResponse, no HTTP concerns.
 *
 * WHAT IS NOT IN THIS MODULE:
 *   - HTTP routing (no NextResponse, no route handler)
 *   - Admin UI / form handling
 *   - Session authentication (Phase 6 will add actor auth before calling this)
 */

import 'server-only'
import OpenAI from 'openai'
import { createClient } from '@supabase/supabase-js'

import { GPT2_SYSTEM_PROMPT } from '@/lib/ai/gpt2-system'
import { GPT2_TEST_SCHEMA } from '@/lib/ai/gpt2-schema'
import { extractStructuredJsonPayload, parseGpt2Response } from '@/lib/ai/gpt2-parser'

// ─── Result types ─────────────────────────────────────────────────────────────

export interface Gpt2RunSuccess {
  ok: true
  data: {
    draftId: string
    versionId: string
    title: string | null
    slug: string | null
    model: string | null
    contentRequestId: string
    writerHandoffId: string
  }
}

export interface Gpt2RunFailure {
  ok: false
  error: string
  /** Optional extra details for server-side logging. */
  details?: string | null
  /** Phase of the pipeline where the failure occurred. */
  phase: 'env' | 'fetch_handoff' | 'openai' | 'parse' | 'persist_draft' | 'persist_version'
}

export type Gpt2RunResult = Gpt2RunSuccess | Gpt2RunFailure

interface ReviewedBriefKeyTakeaways {
  article_goal?: string | null
  questions_to_answer?: string[]
  recommended_outline?: Array<{ heading: string; description: string | null }>
  facts_to_include?: string[]
  cautions_or_evidence_gaps?: string[]
  source_summary?: string | null
  claim_verification_summary?: string | null
  key_questions?: string[]
  important_facts?: string[]
  cautions?: string[]
}

function asObject(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return value
    .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
    .map((v) => v.trim())
}

/**
 * Pull key keyword/tone lines from SEO direction text while keeping raw guidance.
 */
function buildKeywordStrategy(seoDirection: string | null): {
  raw_seo_direction: string | null
  primary_keyword: string | null
  secondary_keywords: string[]
} {
  if (!seoDirection) {
    return { raw_seo_direction: null, primary_keyword: null, secondary_keywords: [] }
  }

  const lines = seoDirection.split('\n').map((l) => l.trim())
  const primaryLine = lines.find((l) => l.toLowerCase().startsWith('primary keyword:'))
  const secondaryLine = lines.find((l) => l.toLowerCase().startsWith('secondary keywords:'))

  const primary_keyword = primaryLine
    ? primaryLine.slice(primaryLine.indexOf(':') + 1).trim() || null
    : null

  const secondary_keywords = secondaryLine
    ? secondaryLine
        .slice(secondaryLine.indexOf(':') + 1)
        .split(',')
        .map((k) => k.trim())
        .filter(Boolean)
    : []

  return {
    raw_seo_direction: seoDirection,
    primary_keyword,
    secondary_keywords,
  }
}

// ─── Environment resolution ───────────────────────────────────────────────────

interface ResolvedEnv {
  supabaseUrl: string
  supabaseServiceRoleKey: string
  openAiApiKey: string
  model: string
}

function resolveEnv(): { ok: true; env: ResolvedEnv } | { ok: false; error: string } {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
  const supabaseServiceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY
  const openAiApiKey = process.env.OPENAI_API_KEY?.trim()

  if (!supabaseUrl || !supabaseServiceRoleKey) {
    return { ok: false, error: 'Missing required Supabase server environment variables.' }
  }
  if (!openAiApiKey) {
    return { ok: false, error: 'Missing required OPENAI_API_KEY environment variable.' }
  }

  const configuredModel = process.env.OPENAI_MODEL_GPT2?.trim() ?? ''
  const model = configuredModel.length > 0 ? configuredModel : 'gpt-4.1'

  return {
    ok: true,
    env: {
      supabaseUrl,
      supabaseServiceRoleKey,
      openAiApiKey,
      model,
    },
  }
}

// ─── Public action ────────────────────────────────────────────────────────────

/**
 * Run the full GPT 2 Article Writing pipeline for a given writer handoff.
 *
 * @param writerHandoffId  UUID of the writer_handoffs row to process.
 * @param actorId          Optional UUID of the admin user triggering this run.
 *                         Stored for audit/logging (Phase 6). Pass null for automated runs.
 *
 * @returns Gpt2RunResult — discriminated union on the `ok` field.
 */
export async function runGpt2ForWriterHandoff(
  writerHandoffId: string,
  actorId?: string | null,
): Promise<Gpt2RunResult> {
  // ── 1. Resolve environment ─────────────────────────────────────────────────
  const envResult = resolveEnv()
  if (!envResult.ok) {
    return { ok: false, error: envResult.error, phase: 'env' }
  }
  const { supabaseUrl, supabaseServiceRoleKey, openAiApiKey, model } = envResult.env

  // Fresh per-call clients — avoids stale credentials in long-lived serverless containers.
  const supabase = createClient(supabaseUrl, supabaseServiceRoleKey)
  const openai = new OpenAI({ apiKey: openAiApiKey })

  // ── 2. Fetch the writer handoff ────────────────────────────────────────────
  const { data: writerHandoff, error: writerHandoffError } = await supabase
    .from('writer_handoffs')
    .select(`
      id,
      content_request_id,
      article_brief_id,
      handoff_status,
      handoff_summary,
      writing_instructions,
      metadata_guidance,
      image_direction
    `)
    .eq('id', writerHandoffId)
    .single()

  if (writerHandoffError || !writerHandoff) {
    return {
      ok: false,
      error: 'Failed to load writer handoff from Supabase.',
      details: writerHandoffError?.message ?? null,
      phase: 'fetch_handoff',
    }
  }

  // ── 3. Fetch full reviewed GPT 1 package ───────────────────────────────────
  const [briefResult, sourcesResult, claimsResult, requestResult] = await Promise.all([
    supabase
      .from('article_briefs')
      .select('id, brief_summary, angle, audience, search_intent, seo_direction, key_takeaways')
      .eq('id', writerHandoff.article_brief_id)
      .maybeSingle(),
    supabase
      .from('sources')
      .select('id, title, url, publisher, source_type, source_notes, credibility_status')
      .eq('article_brief_id', writerHandoff.article_brief_id)
      .order('created_at', { ascending: true }),
    supabase
      .from('claims')
      .select('id, claim_text, claim_type, verification_status, evidence_notes, display_order')
      .eq('article_brief_id', writerHandoff.article_brief_id)
      .order('display_order', { ascending: true, nullsFirst: false }),
    supabase
      .from('content_requests')
      .select('id, title, topic, content_goal, notes')
      .eq('id', writerHandoff.content_request_id)
      .maybeSingle(),
  ])

  if (briefResult.error || !briefResult.data) {
    return {
      ok: false,
      error: 'Failed to load reviewed GPT 1 brief package for GPT 2 input.',
      details: briefResult.error?.message ?? null,
      phase: 'fetch_handoff',
    }
  }

  const brief = briefResult.data
  const keyTakeaways = (brief.key_takeaways as ReviewedBriefKeyTakeaways | null) ?? null
  const metadataGuidance = asObject(writerHandoff.metadata_guidance)
  const keywordStrategy = buildKeywordStrategy(brief.seo_direction as string | null)
  const runId = globalThis.crypto?.randomUUID?.() ?? `run_${Date.now()}`

  const questionsToAnswer =
    keyTakeaways?.questions_to_answer?.length
      ? keyTakeaways.questions_to_answer
      : keyTakeaways?.key_questions ?? []
  const factsToInclude =
    keyTakeaways?.facts_to_include?.length
      ? keyTakeaways.facts_to_include
      : keyTakeaways?.important_facts ?? []
  const cautions =
    keyTakeaways?.cautions_or_evidence_gaps?.length
      ? keyTakeaways.cautions_or_evidence_gaps
      : keyTakeaways?.cautions ?? []

  // Mandatory drafting inputs from reviewed GPT 1 package.
  const gpt2DraftingInput = {
    content_request_id: writerHandoff.content_request_id,
    handoff_id: writerHandoff.id,
    run_id: runId,
    request_context: {
      title: requestResult.data?.title ?? null,
      topic: requestResult.data?.topic ?? null,
      content_goal: requestResult.data?.content_goal ?? null,
      notes: requestResult.data?.notes ?? null,
    },
    reviewed_gpt1_brief_package: {
      core_brief_summary: brief.brief_summary,
      article_goal: keyTakeaways?.article_goal ?? null,
      audience: brief.audience,
      search_intent: brief.search_intent,
      keyword_strategy: keywordStrategy,
      angle: brief.angle,
      recommended_outline: keyTakeaways?.recommended_outline ?? [],
      questions_to_answer: questionsToAnswer,
      facts_to_include: factsToInclude,
      cautions_or_evidence_gaps: cautions,
      source_summary: keyTakeaways?.source_summary ?? null,
      claim_verification_summary: keyTakeaways?.claim_verification_summary ?? null,
      concise_writer_brief: writerHandoff.handoff_summary,
      operational_instructions: writerHandoff.writing_instructions,
      image_direction: writerHandoff.image_direction,
      target_locale: typeof metadataGuidance?.target_locale === 'string' ? metadataGuidance.target_locale : 'en',
      preferred_structure: typeof metadataGuidance?.preferred_structure === 'string' ? metadataGuidance.preferred_structure : null,
      target_length: typeof metadataGuidance?.target_length === 'number' ? metadataGuidance.target_length : null,
    },
    source_claim_context: {
      sources: (sourcesResult.data ?? []).map((s) => ({
        title: s.title,
        url: s.url,
        publisher: s.publisher,
        source_type: s.source_type,
        source_notes: s.source_notes,
        credibility_status: s.credibility_status,
      })),
      claims: (claimsResult.data ?? []).map((c) => ({
        claim_text: c.claim_text,
        claim_type: c.claim_type,
        verification_status: c.verification_status,
        evidence_notes: c.evidence_notes,
      })),
    },
    drafting_quality_bar: {
      minimum_depth: 'publishable_blog_draft',
      avoid: ['generic filler', 'section repetition', 'unsupported certainty'],
      enforce: ['outline alignment', 'question coverage', 'fact incorporation', 'caution handling'],
    },
  }

  // ── 4. Build prompt input ──────────────────────────────────────────────────
  const input = [
    '=== REVIEWED GPT 1 PACKAGE FOR GPT 2 ===',
    '',
    JSON.stringify(gpt2DraftingInput, null, 2),
    '',
    '=== INSTRUCTION ===',
    'Write a complete, high-quality article package using the reviewed brief package above.',
    'Follow recommended_outline as the section backbone and answer all listed questions.',
    'Include listed facts, respect cautions/evidence gaps, and avoid unsupported claims.',
    'Return JSON only that matches the provided schema.',
  ].join('\n').trim()

  // ── 5. Call OpenAI ─────────────────────────────────────────────────────────
  let parsedRaw: unknown = null

  let modelUsed = model
  const buildRequest = (requestModel: string) => ({
    model: requestModel,
    instructions: GPT2_SYSTEM_PROMPT,
    input,
    text: {
      format: {
        type: 'json_schema' as const,
        name: GPT2_TEST_SCHEMA.name,
        schema: GPT2_TEST_SCHEMA.schema,
        strict: true,
      },
    },
  })

  try {
    const response = await openai.responses.create(buildRequest(modelUsed))
    parsedRaw = extractStructuredJsonPayload(response)
  } catch (err: unknown) {
    const firstMessage = err instanceof Error ? err.message : 'Unknown OpenAI error'
    const modelIssue = /model|not found|does not exist|do not have access|access to/i.test(firstMessage)

    // If configured model is unavailable, retry once with a broadly available fallback.
    if (modelIssue && modelUsed !== 'gpt-4o-mini') {
      try {
        modelUsed = 'gpt-4o-mini'
        const retryResponse = await openai.responses.create(buildRequest(modelUsed))
        parsedRaw = extractStructuredJsonPayload(retryResponse)
      } catch (retryErr: unknown) {
        const retryMessage = retryErr instanceof Error ? retryErr.message : 'Unknown OpenAI error'
        return {
          ok: false,
          error: `OpenAI request failed (model: ${model}).`,
          details: `Primary error: ${firstMessage} | Fallback (gpt-4o-mini) error: ${retryMessage}`,
          phase: 'openai',
        }
      }
    } else {
      return {
        ok: false,
        error: `OpenAI request failed (model: ${modelUsed}).`,
        details: firstMessage,
        phase: 'openai',
      }
    }
  }

  if (!parsedRaw) {
    return {
      ok: false,
      error: 'GPT 2 returned an empty or unparseable response.',
      details: 'No structured JSON payload was found in the OpenAI response.',
      phase: 'parse',
    }
  }

  // Runtime parser preserves rich body_structured and image_plan payloads.
  const parsedResult = parseGpt2Response(parsedRaw)
  if (!parsedResult.ok) {
    return {
      ok: false,
      error: parsedResult.error,
      details: parsedResult.details ?? null,
      phase: 'parse',
    }
  }
  const parsed = parsedResult.data

  // ── 6. Persist: article_drafts ─────────────────────────────────────────────
  const { data: upsertedDraft, error: upsertDraftError } = await supabase
    .from('article_drafts')
    .insert({
      content_request_id: writerHandoff.content_request_id,
      article_brief_id: writerHandoff.article_brief_id,
      writer_handoff_id: writerHandoff.id,
      draft_status: 'raw',
      title: parsed.article.title,
      slug: parsed.article.slug,
      excerpt: parsed.article.excerpt,
      body_raw: null,
      body_structured: parsed.body_structured,
      seo_title: parsed.article.seo_title,
      seo_description: parsed.article.seo_description,
      seo_keywords: parsed.article.seo_keywords,
      featured_image_plan: parsed.image_plan,
      metadata: {
        target_locale: parsed.article.target_locale,
        version_notes: parsed.article.version_notes,
        gpt2_run_id: parsed.run_id,
      },
      current_version_number: 1,
      created_by: actorId ?? null,
      updated_by: null,
      last_reviewed_at: null,
      last_reviewed_by: null,
      revision_reason: null,
      layout_id: null,
      payload_hash: null,
      run_id: null,
    })
    .select(`
      id,
      content_request_id,
      article_brief_id,
      writer_handoff_id,
      draft_status,
      title,
      slug
    `)
    .single()

  if (upsertDraftError || !upsertedDraft) {
    return {
      ok: false,
      error: 'GPT 2 ran successfully but failed to save article_drafts.',
      details: upsertDraftError?.message ?? null,
      phase: 'persist_draft',
    }
  }

  // ── 7. Persist: article_versions ──────────────────────────────────────────
  const { data: insertedVersion, error: insertVersionError } = await supabase
    .from('article_versions')
    .insert({
      article_draft_id: upsertedDraft.id,
      version_number: 1,
      version_status: 'raw',
      title: parsed.article.title,
      slug: parsed.article.slug,
      excerpt: parsed.article.excerpt,
      body_raw: null,
      body_structured: parsed.body_structured,
      seo_title: parsed.article.seo_title,
      seo_description: parsed.article.seo_description,
      seo_keywords: parsed.article.seo_keywords,
      featured_image_plan: parsed.image_plan,
      metadata: {
        target_locale: parsed.article.target_locale,
        gpt2_run_id: parsed.run_id,
      },
      version_notes: parsed.article.version_notes,
      created_by: actorId ?? null,
      layout_id: null,
      layout_key_snap: null,
    })
    .select(`
      id,
      article_draft_id,
      version_number,
      version_status,
      title,
      slug
    `)
    .single()

  if (insertVersionError || !insertedVersion) {
    return {
      ok: false,
      error: 'Draft was saved, but saving article_versions failed.',
      details: insertVersionError?.message ?? null,
      phase: 'persist_version',
    }
  }

  // ── 8. Return success ──────────────────────────────────────────────────────
  return {
    ok: true,
    data: {
      draftId: upsertedDraft.id,
      versionId: insertedVersion.id,
      title: upsertedDraft.title,
      slug: upsertedDraft.slug,
      model: modelUsed,
      contentRequestId: writerHandoff.content_request_id,
      writerHandoffId: writerHandoff.id,
    },
  }
}
