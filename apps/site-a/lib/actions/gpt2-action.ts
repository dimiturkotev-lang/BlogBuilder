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
import {
  prepareGpt2Regeneration,
  regenerateGpt2,
  startGpt2Run,
  validateGpt2Preflight,
} from '@shelly/ingestion/admin'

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
  phase: 'env' | 'fetch_handoff' | 'preflight' | 'openai' | 'parse' | 'ingest'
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

function logPreflightFailure(params: {
  contentRequestId: string
  handoffId: string
  triggerSource: string
  missingPrerequisites: string[]
  reason: string
}): void {
  console.warn(
    '[gpt2_preflight_failed]',
    JSON.stringify({
      event: 'gpt2_preflight_failed',
      content_request_id: params.contentRequestId,
      handoff_id: params.handoffId,
      trigger_source: params.triggerSource,
      missing_prerequisites: params.missingPrerequisites,
      reason: params.reason,
    }),
  )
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

  // ── 3. Shared GPT 2 preflight gate (before any OpenAI call) ──────────────
  const triggerSource = 'apps/site-a/lib/actions/gpt2-action.ts:runGpt2ForWriterHandoff'
  const preflight = await validateGpt2Preflight(supabase, {
    content_request_id: writerHandoff.content_request_id,
    handoff_id: writerHandoff.id,
    trigger_source: triggerSource,
  })

  if (!preflight.guard.allowed) {
    logPreflightFailure({
      contentRequestId: writerHandoff.content_request_id,
      handoffId: writerHandoff.id,
      triggerSource,
      missingPrerequisites: preflight.guard.missing_prerequisites ?? [],
      reason: preflight.guard.reason,
    })

    return {
      ok: false,
      error: 'GPT 2 preflight blocked: required lineage/context is missing.',
      details: preflight.guard.reason,
      phase: 'preflight',
    }
  }

  const regenerationGuard = await prepareGpt2Regeneration(
    supabase,
    writerHandoff.content_request_id,
    writerHandoff.id,
  )
  if (!regenerationGuard.guard.allowed) {
    return {
      ok: false,
      error: 'GPT 2 preflight blocked by regeneration guard.',
      details: regenerationGuard.guard.reason,
      phase: 'preflight',
    }
  }

  const shouldRegenerate = Boolean(regenerationGuard.context?.current_draft_id)

  // ── 4. Fetch full reviewed GPT 1 package ───────────────────────────────────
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
      comparison_style_gate_targets: {
        intro_min_prose_words: 100,
        min_body_comparison_markers: 3,
        min_conclusion_verdict_markers: 2,
        min_conclusion_recommendation_markers: 1,
      },
    },
  }

  // ── 5. Build prompt input ──────────────────────────────────────────────────
  const input = [
    '=== REVIEWED GPT 1 PACKAGE FOR GPT 2 ===',
    '',
    JSON.stringify(gpt2DraftingInput, null, 2),
    '',
    '=== INSTRUCTION ===',
    'Write a complete, high-quality article package using the reviewed brief package above.',
    'Follow recommended_outline as the section backbone and answer all listed questions.',
    'Include listed facts, respect cautions/evidence gaps, and avoid unsupported claims.',
    'For comparison-style topics (vs/alternatives/best-for), prioritize trade-off analysis in narrative prose, not feature lists.',
    'For comparison-style topics, satisfy these depth targets in the generated content:',
    '- intro should include at least ~100 words of narrative context;',
    '- body should include at least 3 explicit comparison reasoning signals (compared/whereas/in contrast/however/trade-off/better fit/stronger/weaker);',
    '- conclusion should include at least 2 verdict synthesis markers (overall/bottom line/ultimately/therefore/as a result/that said);',
    '- conclusion should include at least 1 direct recommendation phrase (we recommend/choose/go with/best for/ideal for).',
    'Return JSON only that matches the provided schema.',
  ].join('\n').trim()

  // ── 6. Call OpenAI ─────────────────────────────────────────────────────────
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

  // ── 7. Persist via shared ingestion action path ───────────────────────────
  const actionResult = shouldRegenerate
    ? await regenerateGpt2(
        supabase,
        {
          content_request_id: writerHandoff.content_request_id,
          handoff_id: writerHandoff.id,
          new_payload: {
            ...parsed,
            content_request_id: writerHandoff.content_request_id,
            handoff_id: writerHandoff.id,
            force_new_version: true,
          },
        },
        actorId ?? null,
      )
    : await startGpt2Run(
        supabase,
        {
          content_request_id: writerHandoff.content_request_id,
          handoff_id: writerHandoff.id,
          payload: parsed,
        },
        actorId ?? null,
      )

  if (actionResult.action_blocked) {
    return {
      ok: false,
      error: 'GPT 2 ingestion was blocked by guard checks.',
      details: actionResult.guard.reason,
      phase: 'ingest',
    }
  }

  if (!actionResult.result.success) {
    return {
      ok: false,
      error: 'GPT 2 output failed shared ingestion validation/persistence.',
      details: `${actionResult.result.error_code}: ${actionResult.result.message}`,
      phase: 'ingest',
    }
  }

  // ── 8. Return success ──────────────────────────────────────────────────────
  return {
    ok: true,
    data: {
      draftId: actionResult.result.data.draft_id,
      versionId: actionResult.result.data.version_id,
      title: parsed.article.title,
      slug: parsed.article.slug,
      model: modelUsed,
      contentRequestId: writerHandoff.content_request_id,
      writerHandoffId: writerHandoff.id,
    },
  }
}
