/**
 * GPT 1 end-to-end ingestion orchestrator.
 *
 * Coordinates the full ingestion pipeline for a GPT 1 research/brief payload:
 *   1. Parse + normalize the raw JSON input (Zod validation)
 *   2. FK pre-check: verify content_request row exists
 *   3. Compute payload fingerprint (SHA-256 of content-meaningful fields)
 *   4. Idempotency check:
 *       a. No existing brief          → proceed with new ingestion
 *       b. Existing brief, same hash or same run_id → duplicate retry → return existing IDs
 *       c. Existing brief, different hash            → reject (brief_already_exists)
 *   5. Build the DB write plan (entity mapper) — includes payload_hash + run_id
 *   6. Persist all entities in FK-safe order
 *   7. Return a structured result with outcome: 'new_ingestion' | 'duplicate_retry'
 *
 * Outcome semantics:
 *   - outcome: 'new_ingestion'   — first time this AI output was ingested; rows written.
 *   - outcome: 'duplicate_retry' — identical payload already ingested (same hash or run_id);
 *                                  no rows written; returned IDs point to the existing record.
 *
 * Note: GPT 1 regeneration (replacing a brief with a new AI output) is NOT supported
 * at MVP. A force-replace flow is a planned future addition. Callers that need to
 * re-brief a content_request should use a manual editorial reset in the admin panel.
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
import { computeGpt1Fingerprint } from '../idempotency/index.js'
import {
  logIngestionStarted,
  logIngestionValidationFailed,
  logIngestionPersistFailed,
  logIngestionSucceeded,
  logIngestionDuplicateRetry,
} from '../workflow/ingestion-logger.js'

// ─── Public result type ───────────────────────────────────────────────────────

/**
 * Returned on successful GPT 1 ingestion.
 * Provides the caller with the IDs of all created rows and a summary count.
 *
 * On a `duplicate_retry` outcome, `source_count` and `claim_count` are 0
 * (no rows were written). `brief_id` and `handoff_id` point to the existing
 * record. Always check `result.outcome` before assuming rows were written.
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
 * @param actor       Optional UUID of the user triggering ingestion (null = system).
 *
 * @returns IngestionResult<Gpt1IngestResult>
 *   - success: false                       → nothing was written; error_code + message.
 *   - success: true, outcome: 'new_ingestion'   → all required rows written.
 *   - success: true, outcome: 'duplicate_retry'  → identical payload already ingested;
 *                                                  no rows written; IDs are existing ones.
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

  // ── Step 3: Compute payload fingerprint ───────────────────────────────────
  // Covers all content-meaningful fields (brief, sources, claims, handoff).
  // Excludes volatile metadata (generated_at, run_id) so the same AI output
  // always produces the same hash regardless of when it was submitted.
  const payloadHash = await computeGpt1Fingerprint(payload)

  // ── Step 4: Idempotency check ─────────────────────────────────────────────
  // Fetch the existing brief plus its stored hash and run_id for comparison.
  const { data: existingBrief, error: existingBriefError } = await client
    .from('article_briefs')
    .select('id, payload_hash, run_id')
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
    // Duplicate signals — either one is sufficient to treat this as a safe retry:
    //   1. payload_hash match — identical AI output content was already ingested.
    //      If the stored hash is NULL (pre-migration row), skip hash comparison.
    //   2. run_id match — caller confirmed this is the same AI generation run.
    const isHashMatch = payloadHash !== '' && existingBrief.payload_hash === payloadHash
    const isRunIdMatch =
      payload.run_id != null &&
      existingBrief.run_id != null &&
      existingBrief.run_id === payload.run_id

    if (isHashMatch || isRunIdMatch) {
      // Duplicate retry — look up the corresponding handoff to return complete IDs.
      const { data: existingHandoff } = await client
        .from('writer_handoffs')
        .select('id')
        .eq('article_brief_id', existingBrief.id)
        .maybeSingle()

      const reason = isRunIdMatch ? 'run_id_match' : 'payload_hash_match'
      await logIngestionDuplicateRetry(client, {
        contentRequestId,
        agent: 'gpt1',
        existingId: existingBrief.id,
        reason,
        actor,
      })

      return ingestionOk<Gpt1IngestResult>(
        {
          brief_id: existingBrief.id,
          handoff_id: existingHandoff?.id ?? '',
          source_count: 0,
          claim_count: 0,
        },
        [
          {
            field: 'idempotency',
            message:
              `Duplicate retry detected (${reason}). ` +
              'Existing record IDs returned; no rows were written.',
          },
        ],
        'duplicate_retry',
      )
    }

    // Different fingerprint for the same content_request — conflicting regeneration.
    // GPT 1 does not support a force-replace path at MVP.
    const result = ingestionFail(
      'brief_already_exists',
      `An article_briefs row already exists for content_request_id "${contentRequestId}". ` +
        'The incoming payload has a different content fingerprint (new AI output). ' +
        'Use a force-replace flow to supersede the existing brief.',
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

  // ── Step 5: Build write plan ───────────────────────────────────────────────
  const plan = buildGpt1WritePlan(payload)
  // Attach idempotency fields to the brief row so the next retry can detect
  // this run. `payloadHash` may be '' if Web Crypto is unavailable — store null.
  plan.brief.payload_hash = payloadHash || null
  plan.brief.run_id = payload.run_id ?? null

  // ── Step 6: Persist ────────────────────────────────────────────────────────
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

  // ── Step 7: Return ────────────────────────────────────────────────────────
  return ingestionOk<Gpt1IngestResult>(
    { brief_id, handoff_id, source_count, claim_count },
    warnings,
    'new_ingestion',
  )
}
