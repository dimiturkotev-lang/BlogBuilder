/**
 * GPT 2 end-to-end ingestion orchestrator.
 *
 * Coordinates the full ingestion pipeline for a GPT 2 article/content payload:
 *   1. Parse + normalize the raw JSON input (Zod validation)
 *   2. FK pre-check: verify content_request row exists
 *   3. FK pre-check: verify handoff row exists + belongs to this content_request
 *      — resolves article_brief_id from the handoff row
 *   4. Idempotency check: reject if a draft already exists (unless force_new_version)
 *   5. Map the normalized payload to DB write shapes (entity mapper)
 *   6. Persist draft + version in FK-safe order
 *   7. Return a structured result
 *
 * This is the function callers should invoke from admin panel Server Actions,
 * internal tools, or backend routes. It is the only entry point that touches
 * both the parse layer and the persistence layer for GPT 2.
 *
 * The Supabase client is injected by the caller so this module stays
 * runtime-agnostic (works with service-role client or a test double).
 */

import type { SupabaseClient } from '@supabase/supabase-js'
import { ingestionFail, ingestionOk, IngestionResult, IngestionWarning } from '../errors.js'
import { parseGpt2Payload } from '../parsers/index.js'
import { mapGpt2Payload } from '../mappers/index.js'
import { persistGpt2, Gpt2PersistResult } from '../persistence/index.js'
import {
  logIngestionStarted,
  logIngestionValidationFailed,
  logIngestionPersistFailed,
  logIngestionSucceeded,
} from '../workflow/ingestion-logger.js'

// ─── Public result type ───────────────────────────────────────────────────────

/**
 * Returned on successful GPT 2 ingestion.
 * Provides the caller with the IDs of the created draft and version rows.
 */
export interface Gpt2IngestResult {
  draft_id: string
  version_id: string
}

// ─── Orchestrator ─────────────────────────────────────────────────────────────

/**
 * Ingest a GPT 2 output payload end-to-end.
 *
 * @param client      Supabase client (service role recommended for admin use).
 * @param rawPayload  Raw JSON value received from GPT 2 (type unknown).
 *
 * @returns IngestionResult<Gpt2IngestResult>
 *   - success: false → nothing was written; error_code + message describe the failure.
 *   - success: true  → draft + version written; warnings list non-fatal issues.
 *
 * force_new_version:
 *   When the parsed payload includes `force_new_version: true`, the idempotency
 *   check is bypassed and a new draft + version pair is inserted alongside any
 *   existing draft. This is the intentional re-run path for GPT retries.
 */
export async function ingestGpt2(
  client: SupabaseClient,
  rawPayload: unknown,
  actor?: string | null,
): Promise<IngestionResult<Gpt2IngestResult>> {
  const warnings: IngestionWarning[] = []

  // ── Step 1: Parse + validate ───────────────────────────────────────────────
  const parsed = parseGpt2Payload(rawPayload)
  if (!parsed.success) return parsed
  warnings.push(...parsed.warnings)

  const payload = parsed.data
  const contentRequestId = payload.content_request_id

  await logIngestionStarted(client, {
    contentRequestId,
    agent: 'gpt2',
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
      agent: 'gpt2',
      errorCode: result.error_code,
      message: result.message,
      stage: 'fk_check',
      actor,
    })
    return result
  }

  // ── Step 3: FK pre-check — handoff must exist + belong to this request ─────
  // The handoff row also carries the article_brief_id that the draft FK needs.
  const { data: handoff, error: handoffError } = await client
    .from('writer_handoffs')
    .select('id, content_request_id, article_brief_id')
    .eq('id', payload.handoff_id)
    .maybeSingle()

  if (handoffError || !handoff) {
    const result = ingestionFail(
      'invalid_handoff_id',
      `No writer_handoffs row found for id "${payload.handoff_id}".`,
      { supabaseError: handoffError },
    )
    await logIngestionValidationFailed(client, {
      contentRequestId,
      agent: 'gpt2',
      errorCode: result.error_code,
      message: result.message,
      stage: 'fk_check',
      actor,
    })
    return result
  }

  if (handoff.content_request_id !== payload.content_request_id) {
    const result = ingestionFail(
      'handoff_request_mismatch',
      `handoff_id "${payload.handoff_id}" belongs to content_request "${handoff.content_request_id}", ` +
        `not "${contentRequestId}".`,
    )
    await logIngestionValidationFailed(client, {
      contentRequestId,
      agent: 'gpt2',
      errorCode: result.error_code,
      message: result.message,
      stage: 'fk_check',
      actor,
    })
    return result
  }

  // article_brief_id resolved from the handoff row — passed to the mapper.
  const briefId: string | null = handoff.article_brief_id ?? null

  // ── Step 4: Idempotency — reject if draft already exists ──────────────────
  // force_new_version bypasses this check to support GPT retry/regeneration flows.
  if (!payload.force_new_version) {
    const { data: existingDraft, error: existingDraftError } = await client
      .from('article_drafts')
      .select('id')
      .eq('content_request_id', payload.content_request_id)
      .maybeSingle()

    if (existingDraftError) {
      const result = ingestionFail(
        'db_write_failed',
        `Failed to check for existing draft: ${existingDraftError.message}`,
        { supabaseError: existingDraftError },
      )
      await logIngestionValidationFailed(client, {
        contentRequestId,
        agent: 'gpt2',
        errorCode: result.error_code,
        message: result.message,
        stage: 'idempotency',
        actor,
      })
      return result
    }

    if (existingDraft) {
      const result = ingestionFail(
        'draft_already_exists',
        `An article_drafts row already exists for content_request_id "${contentRequestId}". ` +
          'Set force_new_version: true in the payload to create an additional version.',
      )
      await logIngestionValidationFailed(client, {
        contentRequestId,
        agent: 'gpt2',
        errorCode: result.error_code,
        message: result.message,
        stage: 'idempotency',
        actor,
      })
      return result
    }
  }

  // ── Step 5: Map to DB write shapes ────────────────────────────────────────
  const rows = mapGpt2Payload(payload, briefId)

  // ── Step 6: Persist ────────────────────────────────────────────────────────
  const persisted = await persistGpt2(client, rows)
  if (!persisted.success) {
    await logIngestionPersistFailed(client, {
      contentRequestId,
      agent: 'gpt2',
      errorCode: persisted.error_code,
      message: persisted.message,
      actor,
    })
    return persisted
  }
  warnings.push(...persisted.warnings)

  const { draft_id, version_id }: Gpt2PersistResult = persisted.data

  await logIngestionSucceeded(client, {
    contentRequestId,
    agent: 'gpt2',
    createdIds: { draft_id, version_id },
    warnings,
    actor,
  })

  // ── Step 7: Return ────────────────────────────────────────────────────────
  return ingestionOk<Gpt2IngestResult>({ draft_id, version_id }, warnings)
}
