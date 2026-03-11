/**
 * GPT 2 runner — Article Writer Agent.
 *
 * This module is the server-side entry point for triggering a GPT 2 AI generation
 * run and ingesting the result into Supabase. It coordinates three layers:
 *
 *   1. OpenAI API call — sends the system prompt + approved brief/sources/claims/handoff
 *      to the GPT 2 model and receives strict JSON output via
 *      response_format: { type: 'json_object' }.
 *   2. JSON response parsing — extracts and validates the raw JSON string from the
 *      API response before passing it to the ingestion layer.
 *   3. Ingestion action — calls startGpt2Run (first-run) or regenerateGpt2 (regen)
 *      from the admin run-action layer, which runs full Zod validation, FK checks,
 *      idempotency detection, and DB persistence.
 *
 * Why server-side only:
 *   Same as GPT 1 — the OpenAI API key is a server secret. This module must NEVER
 *   appear in client bundles, public website page code, or packages/rendering.
 *
 * How strict JSON is enforced:
 *   We use `response_format: { type: 'json_object' }`. This guarantees the model
 *   returns a parseable JSON object. The system prompt defines every block type's
 *   exact data shape. After receiving the response, JSON.parse() is called
 *   defensively — failure returns a GptRunOpenAiError with the raw content.
 *
 * How OpenAI connects to ingestion:
 *   The parsed JSON is passed to startGpt2Run() / regenerateGpt2(). Those functions
 *   run the full ingestion pipeline: Zod validation → parser → FK checks →
 *   idempotency → persist. The model output never touches the database directly.
 *
 * Regeneration vs first-run:
 *   Pass `context.force_new_version = true` for regeneration. The runner will:
 *     a. Include `force_new_version: true` in the AI user message so the model
 *        embeds it in the output payload.
 *     b. Call regenerateGpt2() instead of startGpt2Run(), which applies the
 *        DB-level guard (blocks if published draft exists) before calling OpenAI.
 *
 *   Wait — actually the guard must run BEFORE the OpenAI call to avoid charging for
 *   a blocked request. The caller (admin server action) should call
 *   prepareGpt2Regeneration() first for regeneration scenarios. However, runGpt2()
 *   with force_new_version still routes to regenerateGpt2() post-call so the DB
 *   guard is always enforced as a safety net even if the caller skips the prepare step.
 */

import type OpenAI from 'openai'
import type { SupabaseClient } from '@supabase/supabase-js'
import { startGpt2Run, regenerateGpt2 } from '@shelly/ingestion/admin'
import { GPT2_SYSTEM_PROMPT } from '../prompts/gpt2-system.js'
import type { AiConfig } from '../config.js'
import type { Gpt2RunContext, GptRunResult } from './types.js'
import type { Gpt2IngestResult } from '@shelly/ingestion/orchestrators'

// ─── Run ID generation ────────────────────────────────────────────────────────

function generateRunId(): string {
  try {
    return globalThis.crypto.randomUUID()
  } catch {
    return `run_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`
  }
}

// ─── User message builder ─────────────────────────────────────────────────────

/**
 * Build the GPT 2 user message from the approved research context.
 *
 * The message includes the full brief, all approved sources (formatted for
 * readability), all claims, and the handoff instructions. GPT 2 uses all of
 * these to write an informed, citation-supported article.
 *
 * Formatting strategy:
 *   - Sections are delimited with clear headers (===).
 *   - Sources are numbered for easy reference in the prompt.
 *   - Claims are listed with their source reference for GPT 2 to inline-cite.
 *   - Handoff must_include and must_avoid are in bullet lists for clear instruction.
 */
