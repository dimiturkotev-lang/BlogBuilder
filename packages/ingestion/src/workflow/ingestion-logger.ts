/**
 * Ingestion logging helper — writes structured event rows to the `logs` table.
 *
 * Design principles:
 *   - Logging is best-effort. A failed log write must never suppress the
 *     primary ingestion result. All write errors are captured to console.
 *   - entity_id is always `content_request_id` for ingestion events so every
 *     log entry is anchored to the top-level pipeline request. After a
 *     successful ingestion, created entity IDs are surfaced in `details`.
 *   - `created_by` is null for all system-initiated ingestion flows. When
 *     the admin panel calls an ingestion from a user session, the caller
 *     should pass the user's UUID in the `actor` option.
 *   - Log level vocabulary: 'info' (started/succeeded), 'error' (failed).
 *
 * Event type vocabulary (all ingestion events):
 *   ingestion_started          — payload parsed, pipeline beginning
 *   ingestion_validation_failed — parse or FK/idempotency pre-check rejected
 *   ingestion_persist_failed   — DB write failed after pre-checks passed
 *   ingestion_succeeded        — all required rows written successfully
 *   ingestion_duplicate_retry  — identical payload already ingested; no rows written
 *   ingestion_regeneration     — new version created for an already-ingested request
 *
 * logs table columns used:
 *   entity_type  — always 'content_request' for ingestion events
 *   entity_id    — content_request_id (UUID from parsed payload)
 *   log_level    — 'info' | 'error'
 *   event_type   — one of the vocabulary values above
 *   message      — human-readable summary
 *   details      — structured JSON (agent, ids, counts, error codes, warnings)
 *   created_by   — null (system) or caller-supplied user UUID
 */

import type { SupabaseClient } from '@supabase/supabase-js'
import type { IngestionErrorCode, IngestionWarning } from '../errors.js'

// ─── Event type vocabulary ────────────────────────────────────────────────────

export const INGESTION_STARTED = 'ingestion_started' as const
export const INGESTION_VALIDATION_FAILED = 'ingestion_validation_failed' as const
export const INGESTION_PERSIST_FAILED = 'ingestion_persist_failed' as const
export const INGESTION_SUCCEEDED = 'ingestion_succeeded' as const
export const INGESTION_DUPLICATE_RETRY = 'ingestion_duplicate_retry' as const
export const INGESTION_REGENERATION = 'ingestion_regeneration' as const

export type IngestionEventType =
  | typeof INGESTION_STARTED
  | typeof INGESTION_VALIDATION_FAILED
  | typeof INGESTION_PERSIST_FAILED
  | typeof INGESTION_SUCCEEDED
  | typeof INGESTION_DUPLICATE_RETRY
  | typeof INGESTION_REGENERATION

// ─── UUID guard ───────────────────────────────────────────────────────────────

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * Confirms a string is a valid UUID before using it as entity_id.
 * Prevents a malformed payload from causing a type error in the logs INSERT.
 */
export function isValidUuid(s: unknown): s is string {
  return typeof s === 'string' && UUID_RE.test(s)
}

// ─── Log entry shape ──────────────────────────────────────────────────────────

interface IngestionLogEntry {
  /** Always 'content_request' for ingestion-initiated events. */
  entity_type: 'content_request'
  /** UUID of the content_requests row this ingestion run is for. */
  entity_id: string
  log_level: 'info' | 'error'
  event_type: IngestionEventType
  message: string
  details?: Record<string, unknown>
  /** Caller-supplied user UUID; null = system-initiated. */
  actor?: string | null
}

// ─── Writer ───────────────────────────────────────────────────────────────────

/**
 * Write a single ingestion log entry to the `logs` table.
 *
 * Swallows all DB errors rather than throwing — a logging failure must not
 * change the visibility or value of the primary ingestion result.
 */
async function writeLog(client: SupabaseClient, entry: IngestionLogEntry): Promise<void> {
  const { error } = await client.from('logs').insert({
    entity_type: entry.entity_type,
    entity_id: entry.entity_id,
    log_level: entry.log_level,
    event_type: entry.event_type,
    message: entry.message,
    details: entry.details ?? null,
    created_by: entry.actor ?? null,
  })
  if (error) {
    // Log write failure — never re-throw. Console trace is the fallback.
    console.error(
      `[ingestion-logger] Failed to write "${entry.event_type}" log for content_request ${entry.entity_id}:`,
      error.message,
    )
  }
}

// ─── Public helpers ───────────────────────────────────────────────────────────

/**
 * Log that a GPT ingestion run has started (post-parse, pre-persist).
 * Called as soon as the payload is parsed and content_request_id is available.
 */
export async function logIngestionStarted(
  client: SupabaseClient,
  opts: {
    contentRequestId: string
    agent: 'gpt1' | 'gpt2'
    contractVersion: number
    actor?: string | null
  },
): Promise<void> {
  if (!isValidUuid(opts.contentRequestId)) return
  await writeLog(client, {
    entity_type: 'content_request',
    entity_id: opts.contentRequestId,
    log_level: 'info',
    event_type: INGESTION_STARTED,
    message: `GPT ${opts.agent === 'gpt1' ? '1' : '2'} ingestion started for content_request ${opts.contentRequestId}.`,
    details: { agent: opts.agent, contract_version: opts.contractVersion },
    actor: opts.actor,
  })
}

/**
 * Log a validation or pre-check failure (parse error, FK mismatch, idempotency rejection).
 * Only called when `contentRequestId` is available from the payload — if parsing failed
 * before we could extract it, there is no valid entity_id and we skip the log.
 */
