/**
 * GPT 2 end-to-end ingestion orchestrator.
 *
 * Coordinates the full ingestion pipeline for a GPT 2 article/content payload:
 *   1. Parse + normalize the raw JSON input (Zod validation)
 *   2. FK pre-check: verify content_request row exists
 *   3. FK pre-check: verify handoff row exists + belongs to this content_request
 *      — resolves article_brief_id from the handoff row
 *   4. Compute payload fingerprint (SHA-256 of content-meaningful fields)
 *   5. Editorial quality gate (hard-fail shallow drafts before persistence)
 *   6. Idempotency check:
 *       a. No existing draft                                → new ingestion
 *       b. Existing draft, same hash or same run_id,
 *          and force_new_version is NOT true               → duplicate retry → return existing IDs
 *       c. Existing draft, force_new_version: true         → intentional regeneration → create new draft+version
 *       d. Existing draft, different hash, no force flag   → reject (draft_already_exists)
 *   7. Map the normalized payload to DB write shapes (entity mapper) — includes payload_hash + run_id
 *   8. Persist draft + version in FK-safe order
 *   9. Return a structured result with outcome: 'new_ingestion' | 'duplicate_retry' | 'regeneration'
 *
 * Outcome semantics:
 *   - outcome: 'new_ingestion'   — first draft for this content_request; rows written.
 *   - outcome: 'duplicate_retry' — identical payload already ingested (same hash or run_id);
 *                                  no rows written; IDs reference the existing record.
 *   - outcome: 'regeneration'    — force_new_version: true; new draft+version pair created
 *                                  alongside any existing drafts for this content_request.
 *
 * The Supabase client is injected by the caller so this module stays
 * runtime-agnostic (works with service-role client or a test double).
 */

import type { SupabaseClient } from '@supabase/supabase-js'
import { ingestionFail, ingestionOk, IngestionResult, IngestionWarning } from '../errors.js'
import { parseGpt2Payload } from '../parsers/index.js'
import { mapGpt2Payload } from '../mappers/index.js'
import { persistGpt2, Gpt2PersistResult } from '../persistence/index.js'
import { computeGpt2Fingerprint } from '../idempotency/index.js'
import { validateGpt2EditorialQuality } from '../validators/index.js'
import {
  logIngestionStarted,
  logIngestionValidationFailed,
  logIngestionPersistFailed,
  logIngestionSucceeded,
  logIngestionDuplicateRetry,
  logIngestionRegeneration,
} from '../workflow/ingestion-logger.js'

// ─── Public result type ───────────────────────────────────────────────────────

