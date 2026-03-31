import 'server-only'

import type { SupabaseClient } from '@supabase/supabase-js'
import type { BlockPayload } from '@shelly/rendering'

/**
 * lib/admin/translation-overlay.ts
 *
 * Phase 10 — Translation overlay for preview and publish.
 *
 * Loads an approved translation for a given article version + locale,
 * and returns article-level field overrides plus translated body blocks.
 *
 * The caller merges these into the payload, keeping layout/assets/slots
 * from the source version.
 */

// ─── Types ──────────────────────────────────────────────────────────────────

export interface TranslationOverlay {
  title: string
  slug: string
  excerpt: string | null
  seoTitle: string | null
  seoDescription: string | null
  seoKeywords: string[]
  bodyBlocks: BlockPayload[]
}

// ─── Loader ─────────────────────────────────────────────────────────────────

/**
 * Returns an overlay if an approved translation exists for (versionId, locale).
 * Returns null if no approved translation — caller should fall back to source.
 */
export async function loadApprovedTranslationOverlay(
  supabase: SupabaseClient,
  versionId: string,
  locale: string,
  defaultLocale: string,
): Promise<TranslationOverlay | null> {
  // No overlay needed for the default locale
  if (locale === defaultLocale) return null

  const { data: row } = await supabase
    .from('article_translations')
    .select('title, slug, excerpt, body_text, seo_title, seo_description, seo_keywords')
    .eq('article_version_id', versionId)
    .eq('locale', locale)
    .eq('translation_status', 'approved')
    .maybeSingle()

  if (!row) return null

  return {
    title: row.title as string,
    slug: row.slug as string,
    excerpt: (row.excerpt as string | null) ?? null,
    seoTitle: (row.seo_title as string | null) ?? null,
    seoDescription: (row.seo_description as string | null) ?? null,
    seoKeywords: (row.seo_keywords as string[] | null) ?? [],
    bodyBlocks: bodyTextToBlocks(row.body_text as string),
  }
}

// ─── Body text → blocks ─────────────────────────────────────────────────────

/**
 * Converts translated plain body_text into paragraph BlockPayload[].
 *
 * Splits on double-newlines to create separate paragraph blocks.
 * This is an MVP approach — block-level translation is deferred.
 */
function bodyTextToBlocks(bodyText: string): BlockPayload[] {
  if (!bodyText || !bodyText.trim()) return []

  const paragraphs = bodyText
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean)

  return paragraphs.map((text, idx) => ({
    id: `b_tr_${idx + 1}`,
    type: 'paragraph' as const,
    slot: 'body',
    order: idx + 1,
    data: {
      html: escapeHtml(text).replace(/\n/g, '<br>'),
    },
  }))
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
}
