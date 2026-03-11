/**
 * Structured result and error types for GPT ingestion.
 *
 * All ingestion operations return `IngestionResult<T>` — callers pattern-match
 * on `result.success` to distinguish success from failure without try/catch.
 * This module has zero runtime dependencies and works in any JS environment.
 */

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
): IngestionSuccess<T> {
  return { success: true, data, warnings }
}
