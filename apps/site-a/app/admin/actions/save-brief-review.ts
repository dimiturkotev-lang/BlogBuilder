'use server'

/**
 * app/admin/actions/save-brief-review.ts
 *
 * Phase 6 server action — GPT 1 Brief & Handoff editorial save.
 *
 * Persists an editor's changes to the article_briefs and writer_handoffs rows
 * after a GPT 1 review session. This is the write side of the brief review
 * page at /admin/content-requests/[id]/brief.
 *
 * WHAT IS SAVED:
 *   article_briefs:
 *     - brief_summary, angle, audience, search_intent, seo_direction
 *   writer_handoffs (only if handoffId is provided):
 *     - handoff_summary, writing_instructions, image_direction
 *
 * WHAT IS NOT CHANGED HERE:
 *   - brief_status / handoff_status — status transitions happen via editorial
 *     workflow functions in the DB, not from a raw update.
 *   - sources / claims — not editable in the MVP UI; require their own
 *     workflow to update (e.g. claim verification).
 *   - payload_hash / run_id — set by the GPT 1 ingestion function; not editor fields.
 *
 * NOTE ON GPT 2:
 *   GPT 2 should only be triggered after the editor has reviewed and saved
 *   their corrections here. This action does not enforce that gate — it is a
 *   UI convention, not a DB constraint.
 *
 * RETURN VALUE:
 *   Discriminate on `.ok`:
 *     { ok: false, phase: 'auth' }       → not authenticated
 *     { ok: false, phase: 'validation' } → bad input
 *     { ok: false, phase: 'db' }         → Supabase write failed
 *     { ok: true,  briefId }             → saved successfully
 */

import { requireAdminSession, AdminAuthError } from '@/lib/admin/require-admin-session'
import { createClient } from '@supabase/supabase-js'

// ─── Input ────────────────────────────────────────────────────────────────────

export interface SaveBriefReviewInput {
  /** UUID of the article_briefs row to update. */
  briefId: string

  /** UUID of the writer_handoffs row to update. Omit if no handoff exists. */
  handoffId: string | null

  // Brief fields
  briefSummary: string
  angle: string
  audience: string
  searchIntent: string
  seoDirection: string

  // Handoff fields (only applied when handoffId is set)
  handoffSummary: string
  writingInstructions: string
  imageDirection: string
}

// ─── Output ───────────────────────────────────────────────────────────────────

export type SaveBriefReviewResult =
  | { ok: true; briefId: string }
  | { ok: false; error: string; phase: 'auth' | 'validation' | 'db' }

// ─── Helpers ─────────────────────────────────────────────────────────────────

function makeClient() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!supabaseUrl || !serviceKey) return null
  return createClient(supabaseUrl, serviceKey)
}

// ─── Action ───────────────────────────────────────────────────────────────────

/**
 * Save editorial changes to an article_briefs (and optionally writer_handoffs) row.
 *
 * Called from `BriefReviewForm` client component via `useTransition`.
 */
export async function saveBriefReview(
  input: SaveBriefReviewInput,
): Promise<SaveBriefReviewResult> {
  // ── Auth ──────────────────────────────────────────────────────────────────
  try {
    await requireAdminSession()
  } catch (err) {
    const message = err instanceof AdminAuthError ? err.message : 'Authentication failed.'
    return { ok: false, error: message, phase: 'auth' }
  }

  // ── Validation ────────────────────────────────────────────────────────────
  const briefId = input.briefId?.trim()
  if (!briefId) {
    return { ok: false, error: 'Missing brief ID.', phase: 'validation' }
  }

  // ── Client ────────────────────────────────────────────────────────────────
  const supabase = makeClient()
  if (!supabase) {
    return { ok: false, error: 'Server configuration error.', phase: 'db' }
  }

  // ── Update article_briefs ─────────────────────────────────────────────────
  const { error: briefError } = await supabase
    .from('article_briefs')
    .update({
      brief_summary: input.briefSummary.trim() || null,
      angle: input.angle.trim() || null,
      audience: input.audience.trim() || null,
      search_intent: input.searchIntent.trim() || null,
      seo_direction: input.seoDirection.trim() || null,
      updated_at: new Date().toISOString(),
    })
    .eq('id', briefId)

  if (briefError) {
    return {
      ok: false,
      error: 'Failed to save brief. Please try again.',
      phase: 'db',
    }
  }

  // ── Update writer_handoffs (if present) ───────────────────────────────────
  if (input.handoffId) {
    const { error: handoffError } = await supabase
      .from('writer_handoffs')
      .update({
        handoff_summary: input.handoffSummary.trim() || null,
        writing_instructions: input.writingInstructions.trim() || null,
        image_direction: input.imageDirection.trim() || null,
        updated_at: new Date().toISOString(),
      })
      .eq('id', input.handoffId)

    if (handoffError) {
      return {
        ok: false,
        error: 'Brief saved, but failed to save handoff changes. Please try again.',
        phase: 'db',
      }
    }
  }

  return { ok: true, briefId }
}
