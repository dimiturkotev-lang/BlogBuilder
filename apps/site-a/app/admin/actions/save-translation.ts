'use server'

/**
 * app/admin/actions/save-translation.ts
 *
 * Phase 10 server action — Translation editor save.
 *
 * Upserts a single article_translations row keyed on (article_version_id, locale).
 * If the row already exists, all fields are updated and translation_status is preserved.
 * New rows default to translation_status = 'draft'.
 *
 * RETURN VALUE:
 *   Discriminate on `.ok`:
 *     { ok: false, phase: 'auth' }       → not authenticated
 *     { ok: false, phase: 'validation' } → bad input (message in .error)
 *     { ok: false, phase: 'db' }         → Supabase write failed
 *     { ok: true,  translationId, isNew } → saved successfully
 */

import { requireAdminSession, AdminAuthError } from '@/lib/admin/require-admin-session'
import { createClient } from '@supabase/supabase-js'

// ─── Input ────────────────────────────────────────────────────────────────────

export interface SaveTranslationInput {
  versionId: string
  locale: string
  title: string
  slug: string
  excerpt: string
  bodyText: string
  seoTitle: string
  seoDescription: string
  seoKeywordsRaw: string
}

// ─── Output ───────────────────────────────────────────────────────────────────

export type SaveTranslationResult =
  | { ok: true; translationId: string; isNew: boolean }
  | { ok: false; error: string; phase: 'auth' | 'validation' | 'db' }

// ─── Action ───────────────────────────────────────────────────────────────────

export async function saveTranslation(
  input: SaveTranslationInput,
): Promise<SaveTranslationResult> {
  // ── Auth ──────────────────────────────────────────────────────────────────
  try {
    await requireAdminSession()
  } catch (err) {
    const message = err instanceof AdminAuthError ? err.message : 'Authentication failed.'
    return { ok: false, error: message, phase: 'auth' }
  }

  // ── Validation ────────────────────────────────────────────────────────────

  const versionId = input.versionId?.trim()
  if (!versionId) {
    return { ok: false, error: 'Missing version ID.', phase: 'validation' }
  }

  const locale = input.locale?.trim()
  if (!locale) {
    return { ok: false, error: 'Missing locale.', phase: 'validation' }
  }

  const title = input.title?.trim()
  if (!title) {
    return { ok: false, error: 'Title is required.', phase: 'validation' }
  }

  const slug = input.slug?.trim()
  if (!slug) {
    return { ok: false, error: 'Slug is required.', phase: 'validation' }
  }
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) {
    return {
      ok: false,
      error: 'Slug must contain only lowercase letters, numbers, and hyphens (e.g. moj-artykul).',
      phase: 'validation',
    }
  }

  const bodyText = input.bodyText?.trim()
  if (!bodyText) {
    return { ok: false, error: 'Body text is required.', phase: 'validation' }
  }

  const seoKeywords: string[] = (input.seoKeywordsRaw ?? '')
    .split(',')
    .map((k) => k.trim())
    .filter(Boolean)

  // ── Supabase client ──────────────────────────────────────────────────────

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY

  if (!supabaseUrl || !serviceKey) {
    return { ok: false, error: 'Missing server environment variables.', phase: 'db' }
  }

  const supabase = createClient(supabaseUrl, serviceKey)

  // ── Check for existing row ───────────────────────────────────────────────

  const { data: existing } = await supabase
    .from('article_translations')
    .select('id, translation_status')
    .eq('article_version_id', versionId)
    .eq('locale', locale)
    .maybeSingle()

  const payload = {
    title,
    slug,
    excerpt: input.excerpt?.trim() || null,
    body_text: bodyText,
    seo_title: input.seoTitle?.trim() || null,
    seo_description: input.seoDescription?.trim() || null,
    seo_keywords: seoKeywords,
  }

  // ── Upsert ────────────────────────────────────────────────────────────────

  if (existing) {
    const { error: updateError } = await supabase
      .from('article_translations')
      .update(payload)
      .eq('id', existing.id)

    if (updateError) {
      return { ok: false, error: `Failed to update translation: ${updateError.message}`, phase: 'db' }
    }

    return { ok: true, translationId: existing.id as string, isNew: false }
  }

  const { data: inserted, error: insertError } = await supabase
    .from('article_translations')
    .insert({
      article_version_id: versionId,
      locale,
      ...payload,
      translation_status: 'draft',
    })
    .select('id')
    .single()

  if (insertError || !inserted) {
    return { ok: false, error: `Failed to create translation: ${insertError?.message ?? 'unknown error'}`, phase: 'db' }
  }

  return { ok: true, translationId: inserted.id as string, isNew: true }
}
