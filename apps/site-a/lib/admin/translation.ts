/**
 * lib/admin/translation.ts
 *
 * Server-side data access helper for the Phase 10 Translation page.
 *
 * Loads the source article_versions row and any existing article_translations
 * row for the target locale. The source body_structured is flattened to plain
 * text so the translator has a readable reference without block schema exposure.
 *
 * SERVER-ONLY:
 *   Uses the service-role key. Import only from RSC pages or server-only modules.
 */

import 'server-only'
import { createClient } from '@supabase/supabase-js'

// ─── Types ────────────────────────────────────────────────────────────────────

export interface TranslationSourceData {
  title: string
  slug: string
  excerpt: string | null
  bodyText: string
  seoTitle: string | null
  seoDescription: string | null
  seoKeywords: string[]
}

export interface TranslationRowData {
  id: string
  locale: string
  title: string
  slug: string
  excerpt: string | null
  bodyText: string
  seoTitle: string | null
  seoDescription: string | null
  seoKeywords: string[]
  translationStatus: 'draft' | 'approved'
}

export interface TranslationPageData {
  versionId: string
  draftId: string
  contentRequestId: string
  contentRequestTitle: string
  versionNumber: number
  versionStatus: string
  draftStatus: string
  source: TranslationSourceData
  translation: TranslationRowData | null
  targetLocale: string
}

export type TranslationPageResult =
  | { ok: true; data: TranslationPageData }
  | { ok: false; error: string; notFound?: boolean }

// ─── Helpers ─────────────────────────────────────────────────────────────────

function makeClient() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!supabaseUrl || !serviceKey) return null
  return createClient(supabaseUrl, serviceKey)
}

/**
 * Flatten body_structured JSONB blocks into a single plain-text string.
 *
 * Handles the GPT-2 output shape: array of block objects with optional
 * heading, paragraphs, bullet_points, and text fields. HTML tags are
 * stripped. Unknown shapes degrade to empty string rather than crashing.
 */
export function flattenBodyStructuredToText(bodyStructured: unknown): string {
  const blocks = normalizeBlocks(bodyStructured)
  const lines: string[] = []

  for (const block of blocks) {
    if (typeof block !== 'object' || block === null) continue
    const b = block as Record<string, unknown>

    const heading = asText(b.heading)
    if (heading) lines.push(heading, '')

    if (Array.isArray(b.paragraphs)) {
      for (const p of b.paragraphs) {
        const text = asText(p)
        if (text) lines.push(text, '')
      }
    }

    if (Array.isArray(b.bullet_points)) {
      for (const bp of b.bullet_points) {
        const text = asText(bp)
        if (text) lines.push(`- ${text}`)
      }
      if (b.bullet_points.length > 0) lines.push('')
    }

    // Fallback: blocks that use a top-level text or html field
    if (!b.heading && !b.paragraphs && !b.bullet_points) {
      const text = asText(b.text) || asText(b.html)
      if (text) lines.push(text, '')
    }

    // Handle data.text or data.html (rendering-adapter style blocks)
    if (typeof b.data === 'object' && b.data !== null) {
      const d = b.data as Record<string, unknown>
      const text = asText(d.text) || asText(d.html)
      if (text && !b.heading && !b.paragraphs) lines.push(text, '')
    }
  }

  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim()
}

function normalizeBlocks(bodyStructured: unknown): unknown[] {
  if (Array.isArray(bodyStructured)) return bodyStructured
  if (typeof bodyStructured === 'object' && bodyStructured !== null) {
    const obj = bodyStructured as Record<string, unknown>
    if (Array.isArray(obj.blocks)) return obj.blocks
    if (Array.isArray(obj.sections)) return obj.sections
  }
  return []
}

function asText(value: unknown): string {
  if (typeof value !== 'string') return ''
  return value.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
}

// ─── Main query ───────────────────────────────────────────────────────────────

const TARGET_LOCALE = 'pl'

export async function fetchTranslationPageData(
  versionId: string,
): Promise<TranslationPageResult> {
  const supabase = makeClient()
  if (!supabase) {
    return { ok: false, error: 'Missing server environment variables.' }
  }

  // ── 1. Load version row ────────────────────────────────────────────────────
  const { data: versionRow, error: versionError } = await supabase
    .from('article_versions')
    .select(`
      id,
      article_draft_id,
      version_number,
      version_status,
      title,
      slug,
      excerpt,
      body_structured,
      seo_title,
      seo_description,
      seo_keywords,
      created_at
    `)
    .eq('id', versionId)
    .single()

  if (versionError) {
    return {
      ok: false,
      error: versionError.code === 'PGRST116'
        ? 'Article version not found.'
        : `Failed to load article version: ${versionError.message}`,
      notFound: versionError.code === 'PGRST116',
    }
  }

  const draftId = versionRow.article_draft_id as string

  // ── 2. Load parent draft ───────────────────────────────────────────────────
  const { data: draftRow, error: draftError } = await supabase
    .from('article_drafts')
    .select('id, draft_status, content_request_id')
    .eq('id', draftId)
    .single()

  if (draftError || !draftRow) {
    return {
      ok: false,
      error: 'Failed to load parent draft. The version may be orphaned.',
    }
  }

  const contentRequestId = draftRow.content_request_id as string

  // ── 3. Load content request title ─────────────────────────────────────────
  const { data: requestRow, error: requestError } = await supabase
    .from('content_requests')
    .select('id, title')
    .eq('id', contentRequestId)
    .single()

  if (requestError || !requestRow) {
    return {
      ok: false,
      error: 'Failed to load content request. Data may be inconsistent.',
    }
  }

  // ── 4. Load existing translation (if any) ────────────────────────────────
  const { data: translationRow } = await supabase
    .from('article_translations')
    .select('id, locale, title, slug, excerpt, body_text, seo_title, seo_description, seo_keywords, translation_status')
    .eq('article_version_id', versionId)
    .eq('locale', TARGET_LOCALE)
    .maybeSingle()

  // ── 5. Assemble response ──────────────────────────────────────────────────
  const sourceKeywords = versionRow.seo_keywords as string[] | null

  const source: TranslationSourceData = {
    title: versionRow.title as string,
    slug: versionRow.slug as string,
    excerpt: versionRow.excerpt as string | null,
    bodyText: flattenBodyStructuredToText(versionRow.body_structured),
    seoTitle: versionRow.seo_title as string | null,
    seoDescription: versionRow.seo_description as string | null,
    seoKeywords: sourceKeywords ?? [],
  }

  const translation: TranslationRowData | null = translationRow
    ? {
        id: translationRow.id as string,
        locale: translationRow.locale as string,
        title: translationRow.title as string,
        slug: translationRow.slug as string,
        excerpt: translationRow.excerpt as string | null,
        bodyText: translationRow.body_text as string,
        seoTitle: translationRow.seo_title as string | null,
        seoDescription: translationRow.seo_description as string | null,
        seoKeywords: (translationRow.seo_keywords as string[] | null) ?? [],
        translationStatus: translationRow.translation_status as 'draft' | 'approved',
      }
    : null

  return {
    ok: true,
    data: {
      versionId: versionRow.id as string,
      draftId,
      contentRequestId,
      contentRequestTitle: requestRow.title as string,
      versionNumber: versionRow.version_number as number,
      versionStatus: versionRow.version_status as string,
      draftStatus: draftRow.draft_status as string,
      source,
      translation,
      targetLocale: TARGET_LOCALE,
    },
  }
}
