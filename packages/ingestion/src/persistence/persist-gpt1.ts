/**
 * GPT 1 persistence — executes the Gpt1WritePlan against Supabase.
 *
 * Accepts a Supabase client as the first argument so this module stays
 * runtime-agnostic: it works with a service-role admin client, a Next.js
 * Server Action client, or a test double without any code changes.
 *
 * Atomicity strategy (MVP):
 *   Inserts run sequentially in FK order. If any write fails after the brief
 *   row is committed, compensating DELETEs are attempted on already-written
 *   rows before returning a failure result.
 *
 *   This is not a true DB transaction. A network fault between a compensating
 *   DELETE and the failure return could leave an orphaned brief row. The
 *   correct long-term fix is a PL/pgSQL RPC wrapper that wraps all INSERTs
 *   in a BEGIN/COMMIT block. That is tracked as a future migration TODO.
 *
 * Insertion order (FK constraints):
 *   1. article_briefs                        → capture briefId
 *   2. sources (FK: brief)                   → build URL → source UUID map
 *   3. claims  (FK: brief + sources)         → individual failures are non-fatal
 *   4. writer_handoffs (FK: brief + request) → hard failure triggers compensate()
 *
 * Returns:
 *   IngestionResult<Gpt1PersistResult>
 *   On success: brief_id, handoff_id, source_count, claim_count, warnings.
 *   On failure: error_code + message; no partial state remains (best-effort).
 */

import type { SupabaseClient } from '@supabase/supabase-js'
import { ingestionFail, ingestionOk, IngestionResult, IngestionWarning } from '../errors.js'
import type { Gpt1WritePlan, SourceInsert, ClaimInsert } from '../mappers/index.js'

// ─── Public result type ───────────────────────────────────────────────────────

export interface Gpt1PersistResult {
  brief_id: string
  handoff_id: string
  /** Number of source rows successfully inserted (may be less than payload.sources.length). */
  source_count: number
  /** Number of claim rows successfully inserted (may be less than payload.claims.length). */
  claim_count: number
}

// ─── Compensating cleanup ─────────────────────────────────────────────────────

/**
 * Best-effort rollback. Deletes child rows first (to satisfy FK constraints
 * if ON DELETE CASCADE is not set), then deletes the brief row itself.
 * Failures during cleanup are surfaced as warnings, not errors.
 */
async function compensate(
  client: SupabaseClient,
  briefId: string,
  warnings: IngestionWarning[],
): Promise<void> {
  // Delete in reverse FK order — safe whether CASCADE is set or not.
  const childTables = ['writer_handoffs', 'claims', 'sources'] as const
  for (const table of childTables) {
    const { error } = await client.from(table).delete().eq('article_brief_id', briefId)
    if (error) {
      warnings.push({
        field: table,
        message: `Compensating DELETE on "${table}" (brief_id=${briefId}) failed: ${error.message}. Manual cleanup may be required.`,
      })
    }
  }
  await client.from('article_briefs').delete().eq('id', briefId)
}

// ─── Persistence function ─────────────────────────────────────────────────────

/**
 * Execute a GPT 1 write plan against Supabase.
 *
 * @param client  Supabase client with sufficient privileges (service role recommended).
 * @param plan    Produced by `buildGpt1WritePlan(normalizedPayload)`.
 */
export async function persistGpt1(
  client: SupabaseClient,
  plan: Gpt1WritePlan,
): Promise<IngestionResult<Gpt1PersistResult>> {
  const warnings: IngestionWarning[] = []

  // ── 1. INSERT article_briefs ──────────────────────────────────────────────
  const { data: insertedBrief, error: briefError } = await client
    .from('article_briefs')
    .insert(plan.brief)
    .select('id')
    .single()

  if (briefError || !insertedBrief) {
    return ingestionFail(
      'db_write_failed',
      `Failed to insert article_briefs: ${briefError?.message ?? 'No row returned.'}`,
      { table: 'article_briefs', error: briefError },
    )
  }

  const briefId: string = insertedBrief.id

  // ── 2. INSERT sources ─────────────────────────────────────────────────────
  // Resolve the article_brief_id placeholder from the mapper.
  const sourcesWithBriefId: SourceInsert[] = plan.sources.map((s) => ({
    ...s,
    article_brief_id: briefId,
  }))

  const urlToSourceId = new Map<string, string>()

  for (const source of sourcesWithBriefId) {
    const { data: insertedSource, error: sourceError } = await client
      .from('sources')
      .insert(source)
      .select('id')
      .single()

    if (sourceError || !insertedSource) {
      // Individual source failures are non-fatal — we warn and continue so a
      // single bad source doesn't abort the entire ingestion run.
      warnings.push({
        field: 'sources',
        message: `Failed to insert source "${source.url}": ${sourceError?.message ?? 'No row returned.'}`,
      })
      continue
    }

    if (source.url) {
      urlToSourceId.set(source.url, insertedSource.id)
    }
  }

  // ── 3. INSERT claims ──────────────────────────────────────────────────────
  // Resolve article_brief_id placeholder; use urlToSourceId for source FK.
  const claimsWithIds: ClaimInsert[] = plan
    .buildClaims(urlToSourceId)
    .map((c) => ({ ...c, article_brief_id: briefId }))

  let claimCount = 0
  for (let i = 0; i < claimsWithIds.length; i++) {
    const claim = claimsWithIds[i]!
    const { error: claimError } = await client.from('claims').insert(claim)

    if (claimError) {
      // Claim failures are non-fatal — a claim with a missing source FK is
      // already filtered by the plan; any remaining failure is a DB-level error.
      warnings.push({
        field: `claims[${i}]`,
        message: `Failed to insert claim at index ${i}: ${claimError.message}`,
      })
      continue
    }
    claimCount++
  }

  // ── 4. INSERT writer_handoffs ─────────────────────────────────────────────
  // Handoff is required — failure here triggers compensating deletes.
  const handoffRow = plan.buildHandoff(briefId)

  const { data: insertedHandoff, error: handoffError } = await client
    .from('writer_handoffs')
    .insert(handoffRow)
    .select('id')
    .single()

  if (handoffError || !insertedHandoff) {
    // Attempt compensating cleanup before returning failure.
    await compensate(client, briefId, warnings)
    return ingestionFail(
      'db_write_failed',
      `Failed to insert writer_handoffs: ${handoffError?.message ?? 'No row returned.'}`,
      { table: 'writer_handoffs', error: handoffError },
    )
  }

  // ── Success ───────────────────────────────────────────────────────────────
  return ingestionOk<Gpt1PersistResult>(
    {
      brief_id: briefId,
      handoff_id: insertedHandoff.id,
      source_count: urlToSourceId.size,
      claim_count: claimCount,
    },
    warnings,
  )
}
