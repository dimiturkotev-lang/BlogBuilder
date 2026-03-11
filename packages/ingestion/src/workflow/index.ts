/**
 * @module workflow
 *
 * Workflow and status initialization helpers for the GPT ingestion pipeline.
 *
 * This module centralises the rules that govern which status values are written
 * to new rows, when transitions are valid, and which checks must pass before
 * an ingestion round is accepted. It has zero runtime dependencies — no Supabase
 * client, no HTTP — so it can be tested in isolation and reused across runtimes.
 *
 * Responsibilities (to be implemented incrementally as the admin panel matures):
 *
 *   - `canIngestGpt1(contentRequestId)` — verify the content_request row is in a
 *     state that accepts a new GPT 1 payload (e.g. no existing approved brief).
 *
 *   - `canIngestGpt2(handoffId)` — verify the writer_handoff is in 'final' status
 *     and the content_request has no existing raw draft.
 *
 *   - `initialDraftStatus()` — return the correct `draft_status` value for a
 *     freshly ingested article_draft ('raw'). Centralising this means changing
 *     the initial status in one place propagates everywhere.
 *
 *   - `initialBriefStatus()` — same for `brief_status` ('draft').
 *
 *   - `buildRetryContext(failedPayload, errorCode)` — package up the context
 *     needed to trigger a GPT regeneration request when ingestion fails.
 *
 *   - `shouldAutoAdvance(draft)` — rule to decide if a freshly-ingested draft
 *     should be auto-submitted for editorial review (future publish automation).
 *
 * See also:
 *   - `packages/ingestion/src/validators/` — contract validation (before write)
 *   - `packages/ingestion/src/persistence/` — DB write orchestration (after validation)
 *   - `docs/phase-3-admin-workflow-spec.md` — editorial state machine reference
 *   - `docs/phase-4-published-content-read-model.md` — publish pipeline reference
 *
 * TODO: Implement helpers here as admin panel server actions are built out.
 */

export {
  logIngestionStarted,
  logIngestionValidationFailed,
  logIngestionPersistFailed,
  logIngestionSucceeded,
  logIngestionDuplicateRetry,
  logIngestionRegeneration,
  isValidUuid,
  INGESTION_STARTED,
  INGESTION_VALIDATION_FAILED,
  INGESTION_PERSIST_FAILED,
  INGESTION_SUCCEEDED,
  INGESTION_DUPLICATE_RETRY,
  INGESTION_REGENERATION,
} from './ingestion-logger.js'
export type { IngestionEventType } from './ingestion-logger.js'
