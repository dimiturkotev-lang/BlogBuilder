/**
 * lib/actions/gpt1-action.ts
 *
 * Permanent server-side action for the GPT 1 Research & Brief pipeline step.
 *
 * This module replaces the temporary dev-gpt1-test route. It is the canonical
 * backend entry point for triggering a GPT 1 run for a given content request.
 *
 * PHASE 6 USAGE:
 *   Import `runGpt1ForContentRequest` from this module inside a Next.js
 *   Server Action or an admin-only API route handler. Do not call it from
 *   client components or public website code.
 *
 *   Example (Next.js server action):
 *     'use server'
 *     import { runGpt1ForContentRequest } from '@/lib/actions/gpt1-action'
 *
 *     export async function triggerGpt1Action(contentRequestId: string, actorId: string) {
 *       const result = await runGpt1ForContentRequest(contentRequestId, actorId)
 *       if (!result.ok) return { error: result.error }
 *       return { briefId: result.data.briefId, handoffId: result.data.handoffId }
 *     }
 *
 * SERVER-ONLY:
 *   This module imports 'server-only' and uses the OpenAI API key + Supabase
 *   service role key from environment variables. It must never be imported in
 *   client components or any code included in the browser bundle.
 *
 * WHAT THIS MODULE DOES:
 *   1. Validates required environment variables (Supabase URL/key, OpenAI key).
 *   2. Fetches the content_request row from Supabase.
 *   3. Builds the GPT 1 prompt from the content request context.
 *   4. Calls the OpenAI API with json_schema response enforcement.
 *   5. Parses and validates the response JSON.
 *   6. Persists the result to: article_briefs, sources, claims, writer_handoffs.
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

import { GPT1_SYSTEM_PROMPT } from '@/lib/ai/gpt1-system'
import { GPT1_SCHEMA } from '@/lib/ai/gpt1-schema'
import { parseGpt1Response } from '@/lib/ai/gpt1-parser'

// ─── Result types ─────────────────────────────────────────────────────────────

export interface Gpt1RunSuccess {
  ok: true
  data: {
    briefId: string
    handoffId: string
    sourceCount: number
    claimCount: number
    model: string | null
    contentRequestId: string
  }
}

export interface Gpt1RunFailure {
  ok: false
  error: string
  /** Optional extra details for server-side logging. */
  details?: string | null
  /** Phase of the pipeline where the failure occurred. */
  phase: 'env' | 'fetch_request' | 'openai' | 'parse' | 'persist_brief' | 'persist_sources' | 'persist_claims' | 'persist_handoff'
}

export type Gpt1RunResult = Gpt1RunSuccess | Gpt1RunFailure

// ─── Environment resolution ───────────────────────────────────────────────────

interface ResolvedEnv {
  supabaseUrl: string
  supabaseServiceRoleKey: string
  openAiApiKey: string
  model: string
}

/**
 * Safely extract the structured JSON payload from a Responses API result.
 *
 * Why this exists:
 * - `output_text` can be empty in some response shapes even when the model
 *   emitted structured JSON in message content.
 * - We need a resilient extractor so GPT 1 re-runs do not fail on transport
 *   shape differences when the payload is otherwise valid.
 */
function extractStructuredJsonPayload(response: unknown): unknown | null {
  const r = response as {
    output_text?: unknown
    output?: Array<{
      type?: string
      content?: Array<{
        type?: string
        text?: unknown
        parsed?: unknown
        json?: unknown
      }>
    }>
  }

  // Primary path: concatenated plain text output.
  if (typeof r.output_text === 'string' && r.output_text.trim().length > 0) {
    try {
      return JSON.parse(r.output_text)
    } catch {
      // Fall through to content-level extraction below.
    }
  }

  // Fallback path: inspect message content parts for parsed/json/text output.
  if (!Array.isArray(r.output)) return null

  for (const item of r.output) {
    if (item?.type !== 'message' || !Array.isArray(item.content)) continue

    for (const content of item.content) {
      if (content == null || typeof content !== 'object') continue

      if (content.type === 'output_text') {
        if (content.parsed && typeof content.parsed === 'object') {
          return content.parsed
        }
        if (typeof content.text === 'string' && content.text.trim().length > 0) {
          try {
            return JSON.parse(content.text)
          } catch {
            // Keep scanning other content chunks.
          }
        }
      }

      if ('json' in content && content.json && typeof content.json === 'object') {
        return content.json
      }
    }
  }

  return null
}

