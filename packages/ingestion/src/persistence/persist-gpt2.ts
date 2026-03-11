/**
 * GPT 2 persistence — executes the Gpt2MappedRows write plan against Supabase.
 *
 * Accepts a Supabase client as the first argument so this module stays
 * runtime-agnostic: it works with a service-role admin client, a Next.js
 * Server Action client, or a test double without any code changes.
 *
 * Atomicity strategy (MVP):
 *   1. INSERT article_drafts  → capture draftId.
 *   2. INSERT article_versions (FK: draftId) — if this fails, a compensating
 *      DELETE removes the orphaned draft row before returning failure.
 *
 *   This is not a true DB transaction for the same reason as GPT 1 persistence.
 *   The long-term fix is a PL/pgSQL RPC that wraps both INSERTs in a single
 *   BEGIN/COMMIT block. Tracked as a future migration TODO.
 *
 * Insertion order (FK constraints):
 *   1. article_drafts    → capture draftId
 *   2. article_versions  → FK: article_drafts.id (version 1, immutable snapshot)
 *
 * Returns:
 *   IngestionResult<Gpt2PersistResult>
 *   On success: draft_id + version_id.
 *   On failure: error_code + message; no partial state remains (best-effort).
 */

import type { SupabaseClient } from '@supabase/supabase-js'
import { ingestionFail, ingestionOk, IngestionResult, IngestionWarning } from '../errors.js'
import type { Gpt2MappedRows } from '../mappers/index.js'

// ─── Public result type ───────────────────────────────────────────────────────

export interface Gpt2PersistResult {
  draft_id: string
  version_id: string
}

// ─── Compensating cleanup ─────────────────────────────────────────────────────

/**
 * Best-effort rollback for a failed version insert.
 * Deletes the orphaned article_drafts row; child rows (article_versions) are
 * handled by ON DELETE CASCADE if configured, otherwise the draft delete is
 * still safe since the version insert failed.
 */
async function compensateDraft(
  client: SupabaseClient,
  draftId: string,
  warnings: IngestionWarning[],
): Promise<void> {
  const { error } = await client.from('article_drafts').delete().eq('id', draftId)
  if (error) {
    warnings.push({
      field: 'article_drafts',
      message: `Compensating DELETE on "article_drafts" (id=${draftId}) failed: ${error.message}. Manual cleanup may be required.`,
    })
  }
}

// ─── Persistence function ─────────────────────────────────────────────────────

/**
 * Execute a GPT 2 write plan against Supabase.
 *
 * @param client  Supabase client with sufficient privileges (service role recommended).
 * @param rows    Produced by `mapGpt2Payload(normalizedPayload, briefId)`.
 */
export async function persistGpt2(
  client: SupabaseClient,
  rows: Gpt2MappedRows,
): Promise<IngestionResult<Gpt2PersistResult>> {
  const warnings: IngestionWarning[] = []

  // ── 1. INSERT article_drafts ──────────────────────────────────────────────
  const { data: insertedDraft, error: draftError } = await client
    .from('article_drafts')
    .insert(rows.draft)
    .select('id')
    .single()

  if (draftError || !insertedDraft) {
    return ingestionFail(
      'db_write_failed',
      `Failed to insert article_drafts: ${draftError?.message ?? 'No row returned.'}`,
      { table: 'article_drafts', error: draftError },
    )
  }

  const draftId: string = insertedDraft.id

  // ── 2. INSERT article_versions ────────────────────────────────────────────
  // Build the version row now that we have the real draftId.
  const versionRow = rows.buildVersion(draftId)

  const { data: insertedVersion, error: versionError } = await client
    .from('article_versions')
    .insert(versionRow)
    .select('id')
    .single()

  if (versionError || !insertedVersion) {
    // Compensate: delete the orphaned draft row before returning failure.
    await compensateDraft(client, draftId, warnings)
    return ingestionFail(
      'db_write_failed',
      `Failed to insert article_versions: ${versionError?.message ?? 'No row returned.'}`,
      { table: 'article_versions', error: versionError },
    )
  }

  // ── Success ───────────────────────────────────────────────────────────────
  return ingestionOk<Gpt2PersistResult>(
    {
      draft_id: draftId,
      version_id: insertedVersion.id,
    },
    warnings,
  )
}
