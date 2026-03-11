/**
 * GPT 1 runner — Research and Brief Agent.
 *
 * This module is the server-side entry point for triggering a GPT 1 AI generation
 * run and ingesting the result into Supabase. It coordinates three layers:
 *
 *   1. OpenAI API call — sends the system prompt + user context to the GPT 1 model
 *      and receives strict JSON output via response_format: { type: 'json_object' }.
 *   2. JSON response parsing — extracts and validates the raw JSON string from the
 *      API response before passing it to the ingestion layer.
 *   3. Ingestion action — calls startGpt1Run (or regenerateGpt1 for regeneration
 *      runs) from the admin run-action layer, which runs full Zod validation, FK
 *      checks, idempotency detection, and DB persistence.
 *
 * Why server-side only:
 *   This module imports the OpenAI SDK and reads OPENAI_API_KEY from the environment.
 *   It must NEVER be imported in client components, public website page code, or
 *   packages/rendering. Import it only in Next.js server actions (files with
 *   "use server") or equivalent server-only entry points.
 *
 * How strict JSON is enforced:
 *   The OpenAI API call uses `response_format: { type: 'json_object' }`. When set,
 *   the model is guaranteed to return a parseable JSON object as its response content.
 *   The system prompt additionally specifies the exact field schema and prohibits prose,
 *   markdown, or code fences in the output. After receiving the response, we call
 *   JSON.parse() defensively — if this fails despite the json_object mode, a
 *   GptRunOpenAiError is returned with the raw content for diagnosis.
 *
 * How OpenAI connects to ingestion:
 *   The parsed JSON is passed as `payload` to startGpt1Run() / regenerateGpt1()
 *   from @shelly/ingestion/admin. Those functions run the full ingestion pipeline:
 *   Zod structural validation → semantic parser → FK checks → idempotency → persist.
 *   The AI response never touches the database directly — it always goes through
 *   this validated ingestion path.
 */

import type OpenAI from 'openai'
import type { SupabaseClient } from '@supabase/supabase-js'
import { startGpt1Run, regenerateGpt1 } from '@shelly/ingestion/admin'
import { GPT1_SYSTEM_PROMPT } from '../prompts/gpt1-system.js'
import type { AiConfig } from '../config.js'
import type { Gpt1RunContext, GptRunResult } from './types.js'
import type { Gpt1IngestResult } from '@shelly/ingestion/orchestrators'

// ─── Run ID generation ────────────────────────────────────────────────────────

/** Generate a UUID run identifier if the caller did not provide one. */
function generateRunId(): string {
  try {
    return globalThis.crypto.randomUUID()
  } catch {
    return `run_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`
  }
}

// ─── User message builder ─────────────────────────────────────────────────────

/**
 * Build the user message text that provides GPT 1 with the specific content
 * request context for this run.
 *
 * The system prompt defines the output format; the user message provides the
 * research inputs. Keeping them separate allows the system prompt to be cached
 * by the OpenAI API's prompt caching feature (if enabled) while the user message
 * varies per run.
 */
function buildGpt1UserMessage(ctx: Gpt1RunContext, runId: string): string {
  const localeLabelPart = ctx.target_locale_label
    ? `${ctx.target_locale_label} (${ctx.target_locale})`
    : ctx.target_locale

  const keywordsPart = ctx.primary_keyword
    ? `Primary keyword: ${ctx.primary_keyword}` +
      (ctx.secondary_keywords?.length
        ? `\nSecondary keywords: ${ctx.secondary_keywords.join(', ')}`
        : '')
    : 'No specific keyword provided — derive an appropriate primary keyword from the topic.'

  const goalPart = ctx.content_goal
    ? `Content goal: ${ctx.content_goal}`
    : 'Content goal: informational (default — adjust if topic suggests otherwise)'

  const siteContextPart = ctx.site_context
    ? `\nSite context: ${ctx.site_context}`
    : ''

  const notesPart = ctx.request_notes
    ? `\nOperator notes: ${ctx.request_notes}`
    : ''

  return [
    '=== CONTENT REQUEST ===',
    '',
    `content_request_id: ${ctx.content_request_id}`,
    `run_id: ${runId}`,
    '',
    `Topic: ${ctx.request_topic}`,
    `Target locale: ${localeLabelPart}`,
    goalPart,
    keywordsPart,
    siteContextPart,
    notesPart,
    '',
    '=== INSTRUCTIONS ===',
    '',
    'Produce the JSON brief, sources, claims, and handoff for this content request.',
    'Set content_type to "gpt2" in the handoff (this pipeline uses GPT 2 for article writing).',
    'Set target_locale in the handoff to match the target locale above.',
    'Do not write article prose — only the brief and supporting research.',
  ]
    .filter((line) => line !== null)
    .join('\n')
    .trim()
}

// ─── OpenAI call ─────────────────────────────────────────────────────────────

