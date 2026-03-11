/**
 * GPT 1 end-to-end ingestion orchestrator.
 *
 * Coordinates the full ingestion pipeline for a GPT 1 research/brief payload:
 *   1. Parse + normalize the raw JSON input (Zod validation)
 *   2. FK pre-check: verify content_request row exists
 *   3. Idempotency check: reject if a brief already exists for this request
 *   4. Build the DB write plan (entity mapper)
 *   5. Persist all entities in FK-safe order
 *   6. Return a structured result
 *
 * This is the function callers should invoke from admin panel Server Actions,
 * internal tools, or backend routes. It is the only entry point that touches
 * both the parse layer and the persistence layer.
 *
 * The Supabase client is injected by the caller so this module stays
 * runtime-agnostic (works with service-role client, anon client with RLS,
 * or a test double).
 */

import type { SupabaseClient } from '@supabase/supabase-js'
import { ingestionFail, ingestionOk, IngestionResult, IngestionWarning } from '../errors.js'
import { parseGpt1Payload } from '../parsers/index.js'
import { buildGpt1WritePlan } from '../mappers/index.js'
import { persistGpt1, Gpt1PersistResult } from '../persistence/index.js'
import {
  logIngestionStarted,
  logIngestionValidationFailed,
  logIngestionPersistFailed,
  logIngestionSucceeded,
} from '../workflow/ingestion-logger.js'

// ─── Public result type ───────────────────────────────────────────────────────

/**
 * Returned on successful GPT 1 ingestion.
 * Provides the caller with the IDs of all created rows and a summary count.
 */
export interface Gpt1IngestResult {
  brief_id: string
  handoff_id: string
  /** Sources successfully written — may be less than sources in the payload. */
  source_count: number
  /** Claims successfully written — may be less than claims in the payload. */
  claim_count: number
}

// ─── Orchestrator ─────────────────────────────────────────────────────────────

/**
 * Ingest a GPT 1 output payload end-to-end.
 *
 * @param client      Supabase client (service role recommended for admin use).
 * @param rawPayload  Raw JSON value received from GPT 1 (type unknown).
 *
 * @returns IngestionResult<Gpt1IngestResult>
 *   - success: false → nothing was written; error_code + message describe the failure.
 *   - success: true  → all required rows written; warnings list non-fatal issues.
 */
export async function ingestGpt1(
  client: SupabaseClient,
  rawPayload: unknown,
  actor?: string | null,
): Promise<IngestionResult<Gpt1IngestResult>> {
  const warnings: IngestionWarning[] = []

  // ── Step 1: Parse + validate ───────────────────────────────────────────────
  const parsed = parseGpt1Payload(rawPayload)
  if (!parsed.success) return parsed
  warnings.push(...parsed.warnings)

  const payload = parsed.data
  const contentRequestId = payload.content_request_id

  await logIngestionStarted(client, {
    contentRequestId,
    agent: 'gpt1',
    contractVersion: Number(payload.contract_version ?? 0),
    actor,
  })

  // ── Step 2: FK pre-check — content_request must exist ─────────────────────
  const { data: contentRequest, error: crError } = await client
    .from('content_requests')
    .select('id')
    .eq('id', payload.content_request_id)
    .maybeSingle()

  if (crError || !contentRequest) {
    const result = ingestionFail(
      'invalid_content_request_id',
      `No content_requests row found for id "${contentRequestId}".`,
      { supabaseError: crError },
    )
    await logIngestionValidationFailed(client, {
      contentRequestId,
      agent: 'gpt1',
      errorCode: result.error_code,
      message: result.message,
      stage: 'fk_check',
      actor,
    })
    return result
  }

  // ── Step 3: Idempotency — reject if brief already exists ──────────────────
  // A content_request can only have one brief. Re-ingestion requires an explicit
  // retry/replace flow (not yet implemented) to avoid silent overwrites.
  const { data: existingBrief, error: existingBriefError } = await client
    .from('article_briefs')
    .select('id')
    .eq('content_request_id', payload.content_request_id)
    .maybeSingle()

  if (existingBriefError) {
    const result = ingestionFail(
      'db_write_failed',
      `Failed to check for existing brief: ${existingBriefError.message}`,
      { supabaseError: existingBriefError },
    )
    await logIngestionValidationFailed(client, {
      contentRequestId,
      agent: 'gpt1',
      errorCode: result.error_code,
      message: result.message,
      stage: 'idempotency',
      actor,
    })
    return result
  }

  if (existingBrief) {
    const result = ingestionFail(
      'brief_already_exists',
      `An article_briefs row already exists for content_request_id "${contentRequestId}". ` +
        'Use a force-retry flow to replace it.',
    )
    await logIngestionValidationFailed(client, {
      contentRequestId,
      agent: 'gpt1',
      errorCode: result.error_code,
      message: result.message,
      stage: 'idempotency',
      actor,
    })
    return result
  }

  // ── Step 4: Build write plan ───────────────────────────────────────────────
  const plan = buildGpt1WritePlan(payload)

  // ── Step 5: Persist ────────────────────────────────────────────────────────
  const persisted = await persistGpt1(client, plan)
  if (!persisted.success) {
    await logIngestionPersistFailed(client, {
      contentRequestId,
      agent: 'gpt1',
      errorCode: persisted.error_code,
      message: persisted.message,
      actor,
    })
    return persisted
  }
  warnings.push(...persisted.warnings)

  const { brief_id, handoff_id, source_count, claim_count }: Gpt1PersistResult = persisted.data

  await logIngestionSucceeded(client, {
    contentRequestId,
    agent: 'gpt1',
    createdIds: { brief_id, handoff_id },
    warnings,
    actor,
  })

  // ── Step 6: Return ────────────────────────────────────────────────────────
  return ingestionOk<Gpt1IngestResult>(
    { brief_id, handoff_id, source_count, claim_count },
    warnings,
  )
}
