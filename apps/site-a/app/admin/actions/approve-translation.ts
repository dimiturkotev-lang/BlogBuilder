'use server'

/**
 * app/admin/actions/approve-translation.ts
 *
 * Phase 10 server action — Approve a translation.
 *
 * Sets translation_status = 'approved' on an existing article_translations row.
 * Idempotent: if already approved, returns success without modification.
 */

import { requireAdminSession, AdminAuthError } from '@/lib/admin/require-admin-session'
import { createClient } from '@supabase/supabase-js'

// ─── Types ──────────────────────────────────────────────────────────────────

export interface ApproveTranslationInput {
  translationId: string
}

export type ApproveTranslationResult =
  | { ok: true; status: 'approved' }
  | { ok: false; error: string }

// ─── Action ─────────────────────────────────────────────────────────────────

export async function approveTranslation(
  input: ApproveTranslationInput,
): Promise<ApproveTranslationResult> {
  // ── Auth ────────────────────────────────────────────────────────────────
  try {
    await requireAdminSession()
  } catch (err) {
    const message = err instanceof AdminAuthError ? err.message : 'Authentication failed.'
    return { ok: false, error: message }
  }

  // ── Validation ──────────────────────────────────────────────────────────
  const translationId = input.translationId?.trim()
  if (!translationId) {
    return { ok: false, error: 'Missing translation ID.' }
  }

  // ── Supabase ────────────────────────────────────────────────────────────
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!supabaseUrl || !serviceKey) {
    return { ok: false, error: 'Missing server environment variables.' }
  }

  const supabase = createClient(supabaseUrl, serviceKey)

  // ── Load row ────────────────────────────────────────────────────────────
  const { data: row, error: selectError } = await supabase
    .from('article_translations')
    .select('id, translation_status')
    .eq('id', translationId)
    .single()

  if (selectError || !row) {
    return { ok: false, error: 'Translation not found.' }
  }

  // ── Idempotent ──────────────────────────────────────────────────────────
  if (row.translation_status === 'approved') {
    return { ok: true, status: 'approved' }
  }

  // ── Update ──────────────────────────────────────────────────────────────
  const { error: updateError } = await supabase
    .from('article_translations')
    .update({ translation_status: 'approved' })
    .eq('id', translationId)

  if (updateError) {
    return { ok: false, error: `Failed to approve: ${updateError.message}` }
  }

  return { ok: true, status: 'approved' }
}