function buildGpt2UserMessage(ctx: Gpt2RunContext, runId: string): string {
  const { brief, sources, claims, handoff } = ctx

  // ── Brief section ─────────────────────────────────────────────────────────
  const briefLines = [
    '=== APPROVED BRIEF ===',
    '',
    `Topic: ${brief.topic}`,
    `Target audience: ${brief.target_audience}`,
    `Content goal: ${brief.content_goal}`,
    brief.search_intent ? `Search intent: ${brief.search_intent}` : null,
    `Primary keyword: ${brief.primary_keyword}`,
    brief.secondary_keywords?.length
      ? `Secondary keywords: ${brief.secondary_keywords.join(', ')}`
      : null,
    brief.suggested_word_count ? `Target word count: ${brief.suggested_word_count}` : null,
    brief.tone ? `Tone: ${brief.tone}` : null,
    brief.competing_urls?.length
      ? `Competing URLs to be aware of:\n${brief.competing_urls.map((u) => `  - ${u}`).join('\n')}`
      : null,
    brief.key_questions?.length
      ? `Key questions to answer:\n${brief.key_questions.map((q) => `  - ${q}`).join('\n')}`
      : null,
    brief.brief_notes ? `Editorial notes: ${brief.brief_notes}` : null,
  ]

  // ── Sources section ───────────────────────────────────────────────────────
  const sourcesLines = [
    '',
    '=== APPROVED SOURCES ===',
    '',
    'Use these sources for inline citations. Primary sources are marked.',
  ]
  for (let i = 0; i < sources.length; i++) {
    const s = sources[i]!
    sourcesLines.push('')
    sourcesLines.push(`Source ${i + 1}${s.is_primary ? ' [PRIMARY]' : ''}`)
    sourcesLines.push(`  URL: ${s.url}`)
    sourcesLines.push(`  Title: ${s.title}`)
    if (s.source_type) sourcesLines.push(`  Type: ${s.source_type}`)
    if (s.excerpt) sourcesLines.push(`  Excerpt: ${s.excerpt}`)
    if (s.notes) sourcesLines.push(`  Notes: ${s.notes}`)
  }

  // ── Claims section ────────────────────────────────────────────────────────
  const claimsLines: string[] = ['', '=== VERIFIED CLAIMS ===', '']
  if (claims.length === 0) {
    claimsLines.push('No specific claims provided. Extract and support your own from the sources above.')
  } else {
    claimsLines.push('Incorporate these claims with appropriate inline citations:')
    for (let i = 0; i < claims.length; i++) {
      const c = claims[i]!
      const tags = [
        c.confidence ? `confidence: ${c.confidence}` : null,
        c.claim_type ? `type: ${c.claim_type}` : null,
        c.needs_verification ? 'NEEDS VERIFICATION' : null,
      ]
        .filter(Boolean)
        .join(', ')
      claimsLines.push('')
      claimsLines.push(`Claim ${i + 1}${tags ? ` (${tags})` : ''}: ${c.claim_text}`)
      claimsLines.push(`  Source: ${c.source_url}`)
    }
  }

  // ── Handoff section ───────────────────────────────────────────────────────
  const handoffLines = [
    '',
    '=== WRITER HANDOFF INSTRUCTIONS ===',
    '',
    `Editorial summary: ${handoff.summary}`,
    handoff.preferred_structure ? `Preferred structure: ${handoff.preferred_structure}` : null,
    handoff.target_length ? `Target article length: ${handoff.target_length} words` : null,
    handoff.must_include?.length
      ? `\nMUST INCLUDE:\n${handoff.must_include.map((item) => `  - ${item}`).join('\n')}`
      : null,
    handoff.must_avoid?.length
      ? `\nMUST AVOID:\n${handoff.must_avoid.map((item) => `  - ${item}`).join('\n')}`
      : null,
    handoff.handoff_notes ? `\nHandoff notes: ${handoff.handoff_notes}` : null,
  ]

  // ── Payload metadata ──────────────────────────────────────────────────────
  const metaLines = [
    '',
    '=== PAYLOAD METADATA ===',
    '',
    `content_request_id: ${ctx.content_request_id}`,
    `handoff_id: ${ctx.handoff_id}`,
    `run_id: ${runId}`,
    `target_locale: ${handoff.target_locale}`,
    ctx.force_new_version ? 'force_new_version: true' : null,
  ]

  // ── Final instruction ─────────────────────────────────────────────────────
  const instructionLines = [
    '',
    '=== OUTPUT INSTRUCTION ===',
    '',
    'Write the full article now as a single JSON object matching the schema in your system prompt.',
    'Use all the sources and claims above. Produce a complete, editorial-ready article draft.',
    'Do not truncate. Do not add markdown. Return only the JSON object.',
  ]

  return [
    ...briefLines,
    ...sourcesLines,
    ...claimsLines,
    ...handoffLines,
    ...metaLines,
    ...instructionLines,
  ]
    .filter((line): line is string => line !== null)
    .join('\n')
    .trim()
}

// ─── OpenAI call ─────────────────────────────────────────────────────────────