function resolveEnv(): { ok: true; env: ResolvedEnv } | { ok: false; error: string } {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
  const supabaseServiceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY
  const openAiApiKey = process.env.OPENAI_API_KEY

  if (!supabaseUrl || !supabaseServiceRoleKey) {
    return { ok: false, error: 'Missing required Supabase server environment variables.' }
  }
  if (!openAiApiKey) {
    return { ok: false, error: 'Missing required OPENAI_API_KEY environment variable.' }
  }

  return {
    ok: true,
    env: {
      supabaseUrl,
      supabaseServiceRoleKey,
      openAiApiKey,
      model: process.env.OPENAI_MODEL_GPT1 ?? 'gpt-4.1',
    },
  }
}

// ─── Persistence helpers ────────────────────────────────────────────────────────
// These functions are defined here (not imported from @shelly/ingestion) because
// the live admin action owns its own DB write path. If the packages/ai runner is
// promoted to the live path in a future phase, these helpers should be removed
// in favour of the mapper functions in packages/ingestion/src/mappers/gpt1-mapper.ts.

type DbSearchIntent = 'informational' | 'commercial' | 'transactional' | 'navigational' | 'comparison'
type DbSourceType = 'web' | 'academic' | 'press_release' | 'social' | 'internal' | 'other'
type DbClaimType = 'fact' | 'statistic' | 'insight' | 'opinion' | 'example' | 'quote'

function toSearchIntent(s: string | null | undefined): DbSearchIntent | null {
  const valid: DbSearchIntent[] = ['informational', 'commercial', 'transactional', 'navigational', 'comparison']
  return s && (valid as string[]).includes(s) ? s as DbSearchIntent : null
}

function toSourceType(s: string | null | undefined): DbSourceType {
  const map: Record<string, DbSourceType> = {
    article: 'web', study: 'academic', product_page: 'web', forum: 'social', other: 'other',
  }
  return (s != null && map[s]) ? map[s]! : 'web'
}

function toClaimType(s: string | null | undefined): DbClaimType {
  const map: Record<string, DbClaimType> = {
    factual: 'fact', statistical: 'statistic', opinion: 'opinion', expert_quote: 'quote',
  }
  return (s != null && map[s]) ? map[s]! : 'fact'
}

/** Build the seo_direction text block from brief SEO fields. */
function buildSeoDirection(brief: {
  primary_keyword?: string
  secondary_keywords?: string[]
  angle?: string
  audience?: string
  tone?: string | null
  suggested_word_count?: number | null
  competing_urls?: string[]
} | undefined): string | null {
  if (!brief?.primary_keyword) return null
  const lines: string[] = [`Primary keyword: ${brief.primary_keyword}`]
  if (brief.secondary_keywords?.length) lines.push(`Secondary keywords: ${brief.secondary_keywords.join(', ')}`)
  if (brief.audience) lines.push(`Audience: ${brief.audience}`)
  if (brief.angle) lines.push(`Angle: ${brief.angle}`)
  if (brief.tone) lines.push(`Tone: ${brief.tone}`)
  if (brief.suggested_word_count) lines.push(`Target word count: ${brief.suggested_word_count}`)
  if (brief.competing_urls?.length) lines.push(`Competing URLs:\n${brief.competing_urls.map((u) => `  ${u}`).join('\n')}`)
  return lines.join('\n')
}

/**
 * Build the key_takeaways JSONB from the richer brief fields that don't have
 * dedicated columns in article_briefs. Stores structured editorial data that
 * the brief review UI can surface and future phases can act on.
 */
function buildKeyTakeaways(brief: {
  article_goal?: string
  questions_to_answer?: string[]
  recommended_outline?: Array<{ heading: string; description: string | null }>
  facts_to_include?: string[]
  cautions_or_evidence_gaps?: string[]
  source_summary?: string
  claim_verification_summary?: string
} | undefined): Record<string, unknown> {
  return {
    article_goal: brief?.article_goal ?? null,
    // Rich brief section mapping for the four previously-empty areas.
    questions_to_answer: brief?.questions_to_answer ?? [],
    recommended_outline: brief?.recommended_outline ?? [],
    facts_to_include: brief?.facts_to_include ?? [],
    cautions_or_evidence_gaps: brief?.cautions_or_evidence_gaps ?? [],
    source_summary: brief?.source_summary ?? null,
    claim_verification_summary: brief?.claim_verification_summary ?? null,
    // Backward compatibility for existing admin screens still reading legacy keys.
    key_questions: brief?.questions_to_answer ?? [],
    important_facts: brief?.facts_to_include ?? [],
    cautions: brief?.cautions_or_evidence_gaps ?? [],
  }
}

