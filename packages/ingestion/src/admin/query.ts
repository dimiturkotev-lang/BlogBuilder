/**
 * Admin query service — reads ingestion run history from the `ingestion_run_log` view.
 *
 * All functions in this module are read-only. They accept a Supabase client so
 * the caller controls the identity and privilege level used for queries:
 *   - Service-role client: bypasses RLS; use for admin-only server actions.
 *   - Anon/user client with RLS: use only if RLS is configured on this view.
 *     (Currently the view has no RLS — service-role is the correct choice.)
 *
 * No runtime dependencies beyond @supabase/supabase-js.
 *
 * Phase 6 admin panel usage:
 *   1. Content request detail page loads → `listIngestionRuns(client, crId)` to
 *      render the run timeline.
 *   2. Admin clicks a run row → `getIngestionRunDetail(client, logId)` for the
 *      side panel with full error/warning details.
 */

import type { SupabaseClient } from '@supabase/supabase-js'
import type {
  IngestionRunRecord,
  IngestionHistoryEntry,
  IngestionRunStatus,
  IngestionRunKind,
} from './types.js'

// ─── Internal helpers ─────────────────────────────────────────────────────────

/**
 * Map an `event_type` string from the view to a strongly-typed `IngestionRunStatus`.
 * Falls back to 'validation_failed' for any unrecognised value (safe default).
 */
function resolveRunStatus(eventType: string | null): IngestionRunStatus {
  switch (eventType) {
    case 'ingestion_succeeded':         return 'succeeded'
    case 'ingestion_regeneration':      return 'regenerated'
    case 'ingestion_duplicate_retry':   return 'duplicate_retry'
    case 'ingestion_persist_failed':    return 'persist_failed'
    case 'ingestion_validation_failed':
    default:                            return 'validation_failed'
  }
}

/**
 * Derive `IngestionRunKind` from the event type and duplicate_reason.
 *
 * - `retry`           → event is `ingestion_duplicate_retry`
 * - `regeneration`    → event is `ingestion_regeneration`
 * - `first_ingestion` → everything else (succeeded, failed on first attempt)
 *
 * The admin UI uses `kind` to explain _why_ a run was made, while `status`
 * explains _what happened_. They are independent: a `retry` can `succeed`
 * (meaning the retry was blocked as a duplicate — the idempotent no-op path).
 */
function resolveRunKind(eventType: string | null): IngestionRunKind {
  if (eventType === 'ingestion_duplicate_retry') return 'retry'
  if (eventType === 'ingestion_regeneration')    return 'regeneration'
  return 'first_ingestion'
}

/**
 * Shape type for raw rows returned by Supabase from `ingestion_run_log`.
 * Column names match the view definition exactly.
 */
interface ViewRow {
  log_id: string
  content_request_id: string
  event_type: string
  log_level: string
  message: string
  occurred_at: string
  actor_id: string | null
  agent: string
  error_code: string | null
  error_stage: string | null
  duplicate_reason: string | null
  warning_count: number
  resolved_brief_id: string | null
  resolved_handoff_id: string | null
  resolved_draft_id: string | null
  resolved_version_id: string | null
  brief_status: string | null
  brief_payload_hash: string | null
  brief_run_id: string | null
  brief_created_at: string | null
  draft_status: string | null
  draft_title: string | null
  draft_slug: string | null
  draft_payload_hash: string | null
  draft_run_id: string | null
  draft_created_at: string | null
  draft_current_version: number | null
}

/**
 * Convert a raw view row into a strongly-typed `IngestionRunRecord`.
 * This is the only place in the admin module that touches raw DB column names.
 */
function mapRowToRecord(row: ViewRow): IngestionRunRecord {
  const agent = row.agent === 'gpt2' ? 'gpt2' : 'gpt1'
  return {
    log_id:             row.log_id,
    content_request_id: row.content_request_id,
    agent,
    status:             resolveRunStatus(row.event_type),
    kind:               resolveRunKind(row.event_type),
    occurred_at:        row.occurred_at,
    actor_id:           row.actor_id,
    // GPT 1 fields
    brief_id:           row.resolved_brief_id ?? null,
    handoff_id:         row.resolved_handoff_id ?? null,
    brief_status:       row.brief_status ?? null,
    brief_created_at:   row.brief_created_at ?? null,
    // GPT 2 fields
    draft_id:               row.resolved_draft_id ?? null,
    version_id:             row.resolved_version_id ?? null,
    draft_status:           row.draft_status ?? null,
    draft_title:            row.draft_title ?? null,
    draft_slug:             row.draft_slug ?? null,
    draft_current_version:  row.draft_current_version ?? null,
    draft_created_at:       row.draft_created_at ?? null,
    // Failure fields
    error_code:         row.error_code ?? null,
    error_stage:        row.error_stage ?? null,
    // Duplicate retry fields
    duplicate_reason:   (row.duplicate_reason as IngestionRunRecord['duplicate_reason']) ?? null,
    // Quality
    warning_count:      row.warning_count ?? 0,
  }
}

