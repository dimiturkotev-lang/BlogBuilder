/**
 * lib/seo.ts
 *
 * SEO and metadata mapping layer for Site A.
 *
 * Responsibility:
 *   Map published article payload fields and site-level configuration
 *   to Next.js Metadata objects. This layer is intentionally site-specific:
 *   it knows about Next.js Metadata types, siteConfig, and the canonical
 *   URL structure. The shared @shelly/rendering package does not.
 *
 * What lives here vs. elsewhere:
 *   - @shelly/rendering     — rendering contract types, block/slot/layout components
 *   - lib/site-config.ts   — env-var-driven site identity and theme tokens
 *   - lib/seo.ts (here)    — Next.js Metadata assembly using both of the above
 *   - app/layout.tsx       — exports static `metadata` (calls buildSiteMetadata)
 *   - app/articles/[slug]  — exports async `generateMetadata` (calls buildArticleMetadata)
 *
 * Reuse for Site B:
 *   Copy this file to apps/site-b/lib/seo.ts and it will automatically use
 *   site-b's siteConfig (different domain, name, theme, OG image, locale).
 *   No changes to the function signatures are needed.
 *
 * Future — localization:
 *   When multiple locales are published for a site, call buildArticleMetadata
 *   with the locale-variant payload and add alternates.languages to the return.
 */

import type { Metadata }                from 'next'
import type { PublishedArticlePayload } from '@shelly/rendering'
import { siteConfig }                   from './site-config'

// ── Types ──────────────────────────────────────────────────────────────────

export interface OgImage {
  url:     string
  width?:  number
  height?: number
  alt?:    string
}

// ── Article metadata ───────────────────────────────────────────────────────

/**
 * Build full Next.js Metadata for an individual article page.
 *
 * Field priority (highest to lowest):
 *   title:       article.seo_title → article.title
 *   description: article.seo_description → article.excerpt → site default
 *   keywords:    article.seo_keywords (array, may be empty)
 *   canonical:   payload.delivery.canonical_url (set by api.ts)
 *   OG image:    first asset found in slots → siteConfig.seo.defaultOgImageUrl → none
 *
 * Returns a "not found" stub when payload is null (so generateMetadata
 * never throws — Next.js still renders a clean 404 head).
 */
export function buildArticleMetadata(
  payload: PublishedArticlePayload | null
): Metadata {
  if (!payload) {
    return {
      title:  'Article Not Found',
      robots: { index: false, follow: false }
    }
  }

  const { article, delivery } = payload
  const canonicalUrl = delivery.canonical_url ?? undefined
  const ogImages     = resolveOgImages(payload)
  const description  = (article.seo_description ?? article.excerpt ?? undefined)

  return {
    // ── Text metadata ──────────────────────────────────────────────────────
    title:       article.seo_title ?? article.title,
    description,
    keywords:    article.seo_keywords.length > 0
      ? article.seo_keywords.join(', ')
      : undefined,

    // ── Canonical URL ──────────────────────────────────────────────────────
    alternates: {
      canonical: canonicalUrl
    },

    // ── Open Graph ─────────────────────────────────────────────────────────
    openGraph: {
      type:          'article',
      title:         article.seo_title ?? article.title,
      description,
      url:           canonicalUrl,
      siteName:      siteConfig.name,
      locale:        siteConfig.seo.ogLocale,
      publishedTime: delivery.published_at ?? undefined,
      ...(ogImages.length > 0 ? { images: ogImages } : {})
    },

    // ── Twitter / X card ───────────────────────────────────────────────────
    twitter: {
      card:        siteConfig.seo.twitterCard,
      title:       article.seo_title ?? article.title,
      description,
      site:        siteConfig.seo.twitterSite ?? undefined,
      ...(ogImages.length > 0
        ? { images: [ogImages[0].url] }
        : {}
      )
    },

    // ── Robots ─────────────────────────────────────────────────────────────
    // Published articles are indexed by default. Adjust per-article if needed
    // once the content model supports a no_index flag.
    robots: {
      index:  true,
      follow: true
    }
  }
}

// ── Site-level metadata (used by root layout) ──────────────────────────────

/**
 * Build the base Metadata object for the root layout.
 * Page-level generateMetadata() outputs are merged on top of this by Next.js.
 * Fields set here serve as fallbacks for pages that don't override them.
 */
export function buildSiteMetadata(): Metadata {
  const ogImages: OgImage[] = siteConfig.seo.defaultOgImageUrl
    ? [{ url: siteConfig.seo.defaultOgImageUrl, width: 1200, height: 630 }]
    : []

  return {
    // title.template applies to all child pages: "Article Title | Site Name"
    title: {
      default:  siteConfig.name,
      template: `%s | ${siteConfig.name}`
    },
    description:  siteConfig.seo.description,
    // metadataBase enables Next.js to resolve relative URLs in metadata
    metadataBase: new URL(`https://${siteConfig.domain}`),
    icons: {
      icon: '/icon.svg',
      shortcut: '/icon.svg',
      apple: '/icon.svg',
    },

    openGraph: {
      siteName: siteConfig.name,
      locale:   siteConfig.seo.ogLocale,
      type:     'website',
      ...(ogImages.length > 0 ? { images: ogImages } : {})
    },

    twitter: {
      card:  siteConfig.seo.twitterCard,
      site:  siteConfig.seo.twitterSite ?? undefined
    },

    robots: {
      index:  true,
      follow: true
    }
  }
}

// ── OG image extraction ────────────────────────────────────────────────────

/**
 * Resolve Open Graph images for an article.
 *
 * Priority:
 *   1. First resolved asset found in any slot (image block or asset_ref)
 *   2. siteConfig.seo.defaultOgImageUrl (site-level fallback)
 *   3. [] (no image — og:image tag is omitted)
 *
 * Walk order follows slot insertion order in the payload.slots object.
 * This means the first slot with an image wins, regardless of slot role.
 * Phase 5: allow layout definitions to mark a "hero" slot as the OG image
 * source so the selection is explicit rather than positional.
 */
export function resolveOgImages(payload: PublishedArticlePayload): OgImage[] {
  for (const slotKey of Object.keys(payload.slots)) {
    const assignments = payload.slots[slotKey] ?? []
    for (const assignment of assignments) {
      const asset = assignment.asset
      if (asset?.public_url) {
        return [{
          url:    asset.public_url,
          width:  asset.width_px  ?? undefined,
          height: asset.height_px ?? undefined,
          alt:    asset.alt_text  ?? undefined
        }]
      }
    }
  }

  // Site-level fallback
  if (siteConfig.seo.defaultOgImageUrl) {
    return [{
      url:    siteConfig.seo.defaultOgImageUrl,
      width:  1200,
      height: 630
    }]
  }

  return []
}