function buildSourceNotes(source: {
  excerpt?: string | null
  is_primary?: boolean
  relevance_score?: number | null
  notes?: string | null
}): string | null {
  const parts: string[] = []
  if (source.excerpt) parts.push(`Excerpt: ${source.excerpt}`)
  if (source.is_primary) parts.push('Flagged as primary source.')
  if (typeof source.relevance_score === 'number') parts.push(`Relevance score: ${source.relevance_score}`)
  if (source.notes) parts.push(`Notes: ${source.notes}`)
  return parts.length ? parts.join('\n') : null
}

/**
 * Build writing_instructions from the handoff's operational fields.
 * The handoff must NOT be a copy of the brief — it is an operational task card.
 * Anti-duplication: must_include/must_avoid reference facts already in the brief;
 * they do not introduce new research content.
 */
function buildWritingInstructions(handoff: {
  operational_instructions?: {
    must_cover?: string[]
    must_avoid?: string[]
    execution_rules?: string[]
  }
  preferred_structure?: string | null
} | undefined): string | null {
  const sections: string[] = []
  if (handoff?.operational_instructions?.must_cover?.length) {
    sections.push('MUST COVER:\n' + handoff.operational_instructions.must_cover.map((s) => `• ${s}`).join('\n'))
  }
  if (handoff?.operational_instructions?.must_avoid?.length) {
    sections.push('MUST AVOID:\n' + handoff.operational_instructions.must_avoid.map((s) => `• ${s}`).join('\n'))
  }
  if (handoff?.operational_instructions?.execution_rules?.length) {
    sections.push('EXECUTION RULES:\n' + handoff.operational_instructions.execution_rules.map((s) => `• ${s}`).join('\n'))
  }
  if (handoff?.preferred_structure) sections.push(`PREFERRED STRUCTURE: ${handoff.preferred_structure}`)
  return sections.length ? sections.join('\n\n') : null
}

function buildMetadataGuidance(handoff: {
  preferred_structure?: string | null
  target_length?: number | null
  target_locale?: string
} | undefined): Record<string, unknown> {
  // GPT 2 consumes this JSONB alongside the full brief and sources.
  // See packages/ai/src/runners/gpt2-runner.ts for how it is passed to GPT 2.
  return {
    content_type: 'gpt2',
    preferred_structure: handoff?.preferred_structure ?? null,
    target_length: handoff?.target_length ?? null,
    target_locale: handoff?.target_locale ?? 'en',
  }
}

// ─── Public action ────────────────────────────────────────────────────────────

/**
 * Run the full GPT 1 Research & Brief pipeline for a given content request.
 *
 * @param contentRequestId  UUID of the content_requests row to process.
 * @param actorId           Optional UUID of the admin user triggering this run.
 *                          Stored for audit/logging (Phase 6). Pass null for automated runs.
 *
 * @returns Gpt1RunResult — discriminated union on the `ok` field.
 */