/**
 * Call the OpenAI API for a GPT 1 research/brief run.
 * Returns the parsed JSON object from the model, or throws on failure.
 */
async function callOpenAiForGpt1(
  openai: OpenAI,
  config: AiConfig,
  userMessage: string,
): Promise<{ raw: string; parsed: unknown }> {
  // response_format: { type: 'json_object' } enforces that the model returns
  // a valid JSON object. The model cannot return prose, markdown, or partial JSON.
  // This is the primary mechanism for strict JSON enforcement at the API layer.
  // The system prompt reinforces this with explicit instructions and schema guidance.
  const completion = await openai.chat.completions.create({
    model: config.gpt1Model,
    response_format: { type: 'json_object' },
    messages: [
      {
        role: 'system',
        content: GPT1_SYSTEM_PROMPT,
      },
      {
        role: 'user',
        content: userMessage,
      },
    ],
  })

  const content = completion.choices[0]?.message?.content ?? ''

  // Defensive JSON.parse — response_format: json_object guarantees valid JSON
  // from the API, but we parse explicitly to surface any edge-case failures cleanly.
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
 * Run a GPT 1 generation and ingest the result.
 *
 * This is the function admin server actions call for both first-run and
 * regeneration scenarios. For regeneration, pass a `context` that was built
 * from the `prepareGpt1Regeneration` result, and pass `briefWasReset: true`
 * after the editorial brief-reset step completes.
 *
 * Return value discrimination — see GptRunResult<Gpt1IngestResult> docs for details:
 *   r.openai_error        → OpenAI call failed; no DB touch.
 *   r.action_blocked      → ingestion guard blocked; no DB touch.
 *   !r.result.success     → ingestion pipeline failed; details in r.result.message.
 *   r.result.success      → success; r.result.data has brief_id, handoff_id, etc.
 *
 * @param supabase       Service-role Supabase client (server-side only).
 * @param openai         OpenAI client from createOpenAiClient().
 * @param config         Resolved AiConfig from resolveAiConfig().
 * @param context        Runtime inputs for this specific content request.
 * @param actor          UUID of the admin user triggering this run; null = automated.
 * @param briefWasReset  Set to true only when calling as a regeneration run after
 *                       the editorial brief-reset step. Omit for first-run calls.
 *
 * Phase 6 admin usage (first-run):
 *   const result = await runGpt1(supabase, openai, config, context, actorId)
 *   if (result.openai_error) return { error: result.openai_error.message }
 *   if (result.action_blocked) return { error: result.guard.reason }
 *   if (!result.result.success) return { error: result.result.message }
 *   return { briefId: result.result.data.brief_id }
 *
 * Phase 6 admin usage (regeneration — after brief reset):
 *   const result = await runGpt1(supabase, openai, config, context, actorId, true)
 */
export async function runGpt1(
  supabase: SupabaseClient,
  openai: OpenAI,
  config: AiConfig,
  context: Gpt1RunContext,
  actor?: string | null,
  briefWasReset?: boolean,
): Promise<GptRunResult<Gpt1IngestResult>> {
  const runId = context.run_id ?? generateRunId()
  const userMessage = buildGpt1UserMessage(context, runId)

  // ── Step 1: Call OpenAI ───────────────────────────────────────────────────
  let parsed: unknown
  try {
    const response = await callOpenAiForGpt1(openai, config, userMessage)
    parsed = response.parsed
  } catch (err: unknown) {
    // OpenAI SDK errors (network, rate limit, auth) or our JSON parse failure.
    // Return a typed error — no ingestion is attempted.
    const e = err as { message?: string; status?: number; headers?: Record<string, string>; rawContent?: string; requestId?: string }
    return {
      openai_error: {
        message:
          e.message ??
          'Unknown error calling the OpenAI API for GPT 1. Check server logs.',
        code: e.status != null ? String(e.status) : null,
        request_id: e.requestId ?? (e.headers?.['x-request-id'] as string | undefined) ?? null,
        raw_response: (e.rawContent as string | undefined) ?? null,
      },
    }
  }

  // ── Step 2: Ingest — pass the parsed JSON to the action layer ────────────
  // The ingestion layer (startGpt1Run / regenerateGpt1) runs:
  //   - Zod structural validation
  //   - Semantic parsing (URL validation, source cross-references, deduplication)
  //   - FK checks (content_request_id must exist in Supabase)
  //   - Idempotency check (payload hash + run_id matching)
  //   - DB persistence (brief, sources, claims, handoff in FK-safe order)
  if (briefWasReset) {
    const actionResult = await regenerateGpt1(
      supabase,
      {
        content_request_id: context.content_request_id,
        new_payload: parsed,
        brief_was_reset: true,
      },
      actor,
    )
    return { ...actionResult, openai_error: undefined }
  }

  const actionResult = await startGpt1Run(
    supabase,
    { content_request_id: context.content_request_id, payload: parsed },
    actor,
  )
  return { ...actionResult, openai_error: undefined }
}
