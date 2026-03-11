/**
 * Input and result types for the GPT 1 and GPT 2 runner functions.
 *
 * These types define the boundary between the Phase 6 admin panel and the
 * server-side AI integration layer. Admin server actions build one of these
 * context objects from Supabase query results, then pass it to the appropriate
 * runner function.
 *
 * Design decisions:
 *   - Runner inputs carry only the context fields needed to build the AI prompt
 *     and construct the ingestion payload. They do not contain raw DB row objects
 *     — the caller selects and maps the relevant columns before calling the runner.
 *   - `run_id` is always required at the runner level (not optional). The runner
 *     generates one if not provided so every run is traceable in the ingestion logs.
 *   - `actor` is the UUID of the admin user who triggered the run. Pass null for
 *     automated/scheduled runs. Stored in the ingestion audit trail.
 *   - `GptRunResult<T>` wraps `RunActionResult<T>` from the admin action layer with
 *     an additional `openai_error` field to distinguish AI call failures (before
 *     any ingestion attempt) from ingestion failures (after a valid AI response).
 *
 * Flow for the admin panel:
 *   1. Admin triggers a GPT run via a server action.
 *   2. Server action queries Supabase for the necessary context.
 *   3. Server action builds a Gpt1RunContext or Gpt2RunContext.
 *   4. Server action calls runGpt1() or runGpt2() with a Supabase client,
 *      an OpenAI client, a config, and the context.
 *   5. The runner calls OpenAI, parses the JSON response, and passes it to
 *      the ingestion run-action layer (startGpt1Run/startGpt2Run etc.).
 *   6. The runner returns a GptRunResult<T> which the server action
 *      serialises into a response for the admin UI.
 */

import type { RunActionResult } from '@shelly/ingestion/admin'
import type { Gpt1IngestResult, Gpt2IngestResult } from '@shelly/ingestion/orchestrators'

// ─── GPT 1 runner input ───────────────────────────────────────────────────────

/**
 * Context the GPT 1 runner needs to build the user message and call OpenAI.
 *
 * The admin panel collects this from:
 *   - The content_requests row (id, topic, site context, locale, goal, keywords).
 *   - The editorial configuration for the site (target_locale_label, site context).
 *
 * None of these fields are DB-layer types — they are plain strings/arrays/numbers
 * ready to be embedded in the prompt.
 */
export interface Gpt1RunContext {
  /** UUID of the content_requests row. Embedded verbatim in the JSON output. */
  content_request_id: string
  /**
   * The research topic or article title from the content request.
   * This is the primary input to GPT 1 — be as specific as possible.
   */
  request_topic: string
  /**
   * Optional operator brief notes for this content request.
   * If provided, GPT 1 is instructed to incorporate these into its brief.
   */
  request_notes?: string | null
  /**
   * BCP 47 locale for the article. Passed to the handoff as target_locale.
   * Examples: "en", "en-US", "de", "fr-CA".
   */
  target_locale: string
  /**
   * Optional human-readable locale label for the prompt, e.g. "English (US)".
   * Falls back to target_locale if not provided.
   */
  target_locale_label?: string | null
  /**
   * The site context hint for GPT 1 to understand the publication and audience.
   * Example: "Tech blog targeting senior engineers at mid-size companies."
   */
  site_context?: string | null
  /**
   * Primary SEO keyword phrase. If not provided, GPT 1 derives one from the topic.
   */
  primary_keyword?: string | null
  /**
   * Additional keyword phrases. Optional.
   */
  secondary_keywords?: string[] | null
  /**
   * Content goal enum. If provided, GPT 1 uses it directly.
   * One of: "informational" | "commercial" | "transactional" | "navigational".
   */
  content_goal?: string | null
  /**
   * Run ID for this AI generation. The runner generates a UUID if not provided.
   * Using the `suggested_run_id` from `prepareGpt1Regeneration` ties the AI run
   * to the admin action in the ingestion audit trail.
   */
  run_id?: string | null
}

// ─── GPT 2 runner input ───────────────────────────────────────────────────────

/**
 * Context the GPT 2 runner needs to build the user message and call OpenAI.
 *
 * The admin panel assembles this from:
 *   - The approved article_briefs row (brief fields).
 *   - The approved sources rows (sources array).
 *   - The claims rows (claims array).
 *   - The writer_handoffs row (handoff object, handoff_id).
 *   - The content_requests row (content_request_id).
 *
 * For regeneration runs: set force_new_version to true and use the
 * `suggested_run_id` from `prepareGpt2Regeneration` as run_id.
 */
