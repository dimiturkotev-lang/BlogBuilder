'use server'

/**
 * app/admin/actions/save-proofread.ts
 *
 * Phase 6 server action — Proofreading editor save.
 *
 * Persists an editor's changes to a single article_versions row.
 * This is the thin 'use server' wrapper that adds admin session auth
 * before delegating to the Supabase update.
 *
 * WHAT IS SAVED:
 *   - Article metadata: title, slug, excerpt
 *   - SEO fields: seo_title, seo_description, seo_keywords
 *   - Editorial note: version_notes
 *   - Structured body: body_structured (only if valid JSON is provided)
 *
 * WHAT IS NOT CHANGED HERE:
 *   - version_status / draft_status (approval flow — Phase 6 next step)
 *   - version_number (versioning — incremented on approval, not on save)
 *   - article_drafts fields (the draft row is updated only through approval)
 *
 * VERSIONING SAFETY:
 *   We write directly to the current article_versions row. A new version row
 *   is created only at approval time (via the editorial action functions in
 *   supabase/functions). This matches the convention used in:
 *     supabase/migrations/20260310115632_create_editorial_action_functions.sql
 *
 * EXTENSION POINTS:
 *   - When approval flow is wired, add a `requestApproval` action next to this
 *     one that sets version_status = 'pending_approval' and logs to approval_logs.
 *   - When preview is wired, add a `getPreviewUrl(versionId)` helper that uses
 *     the shared rendering package to generate a preview payload URL.
 *
 * RETURN VALUE:
 *   Discriminate on `.ok`:
 *     { ok: false, phase: 'auth' }       → not authenticated
 *     { ok: false, phase: 'validation' } → bad input (message in .error)
 *     { ok: false, phase: 'db' }         → Supabase write failed
 *     { ok: true,  versionId }           → saved successfully
 */

import { requireAdminSession, AdminAuthError } from '@/lib/admin/require-admin-session'
import { createClient } from '@supabase/supabase-js'

// ─── Input ────────────────────────────────────────────────────────────────────

export interface SaveProofreadInput {
  /** UUID of the article_versions row to update. */
  versionId: string
  title: string
  slug: string
  excerpt: string
  seoTitle: string
  seoDescription: string
  /**
   * Comma-separated keyword string from the form input.
   * Converted to an array before persisting.
   */
  seoKeywordsRaw: string
  versionNotes: string
  /**
   * Raw JSON string from the textarea editor.
   * If blank, body_structured is left unchanged.
   * If non-blank but invalid JSON, the save is rejected.
   */
  bodyStructuredJson: string
}

// ─── Output ───────────────────────────────────────────────────────────────────

export type SaveProofreadResult =
  | { ok: true; versionId: string }
  | { ok: false; error: string; phase: 'auth' | 'validation' | 'db' }

// ─── Action ───────────────────────────────────────────────────────────────────

/**
 * Save editorial changes to an article_versions row.
 *
 * Called from `ProofreadForm` client component via `useTransition`.
 */
export async function saveProofreadEdits(
  input: SaveProofreadInput,
): Promise<SaveProofreadResult> {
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
      error: 'Slug must contain only lowercase letters, numbers, and hyphens (e.g. my-article-slug).',
      phase: 'validation',
    }
  }

  // Parse body_structured only if provided
  let bodyStructuredPatch: unknown | undefined = undefined
  const rawJson = input.bodyStructuredJson?.trim()
  if (rawJson) {
    try {
      bodyStructuredPatch = JSON.parse(rawJson)
    } catch {
      return {
        ok: false,
        error: 'Body structured JSON is not valid. Fix the JSON syntax before saving.',
        phase: 'validation',
      }
    }
  }

  // Parse keywords: split on comma, trim, filter empty
  const seoKeywords: string[] = (input.seoKeywordsRaw ?? '')
    .split(',')
    .map((k) => k.trim())
    .filter(Boolean)

  // ── Build update payload ──────────────────────────────────────────────────

  const updatePayload: Record<string, unknown> = {
    title: title,
    slug: slug,
    excerpt: input.excerpt?.trim() || null,
    seo_title: input.seoTitle?.trim() || null,
    seo_description: input.seoDescription?.trim() || null,
    seo_keywords: seoKeywords.length > 0 ? seoKeywords : null,
    version_notes: input.versionNotes?.trim() || null,
  }

  // Only patch body_structured if the editor provided valid JSON
  if (bodyStructuredPatch !== undefined) {
    updatePayload.body_structured = bodyStructuredPatch
  }

  // ── Supabase write ────────────────────────────────────────────────────────

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY

  if (!supabaseUrl || !serviceKey) {
    return { ok: false, error: 'Missing server environment variables.', phase: 'db' }
  }

  const supabase = createClient(supabaseUrl, serviceKey)

  const { error: dbError } = await supabase
    .from('article_versions')
    .update(updatePayload)
    .eq('id', versionId)

  if (dbError) {
    return {
      ok: false,
      error: `Failed to save changes: ${dbError.message}`,
      phase: 'db',
    }
  }

  return { ok: true, versionId }
}