async function callOpenAiForGpt2(
  openai: OpenAI,
  config: AiConfig,
  userMessage: string,
): Promise<{ raw: string; parsed: unknown }> {
  // json_object mode: the model is constrained to return valid JSON.
  // The system prompt defines every required field and block type data shape.
  // Together, these two layers enforce structured output suitable for ingestion.
  const completion = await openai.chat.completions.create({
    model: config.gpt2Model,
    response_format: { type: 'json_object' },
    messages: [
      {
        role: 'system',
        content: GPT2_SYSTEM_PROMPT,
      },
      {
        role: 'user',
        content: userMessage,
      },
    ],
  })

  const content = completion.choices[0]?.message?.content ?? ''

  let parsed: unknown
  try {
    parsed = JSON.parse(content)
  } catch (parseErr) {
    const msg =
      parseErr instanceof Error ? parseErr.message : 'JSON.parse failed on model response'
    throw Object.assign(new Error(msg), { rawContent: content, requestId: completion.id })
  }

  return { raw: content, parsed }
}

// ─── Public runner ────────────────────────────────────────────────────────────

/**
 * Run a GPT 2 article generation and ingest the result.
 *
 * For first-run calls (no existing draft): pass a normal context, omit force_new_version.
 * For regeneration calls (new draft alongside existing): set context.force_new_version = true.
 *   → This routes to regenerateGpt2(), which applies the DB guard (blocks if published).
 *   → For the best UX, call prepareGpt2Regeneration() BEFORE calling runGpt2() for
 *     regeneration, so the guard runs before the API call rather than after.
 *
 * Return value discrimination — see GptRunResult<Gpt2IngestResult> docs.
 *
 * @param supabase  Service-role Supabase client (server-side only).
 * @param openai    OpenAI client from createOpenAiClient().
 * @param config    Resolved AiConfig from resolveAiConfig().
 * @param context   Runtime context for this content request.
 * @param actor     UUID of the admin user triggering this run; null = automated.
 *
 * Phase 6 admin usage (first-run):
 *   const result = await runGpt2(supabase, openai, config, context, actorId)
 *   if (result.openai_error) return { error: result.openai_error.message }
 *   if (result.action_blocked) return { error: result.guard.reason }
 *   if (!result.result.success) return { error: result.result.message }
 *   return { draftId: result.result.data.draft_id }
 *
 * Phase 6 admin usage (regeneration):
 *   // 1. Prepare guard check FIRST to avoid charging for a blocked OpenAI call:
 *   const prep = await prepareGpt2Regeneration(supabase, contentRequestId, handoffId)
 *   if (!prep.guard.allowed) return { error: prep.guard.reason }
 *   // 2. Build context with force_new_version: true, run_id from prep.context.suggested_run_id
 *   const result = await runGpt2(supabase, openai, config, { ...context, force_new_version: true }, actorId)
 */
export async function runGpt2(
  supabase: SupabaseClient,
  openai: OpenAI,
  config: AiConfig,
  context: Gpt2RunContext,
  actor?: string | null,
): Promise<GptRunResult<Gpt2IngestResult>> {
  const runId = context.run_id ?? generateRunId()
  const userMessage = buildGpt2UserMessage(context, runId)

  // ── Step 1: Call OpenAI ───────────────────────────────────────────────────
  let parsed: unknown
  try {
    const response = await callOpenAiForGpt2(openai, config, userMessage)
    parsed = response.parsed
  } catch (err: unknown) {
    const e = err as { message?: string; status?: number; headers?: Record<string, string>; rawContent?: string; requestId?: string }
    return {
      openai_error: {
        message:
          e.message ??
          'Unknown error calling the OpenAI API for GPT 2. Check server logs.',
        code: e.status != null ? String(e.status) : null,
        request_id: e.requestId ?? (e.headers?.['x-request-id'] as string | undefined) ?? null,
        raw_response: (e.rawContent as string | undefined) ?? null,
      },
    }
  }

  // ── Step 2: Ingest — pass the parsed JSON to the action layer ────────────
  // The ingestion layer (startGpt2Run / regenerateGpt2):
  //   - Validates the JSON against the Gpt2PayloadSchema (Zod)
  //   - Runs the semantic parser (block deduplication, unknown block type exclusion,
  //     image plan integrity, slug format validation)
  //   - Checks FK integrity (content_request_id, handoff_id must exist in Supabase)
  //   - Applies idempotency (payload_hash + run_id matching)
  //   - Persists draft + version in FK-safe order
  if (context.force_new_version) {
    const actionResult = await regenerateGpt2(
      supabase,
      {
        content_request_id: context.content_request_id,
        handoff_id: context.handoff_id,
        new_payload: parsed,
      },
      actor,
    )
    return { ...actionResult, openai_error: undefined }
  }

  const actionResult = await startGpt2Run(
    supabase,
    {
      content_request_id: context.content_request_id,
      handoff_id: context.handoff_id,
      payload: parsed,
    },
    actor,
  )
  return { ...actionResult, openai_error: undefined }
}