export async function runGpt1ForContentRequest(
  contentRequestId: string,
  actorId?: string | null,
): Promise<Gpt1RunResult> {
  // ── 1. Resolve environment ─────────────────────────────────────────────────
  const envResult = resolveEnv()
  if (!envResult.ok) {
    return { ok: false, error: envResult.error, phase: 'env' }
  }
  const { supabaseUrl, supabaseServiceRoleKey, openAiApiKey, model } = envResult.env

  // Fresh per-call clients — avoids stale credentials in long-lived serverless containers.
  const supabase = createClient(supabaseUrl, supabaseServiceRoleKey)
  const openai = new OpenAI({ apiKey: openAiApiKey })

  // ── 2. Fetch the content request ───────────────────────────────────────────
  const { data: contentRequest, error: contentRequestError } = await supabase
    .from('content_requests')
    .select('id, title, topic, content_goal, notes, priority, status')
    .eq('id', contentRequestId)
    .single()

  if (contentRequestError || !contentRequest) {
    return {
      ok: false,
      error: 'Failed to load content request from Supabase.',
      details: contentRequestError?.message ?? null,
      phase: 'fetch_request',
    }
  }

  // ── 3. Build prompt ────────────────────────────────────────────────────────
  // run_id is required by the GPT 1 schema — the model copies it verbatim into the response.
  const runId = globalThis.crypto?.randomUUID?.() ?? `run_${Date.now()}`
  const input = [
    '=== CONTENT REQUEST ===',
    '',
    `content_request_id: ${contentRequest.id}`,
    `run_id: ${runId}`,
    `topic: ${contentRequest.topic}`,
    `title: ${contentRequest.title}`,
    contentRequest.content_goal ? `content_goal: ${contentRequest.content_goal}` : null,
    contentRequest.notes ? `operator_notes: ${contentRequest.notes}` : null,
    '',
    '=== INSTRUCTIONS ===',
    '',
    'Produce the JSON brief, sources, claims, and handoff for this content request.',
    'writer_brief in handoff must be <= 100 words and must NOT repeat overview_summary or angle.',
    'operational_instructions must be concrete, checklist-style, and distinct from writer_brief.',
    'Every claim.source_url must exactly match a URL already in the sources array.',
  ]
    .filter((line): line is string => line !== null)
    .join('\n')
    .trim()

  // ── 4. Call OpenAI ─────────────────────────────────────────────────────────
  let parsedRaw: unknown = null

  try {
    const response = await openai.responses.create({
      model,
      instructions: GPT1_SYSTEM_PROMPT,
      input,
      text: {
        format: {
          type: 'json_schema',
          name: GPT1_SCHEMA.name,
          schema: GPT1_SCHEMA.schema,
          strict: true,
        },
      },
    })

    parsedRaw = extractStructuredJsonPayload(response)
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Unknown OpenAI error'
    return { ok: false, error: message, phase: 'openai' }
  }

  if (!parsedRaw) {
    return {
      ok: false,
      error: 'GPT 1 returned an empty or unparseable response.',
      details: 'No structured JSON payload was found in the OpenAI response.',
      phase: 'parse',
    }
  }

  // Runtime parser/validator preserves the richer brief contract and applies
  // anti-duplication safeguards between writer_brief and operational instructions.
  const parsedResult = parseGpt1Response(parsedRaw)
  if (!parsedResult.ok) {
    return {
      ok: false,
      error: parsedResult.error,
      details: parsedResult.details ?? null,
      phase: 'parse',
    }
  }
  const parsed = parsedResult.data

  // ── 5. Persist: article_briefs ─────────────────────────────────────────────
  // Field mapping (GPT 1 contract → article_briefs columns):
  //   brief.overview_summary  → brief_summary
  //   brief.angle             → angle
  //   brief.audience          → audience
  //   brief.search_intent     → search_intent   (was: null always)
  //   brief.{keywords,tone,   → seo_direction
  //          audience,angle}
  //   brief.{goal,questions,  → key_takeaways   (was: null always)
  //          outline,facts,
  //          cautions,summaries}
  const { data: upsertedBrief, error: upsertBriefError } = await supabase
    .from('article_briefs')
    .upsert(
      {
        content_request_id: contentRequest.id,
        brief_status: 'ready',
        brief_summary: parsed.brief.overview_summary,
        angle: parsed.brief.angle,
        audience: parsed.brief.audience,
        search_intent: toSearchIntent(parsed.brief.search_intent),
        seo_direction: buildSeoDirection(parsed.brief),
        key_takeaways: buildKeyTakeaways(parsed.brief),
        created_by: actorId ?? null,
        payload_hash: null,
        run_id: parsed.run_id,
      },
      { onConflict: 'content_request_id' },
    )
    .select('id, content_request_id, brief_status, brief_summary')
    .single()

  if (upsertBriefError || !upsertedBrief) {
    return {
      ok: false,
      error: 'GPT 1 ran successfully but failed to save article_briefs.',
      details: upsertBriefError?.message ?? null,
      phase: 'persist_brief',
    }
  }

  // ── 6. Persist: sources ────────────────────────────────────────────────────
  // Clear previous sources for idempotent re-runs.
  const { error: deleteSourcesError } = await supabase
    .from('sources')
    .delete()
    .eq('article_brief_id', upsertedBrief.id)

  if (deleteSourcesError) {
    return {
      ok: false,
      error: 'Brief was saved, but clearing previous sources failed.',
      details: deleteSourcesError.message,
      phase: 'persist_sources',
    }
  }

  const sourceRows = parsed.sources.map((source) => ({
    article_brief_id: upsertedBrief.id,
    source_type: toSourceType(source.source_type),
    title: source.title,
    url: source.url,
    publisher: source.domain ?? null,
    published_at: source.date_published ?? null,
    source_notes: buildSourceNotes(source),
    credibility_status: 'unreviewed',
  }))

  // URL → inserted source UUID. Built after INSERT so we have real IDs.
  // Used below to resolve claim.source_url to primary_source_id FK.
  let urlToSourceId = new Map<string, string>()
  let sourceCount = 0

  if (sourceRows.length > 0) {
    const { data: sourcesData, error: insertSourcesError } = await supabase
      .from('sources')
      .insert(sourceRows)
      .select('id, url')

    if (insertSourcesError) {
      return {
        ok: false,
        error: 'Brief was saved, but saving sources failed.',
        details: insertSourcesError.message,
        phase: 'persist_sources',
      }
    }

    sourceCount = sourcesData?.length ?? 0
    urlToSourceId = new Map(
      (sourcesData ?? [])
        .filter((s): s is { id: string; url: string } => s.url != null)
        .map((s) => [s.url, s.id] as [string, string]),
    )
  }

  // ── 7. Persist: claims ─────────────────────────────────────────────────────
  const { error: deleteClaimsError } = await supabase
    .from('claims')
    .delete()
    .eq('article_brief_id', upsertedBrief.id)

  if (deleteClaimsError) {
    return {
      ok: false,
      error: 'Brief and sources were saved, but clearing previous claims failed.',
      details: deleteClaimsError.message,
      phase: 'persist_claims',
    }
  }

  // Claims: resolve source FK from URL, map richer fields.
  // All GPT 1 claims start as 'unverified' — human review sets the final status.
  const claimRows = parsed.claims.map((claim, index) => ({
    article_brief_id: upsertedBrief.id,
    primary_source_id: urlToSourceId.get(claim.source_url) ?? null,
    claim_text: claim.claim_text,
    claim_type: toClaimType(claim.claim_type),
    verification_status: 'unverified' as const,
    evidence_notes: [
      claim.confidence ? `GPT confidence: ${claim.confidence}` : null,
      claim.needs_verification ? 'Flagged for human verification before publication.' : null,
    ].filter(Boolean).join('\n') || null,
    display_order: index + 1,
  }))

  let claimCount = 0

  if (claimRows.length > 0) {
    const { data: claimsData, error: insertClaimsError } = await supabase
      .from('claims')
      .insert(claimRows)
      .select('id, article_brief_id, claim_text, claim_type, verification_status, display_order')

    if (insertClaimsError) {
      return {
        ok: false,
        error: 'Brief and sources were saved, but saving claims failed.',
        details: insertClaimsError.message,
        phase: 'persist_claims',
      }
    }

    claimCount = claimsData?.length ?? 0
  }

  // ── 8. Persist: writer_handoffs ────────────────────────────────────────────
  // Delete any previous handoff for this content request before inserting fresh.
  const { error: deleteHandoffError } = await supabase
    .from('writer_handoffs')
    .delete()
    .eq('content_request_id', contentRequest.id)

  if (deleteHandoffError) {
    return {
      ok: false,
      error: 'Brief, sources, and claims were saved, but clearing previous handoff failed.',
      details: deleteHandoffError.message,
      phase: 'persist_handoff',
    }
  }

  // Handoff field mapping:
  //   handoff.writer_brief               → handoff_summary
  //   handoff.operational_instructions   → writing_instructions
  //   handoff.preferred_structure        → writing_instructions (section)
  //   handoff.image_direction     → image_direction       (was: null always)
  //   handoff.{locale, length}    → metadata_guidance     (was: null always)
  // Anti-duplication: parser enforces separation between writer_brief and
  // operational_instructions so they do not collapse into near-copies.
  const { data: insertedHandoff, error: insertHandoffError } = await supabase
    .from('writer_handoffs')
    .insert({
      content_request_id: contentRequest.id,
      article_brief_id: upsertedBrief.id,
      handoff_status: 'ready',
      handoff_summary: parsed.handoff.writer_brief,
      writing_instructions: buildWritingInstructions(parsed.handoff),
      image_direction: parsed.handoff.image_direction,
      metadata_guidance: buildMetadataGuidance(parsed.handoff),
      created_by: actorId ?? null,
    })
    .select('id, content_request_id, article_brief_id, handoff_status, handoff_summary')
    .single()

  if (insertHandoffError || !insertedHandoff) {
    return {
      ok: false,
      error: 'Brief, sources, and claims were saved, but saving writer_handoffs failed.',
      details: insertHandoffError?.message ?? null,
      phase: 'persist_handoff',
    }
  }

  // ── 9. Return success ──────────────────────────────────────────────────────
  return {
    ok: true,
    data: {
      briefId: upsertedBrief.id,
      handoffId: insertedHandoff.id,
      sourceCount,
      claimCount,
      model,
      contentRequestId: contentRequest.id,
    },
  }
}