export interface Gpt2RunContext {
  /** UUID of the content_requests row. */
  content_request_id: string
  /** UUID of the writer_handoffs row that GPT 2 should read. */
  handoff_id: string
  /**
   * The approved brief from article_briefs. All fields are plain scalars
   * — no DB metadata (no id, no created_at etc.).
   */
  brief: {
    topic: string
    target_audience: string
    content_goal: string
    search_intent?: string | null
    primary_keyword: string
    secondary_keywords?: string[] | null
    suggested_word_count?: number | null
    tone?: string | null
    competing_urls?: string[] | null
    key_questions?: string[] | null
    brief_notes?: string | null
  }
  /**
   * Approved sources from the sources table.
   * The runner formats these for the prompt — GPT 2 uses them for inline citations.
   */
  sources: Array<{
    url: string
    title: string
    is_primary?: boolean | null
    source_type?: string | null
    excerpt?: string | null
    notes?: string | null
  }>
  /**
   * Approved claims from the claims table.
   * GPT 2 should incorporate these as inline-cited statements.
   */
  claims: Array<{
    claim_text: string
    source_url: string
    confidence?: string | null
    claim_type?: string | null
    needs_verification?: boolean | null
  }>
  /**
   * Writer instructions from the writer_handoffs row.
   */
  handoff: {
    summary: string
    must_include?: string[] | null
    must_avoid?: string[] | null
    preferred_structure?: string | null
    target_length?: number | null
    target_locale: string
    handoff_notes?: string | null
  }
  /**
   * Set to true for deliberate regeneration runs (new draft alongside existing ones).
   * Must be accompanied by force_new_version: true in the AI payload.
   * Omit or set to false for first-run ingestion.
   */
  force_new_version?: boolean
  /**
   * Run ID for this AI generation run.
   * Use `suggested_run_id` from `prepareGpt2Regeneration` for regeneration runs.
   */
  run_id?: string | null
}

// ─── Runner result ────────────────────────────────────────────────────────────

/**
 * Result type returned by runGpt1() and runGpt2().
 *
 * Three-layer discrimination:
 *
 *   openai_error is set      → OpenAI API call failed. No ingestion was attempted.
 *                               Show openai_error.message to the admin. Offer a retry.
 *
 *   action_blocked: true     → The ingestion pre-flight guard blocked the action.
 *                               No rows were written. Show guard.reason.
 *
 *   action_blocked: false    → The guard passed and the orchestrator was called.
 *                               Inspect result.success for the ingestion outcome.
 *                               On success, result.outcome tells you whether it was
 *                               a new_ingestion, duplicate_retry, or regeneration.
 *
 * Admin server action pattern:
 *   const r = await runGpt1(client, openai, config, context, actorId)
 *   if (r.openai_error) return { error: r.openai_error.message }
 *   if (r.action_blocked) return { error: r.guard.reason }
 *   if (!r.result.success) return { error: r.result.message }
 *   return { data: r.result.data }
 */
export type GptRunResult<T> =
  | GptRunOpenAiError
  | (RunActionResult<T> & { openai_error?: never })

/**
 * Returned when the OpenAI API call itself fails — before any ingestion attempt.
 * This is distinct from an ingestion failure (which happens after a valid AI response).
 */
export interface GptRunOpenAiError {
  /**
   * Human-readable error message from the OpenAI SDK or our JSON parse layer.
   * Safe to surface in admin UI error toasts but may contain technical detail —
   * consider truncating to the first sentence for user-facing display.
   */
  openai_error: {
    message: string
    /** Low-level error code from the OpenAI SDK if available. */
    code?: string | null
    /** OpenAI request ID for support escalation. */
    request_id?: string | null
    /**
     * Raw response text if JSON parsing failed.
     * Stored here so admin tooling can inspect what the model actually returned.
     * Not for user display.
     */
    raw_response?: string | null
  }
  action_blocked?: never
  result?: never
}

// ─── Re-export ingestion result types for convenience ────────────────────────
// Admin server actions import from here rather than needing two package imports.

export type { RunActionResult }
export type { Gpt1IngestResult, Gpt2IngestResult }