/**
 * Returned on successful GPT 2 ingestion.
 * Provides the caller with the IDs of the created draft and version rows.
 *
 * On a `duplicate_retry` outcome, the IDs reference the existing draft/version;
 * no new rows were written. Always check `result.outcome` before assuming rows
 * were written.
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
 * @param actor       Optional UUID of the user triggering ingestion (null = system).
 *
 * @returns IngestionResult<Gpt2IngestResult>
 *   - success: false                           → nothing was written; error_code + message.
 *   - success: true, outcome: 'new_ingestion'   → draft + version written (first run).
 *   - success: true, outcome: 'duplicate_retry'  → identical payload already ingested;
 *                                                  no rows written; IDs are existing ones.
 *   - success: true, outcome: 'regeneration'     → force_new_version: true; new draft+version
 *                                                  created alongside any existing drafts.
 *
 * force_new_version (on the parsed payload):
 *   When true, the duplicate-retry check is bypassed and a new draft + version pair is
 *   inserted even if a draft already exists for this content_request. This is the intended
 *   path for deliberate AI re-generation. The new draft gets its own payload_hash so
 *   subsequent retries of *this* version are still detected correctly.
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

  // ── Step 1b: Editorial quality gate (pre-persistence hard block) ─────────
  const qualityResult = validateGpt2EditorialQuality(payload)
  if (!qualityResult.ok) {
    const failedRuleNames = qualityResult.failures.map((failure) => failure.rule)
    const summary = failedRuleNames.join(', ')
    const result = ingestionFail(
      'gpt2_editorial_quality_failed',
      `GPT 2 editorial quality gate rejected this draft (${qualityResult.failures.length} failed rules): ${summary}.`,
      {
        failed_rules: qualityResult.failures,
        quality_metrics: qualityResult.metrics,
        quality_thresholds: qualityResult.thresholds,
      },
    )

    await logIngestionValidationFailed(client, {
      contentRequestId,
      agent: 'gpt2',
      errorCode: result.error_code,
      message: result.message,
      stage: 'editorial_quality',
      validationDetails: {
        failed_rule_names: failedRuleNames,
        failed_rule_count: qualityResult.failures.length,
        quality_metrics: qualityResult.metrics,
      },
      actor,
    })

    return result
  }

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

  // ── Step 4: Compute payload fingerprint ───────────────────────────────────
  // Covers article, body_structured, image_plan, content_request_id, handoff_id.
  // Excludes generated_at, run_id, force_new_version (volatile / routing fields).
  const payloadHash = await computeGpt2Fingerprint(payload)

  // ── Step 5: Idempotency check ─────────────────────────────────────────────
  // When force_new_version is true, skip duplicate detection entirely —
  // the caller explicitly wants a new draft regardless of prior ingestion.
  // We still compute and store the hash on the new draft so retries of *this*
  // regenerated version are detected correctly in future calls.
  if (!payload.force_new_version) {
    const { data: existingDraft, error: existingDraftError } = await client
      .from('article_drafts')
      .select('id, payload_hash, run_id')
      .eq('content_request_id', payload.content_request_id)
      .order('created_at', { ascending: false })
      .limit(1)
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
      // Duplicate signals — either one is sufficient to treat this as a safe retry:
      //   1. payload_hash match — identical AI output content was already ingested.
      //      If the stored hash is NULL (pre-migration row), skip hash comparison.
      //   2. run_id match — caller confirmed this is the same AI generation run.
      const isHashMatch = payloadHash !== '' && existingDraft.payload_hash === payloadHash
      const isRunIdMatch =
        payload.run_id != null &&
        existingDraft.run_id != null &&
        existingDraft.run_id === payload.run_id

      if (isHashMatch || isRunIdMatch) {
        // Duplicate retry — look up the most recent version to return complete IDs.
        const { data: existingVersion } = await client
          .from('article_versions')
          .select('id')
          .eq('article_draft_id', existingDraft.id)
          .order('version_number', { ascending: false })
          .limit(1)
          .maybeSingle()

        const reason = isRunIdMatch ? 'run_id_match' : 'payload_hash_match'
        await logIngestionDuplicateRetry(client, {
          contentRequestId,
          agent: 'gpt2',
          existingId: existingDraft.id,
          reason,
          actor,
        })

        return ingestionOk<Gpt2IngestResult>(
          {
            draft_id: existingDraft.id,
            version_id: existingVersion?.id ?? '',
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

      // Different fingerprint + no force flag — conflicting new AI output for the same request.
      const result = ingestionFail(
        'draft_already_exists',
        `An article_drafts row already exists for content_request_id "${contentRequestId}". ` +
          'The incoming payload has a different content fingerprint (new AI output). ' +
          'Set force_new_version: true in the payload to create a new version.',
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

  // ── Step 6: Map to DB write shapes ────────────────────────────────────────
  const rows = mapGpt2Payload(payload, briefId)
  // Attach idempotency fields to the draft row.
  rows.draft.payload_hash = payloadHash || null
  rows.draft.run_id = payload.run_id ?? null

  // ── Step 7: Persist ────────────────────────────────────────────────────────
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

  // Use the correct log function and outcome based on whether this was an
  // intentional regeneration (force_new_version: true) or a first ingestion.
  const isRegeneration = Boolean(payload.force_new_version)

  if (isRegeneration) {
    await logIngestionRegeneration(client, {
      contentRequestId,
      agent: 'gpt2',
      createdIds: { draft_id, version_id },
      warnings,
      actor,
    })
  } else {
    await logIngestionSucceeded(client, {
      contentRequestId,
      agent: 'gpt2',
      createdIds: { draft_id, version_id },
      warnings,
      actor,
    })
  }

  // ── Step 8: Return ────────────────────────────────────────────────────────
  return ingestionOk<Gpt2IngestResult>(
    { draft_id, version_id },
    warnings,
    isRegeneration ? 'regeneration' : 'new_ingestion',
  )
}
