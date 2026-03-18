/**
 * Structured result and error types for GPT ingestion.
 *
 * All ingestion operations return `IngestionResult<T>` — callers pattern-match
 * on `result.success` to distinguish success from failure without try/catch.
 * This module has zero runtime dependencies and works in any JS environment.
 */

// ─── Outcome codes ────────────────────────────────────────────────────────────

/**
 * Describes what kind of ingestion run completed successfully.
 *
 * - `new_ingestion`   — first time this payload was ingested for the content_request.
 * - `duplicate_retry` — identical payload was already ingested (same hash or run_id);
 *                       no new rows were written; returned IDs point to the existing record.
 * - `regeneration`    — a new draft/version was created for an already-ingested request
 *                       (GPT 2 force_new_version path only).
 *
 * Admin panel guidance:
 *   - Show `duplicate_retry` as a grey "Already processed" badge — no action needed.
 *   - Show `regeneration` as a blue "New version created" badge.
 *   - Show `new_ingestion` as a green "Ingested" badge.
 *   - Future retry queues can filter on `outcome` from the `logs.details` column
 *     to skip re-queuing duplicate_retry outcomes automatically.
 */
export type IngestionOutcome = 'new_ingestion' | 'duplicate_retry' | 'regeneration'

// ─── Error codes ──────────────────────────────────────────────────────────────

export type IngestionErrorCode =
  // Shared / routing
  | 'unsupported_contract_version'
  | 'wrong_agent'
  | 'invalid_payload_shape'
  | 'invalid_content_request_id'
  | 'invalid_locale'
  // GPT 1 specific
  | 'brief_topic_required'
  | 'brief_primary_keyword_required'
  | 'invalid_content_goal'
  | 'invalid_handoff_content_type'
  | 'handoff_summary_required'
  | 'brief_already_exists'
  // GPT 2 specific
  | 'invalid_handoff_id'
  | 'handoff_request_mismatch'
  | 'article_title_required'
  | 'invalid_slug'
  | 'excerpt_required'
  | 'unsupported_body_schema_version'
  | 'invalid_blocks_array'
  | 'duplicate_block_id'
  | 'invalid_block_order'
  | 'empty_body'
  | 'gpt2_editorial_quality_failed'
  | 'draft_already_exists'
  // DB / runtime
  | 'db_write_failed'

// ─── Warning ──────────────────────────────────────────────────────────────────

/**
 * Non-fatal advisory attached to a successful ingestion.
 * Examples: invalid URL in sources array, unknown block type excluded,
 * asset_id stripped from image block coming from GPT 2.
 */
export interface IngestionWarning {
  /** Dot-path field reference, e.g. "sources[2].url" */
  field: string
  message: string
}

// ─── Result types ─────────────────────────────────────────────────────────────

/** Returned when validation or ingestion succeeds. */
export interface IngestionSuccess<T = Record<string, string>> {
  success: true
  /**
   * Describes what kind of run completed. Defaults to `'new_ingestion'`.
   * Callers and admin panels use this to distinguish a genuine first ingestion
   * from a safe no-op duplicate retry or a deliberate regeneration.
   */
  outcome: IngestionOutcome
  data: T
  warnings: IngestionWarning[]
}

/**
 * Returned when validation or ingestion fails.
 * Nothing has been written to the database on a failure result.
 */
export interface IngestionFailure {
  success: false
  error_code: IngestionErrorCode
  message: string
  /** Optional structured detail for debugging. Never user-facing. */
  details?: unknown
}

export type IngestionResult<T = Record<string, string>> =
  | IngestionSuccess<T>
  | IngestionFailure

// ─── Helpers ─────────────────────────────────────────────────────────────────

/** Convenience constructor for failure results. */
export function ingestionFail(
  error_code: IngestionErrorCode,
  message: string,
  details?: unknown,
): IngestionFailure {
  return { success: false, error_code, message, details }
}

/** Convenience constructor for success results. */
export function ingestionOk<T>(
  data: T,
  warnings: IngestionWarning[] = [],
  outcome: IngestionOutcome = 'new_ingestion',
): IngestionSuccess<T> {
  return { success: true, outcome, data, warnings }
}