/** Extract the subset of fields needed for list display. */
function toHistoryEntry(record: IngestionRunRecord): IngestionHistoryEntry {
  return {
    log_id:             record.log_id,
    content_request_id: record.content_request_id,
    agent:              record.agent,
    status:             record.status,
    kind:               record.kind,
    occurred_at:        record.occurred_at,
    actor_id:           record.actor_id,
    brief_id:           record.brief_id,
    brief_status:       record.brief_status,
    draft_id:           record.draft_id,
    draft_title:        record.draft_title,
    draft_status:       record.draft_status,
    error_code:         record.error_code,
    warning_count:      record.warning_count,
  }
}

// ─── Public query functions ───────────────────────────────────────────────────

/**
 * Return the ingestion run history for a content_request, newest first.
 *
 * Suitable for rendering the timeline on a content request detail page.
 * Includes both GPT 1 and GPT 2 events, ordered by `occurred_at` DESC.
 *
 * @param client            Supabase service-role client (bypasses RLS).
 * @param contentRequestId  UUID of the content_requests row.
 * @param opts.agent        Optional — filter to only 'gpt1' or 'gpt2' events.
 * @param opts.limit        Max rows to return (default: 50).
 */
export async function listIngestionRuns(
  client: SupabaseClient,
  contentRequestId: string,
  opts?: { agent?: 'gpt1' | 'gpt2'; limit?: number },
): Promise<IngestionHistoryEntry[]> {
  let query = client
    .from('ingestion_run_log')
    .select(
      [
        'log_id', 'content_request_id', 'event_type', 'occurred_at',
        'actor_id', 'agent', 'error_code', 'warning_count',
        'resolved_brief_id', 'resolved_handoff_id', 'resolved_draft_id', 'resolved_version_id',
        'brief_status', 'draft_status', 'draft_title',
        // Unused in list view but needed for mapRowToRecord to avoid a separate mapper
        'log_level', 'message', 'error_stage', 'duplicate_reason',
        'brief_payload_hash', 'brief_run_id', 'brief_created_at',
        'draft_slug', 'draft_payload_hash', 'draft_run_id', 'draft_created_at',
        'draft_current_version',
      ].join(', '),
    )
    .eq('content_request_id', contentRequestId)
    .order('occurred_at', { ascending: false })
    .limit(opts?.limit ?? 50)

  if (opts?.agent) {
    query = query.eq('agent', opts.agent)
  }

  const { data, error } = await query

  if (error) {
    console.error(
      `[admin/query] listIngestionRuns failed for content_request ${contentRequestId}:`,
      error.message,
    )
    return []
  }

  return ((data ?? []) as unknown as ViewRow[]).map(mapRowToRecord).map(toHistoryEntry)
}

/**
 * Return the full detail for a single ingestion run, identified by `log_id`.
 *
 * Suitable for rendering a run detail panel or for building action guards
 * (the returned record includes `brief_status` and `draft_status` which are
 * needed to determine whether retry/regeneration is safe).
 *
 * Returns `null` if no matching row is found.
 *
 * @param client  Supabase service-role client.
 * @param logId   UUID of the `logs.id` (= `ingestion_run_log.log_id`).
 */
export async function getIngestionRunDetail(
  client: SupabaseClient,
  logId: string,
): Promise<IngestionRunRecord | null> {
  const { data, error } = await client
    .from('ingestion_run_log')
    .select('*')
    .eq('log_id', logId)
    .maybeSingle()

  if (error) {
    console.error(
      `[admin/query] getIngestionRunDetail failed for log_id ${logId}:`,
      error.message,
    )
    return null
  }

  if (!data) return null
  return mapRowToRecord(data as unknown as ViewRow)
}

/**
 * Return the most recent ingestion run for a content_request, optionally filtered
 * by agent. Useful for building action guards when you only need the latest state.
 *
 * @param client            Supabase service-role client.
 * @param contentRequestId  UUID of the content_requests row.
 * @param agent             Which agent's latest run to return.
 */
export async function getLatestIngestionRun(
  client: SupabaseClient,
  contentRequestId: string,
  agent: 'gpt1' | 'gpt2',
): Promise<IngestionRunRecord | null> {
  const { data, error } = await client
    .from('ingestion_run_log')
    .select('*')
    .eq('content_request_id', contentRequestId)
    .eq('agent', agent)
    .order('occurred_at', { ascending: false })
    .limit(1)
    .maybeSingle()

  if (error) {
    console.error(
      `[admin/query] getLatestIngestionRun failed for content_request ${contentRequestId} agent=${agent}:`,
      error.message,
    )
    return null
  }

  if (!data) return null
  return mapRowToRecord(data as unknown as ViewRow)
}
