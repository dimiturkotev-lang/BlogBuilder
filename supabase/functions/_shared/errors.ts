/**
 * Structured ingestion error types.
 *
 * All ingestion failures return one of these shapes so callers can
 * programmatically inspect the error code without parsing message strings.
 */

export type IngestionErrorCode =
  // ── Shared / routing ──────────────────────────────────────
  | 'unsupported_contract_version'
  | 'wrong_agent'
  | 'invalid_payload_shape'
  | 'invalid_content_request_id'
  | 'invalid_locale'
  // ── GPT 1 specific ────────────────────────────────────────
  | 'brief_topic_required'
  | 'brief_primary_keyword_required'
  | 'invalid_content_goal'
  | 'invalid_handoff_content_type'
  | 'handoff_summary_required'
  | 'brief_already_exists'
  // ── GPT 2 specific ────────────────────────────────────────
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
  // ── Internal / DB ─────────────────────────────────────────
  | 'db_write_failed'

export interface IngestionWarning {
  field: string
  message: string
}

/** Returned when ingestion succeeds. */
export interface IngestionSuccess<T = Record<string, string>> {
  success: true
  data: T
  warnings: IngestionWarning[]
}

/** Returned when ingestion fails. Nothing has been written to the database. */
export interface IngestionFailure {
  success: false
  error_code: IngestionErrorCode
  message: string
  details?: unknown
}

export type IngestionResult<T = Record<string, string>> =
  | IngestionSuccess<T>
  | IngestionFailure

/** Convenience builder for failure responses. */
export function fail(
  error_code: IngestionErrorCode,
  message: string,
  details?: unknown,
): IngestionFailure {
  return { success: false, error_code, message, details }
}