export async function logIngestionValidationFailed(
  client: SupabaseClient,
  opts: {
    contentRequestId: string
    agent: 'gpt1' | 'gpt2'
    errorCode: IngestionErrorCode
    message: string
    stage: 'parse' | 'fk_check' | 'idempotency' | 'editorial_quality'
    validationDetails?: Record<string, unknown>
    actor?: string | null
  },
): Promise<void> {
  if (!isValidUuid(opts.contentRequestId)) return
  await writeLog(client, {
    entity_type: 'content_request',
    entity_id: opts.contentRequestId,
    log_level: 'error',
    event_type: INGESTION_VALIDATION_FAILED,
    message: `GPT ${opts.agent === 'gpt1' ? '1' : '2'} ingestion validation failed: ${opts.message}`,
    details: {
      agent: opts.agent,
      error_code: opts.errorCode,
      stage: opts.stage,
      ...(opts.validationDetails ?? {}),
    },
    actor: opts.actor,
  })
}

/**
 * Log a persistence failure (Supabase INSERT rejected after all pre-checks passed).
 */
export async function logIngestionPersistFailed(
  client: SupabaseClient,
  opts: {
    contentRequestId: string
    agent: 'gpt1' | 'gpt2'
    errorCode: IngestionErrorCode
    message: string
    actor?: string | null
  },
): Promise<void> {
  if (!isValidUuid(opts.contentRequestId)) return
  await writeLog(client, {
    entity_type: 'content_request',
    entity_id: opts.contentRequestId,
    log_level: 'error',
    event_type: INGESTION_PERSIST_FAILED,
    message: `GPT ${opts.agent === 'gpt1' ? '1' : '2'} ingestion persistence failed: ${opts.message}`,
    details: { agent: opts.agent, error_code: opts.errorCode },
    actor: opts.actor,
  })
}

/**
 * Log a successful ingestion run. Includes created entity IDs and warning count
 * so admins can quickly see what was written and whether any soft issues occurred.
 */
export async function logIngestionSucceeded(
  client: SupabaseClient,
  opts: {
    contentRequestId: string
    agent: 'gpt1' | 'gpt2'
    createdIds: Record<string, string | number>
    warnings: IngestionWarning[]
    actor?: string | null
  },
): Promise<void> {
  if (!isValidUuid(opts.contentRequestId)) return
  await writeLog(client, {
    entity_type: 'content_request',
    entity_id: opts.contentRequestId,
    log_level: 'info',
    event_type: INGESTION_SUCCEEDED,
    message: `GPT ${opts.agent === 'gpt1' ? '1' : '2'} ingestion succeeded for content_request ${opts.contentRequestId}.`,
    details: {
      agent: opts.agent,
      ...opts.createdIds,
      warning_count: opts.warnings.length,
      warnings: opts.warnings.length ? opts.warnings : undefined,
    },
    actor: opts.actor,
  })
}

/**
 * Log a duplicate retry detection — the same payload (or same run_id) was already
 * ingested; no new rows were written. The existing record IDs are returned to the caller.
 *
 * Admin visibility:
 *   - Visible in the logs table as `ingestion_duplicate_retry` with level 'info'.
 *   - `details.reason` distinguishes payload_hash_match from run_id_match.
 *   - `details.existing_id` is the brief_id or draft_id that was matched.
 *   - Future retry queues can filter on this event_type to skip re-queuing.
 */
export async function logIngestionDuplicateRetry(
  client: SupabaseClient,
  opts: {
    contentRequestId: string
    agent: 'gpt1' | 'gpt2'
    /** The brief_id (GPT 1) or draft_id (GPT 2) that matched. */
    existingId: string
    /** Which signal triggered the duplicate detection. */
    reason: 'payload_hash_match' | 'run_id_match'
    actor?: string | null
  },
): Promise<void> {
  if (!isValidUuid(opts.contentRequestId)) return
  await writeLog(client, {
    entity_type: 'content_request',
    entity_id: opts.contentRequestId,
    log_level: 'info',
    event_type: INGESTION_DUPLICATE_RETRY,
    message:
      `GPT ${opts.agent === 'gpt1' ? '1' : '2'} ingestion detected as duplicate retry ` +
      `(${opts.reason}) for content_request ${opts.contentRequestId}. No rows written.`,
    details: {
      agent: opts.agent,
      existing_id: opts.existingId,
      reason: opts.reason,
    },
    actor: opts.actor,
  })
}

/**
 * Log a successful regeneration — a new draft/version was created for a content_request
 * that already had a prior ingested draft (GPT 2 force_new_version path).
 *
 * Admin visibility:
 *   - Visible in the logs table as `ingestion_regeneration` with level 'info'.
 *   - `details` includes the new draft_id and version_id alongside the agent.
 *   - Distinguishable from a first ingestion (ingestion_succeeded) and a duplicate
 *     retry (ingestion_duplicate_retry) by event_type alone.
 */
export async function logIngestionRegeneration(
  client: SupabaseClient,
  opts: {
    contentRequestId: string
    agent: 'gpt1' | 'gpt2'
    createdIds: Record<string, string | number>
    warnings: IngestionWarning[]
    actor?: string | null
  },
): Promise<void> {
  if (!isValidUuid(opts.contentRequestId)) return
  await writeLog(client, {
    entity_type: 'content_request',
    entity_id: opts.contentRequestId,
    log_level: 'info',
    event_type: INGESTION_REGENERATION,
    message:
      `GPT ${opts.agent === 'gpt1' ? '1' : '2'} regeneration succeeded for content_request ` +
      `${opts.contentRequestId}. New version created.`,
    details: {
      agent: opts.agent,
      ...opts.createdIds,
      warning_count: opts.warnings.length,
      warnings: opts.warnings.length ? opts.warnings : undefined,
    },
    actor: opts.actor,
  })
}
