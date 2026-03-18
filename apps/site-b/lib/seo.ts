/**
 * lib/seo.ts
 *
 * SEO and metadata mapping layer for Site B.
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
 * Future — localization:
 *   When multiple locales are published for a site, call buildArticleMetadata
 *   with the locale-variant payload and add alternates.languages to the return.
 */

import type { Metadata }                from 'next'
import {
  type PublishedArticlePayload,
  type OgImage,
  buildDefaultOgImages,
  deriveArticleSeoFields,
  resolveOgImages as resolveSharedOgImages,
} from '@shelly/rendering'
import { siteConfig }                   from './site-config'

// ── Types ──────────────────────────────────────────────────────────────────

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

  const seo = deriveArticleSeoFields(payload, {
    defaultDescription: siteConfig.seo.description,
    defaultOgImageUrl: siteConfig.seo.defaultOgImageUrl,
  })

  return {
    // ── Text metadata ──────────────────────────────────────────────────────
    title:       seo.title,
    description: seo.description,
    keywords:    seo.keywords,

    // ── Canonical URL ──────────────────────────────────────────────────────
    alternates: {
      canonical: seo.canonicalUrl
    },

    // ── Open Graph ─────────────────────────────────────────────────────────
    openGraph: {
      type:          'article',
      title:         seo.title,
      description:   seo.description,
      url:           seo.canonicalUrl,
      siteName:      siteConfig.name,
      locale:        siteConfig.seo.ogLocale,
      publishedTime: seo.publishedTime,
      ...(seo.ogImages.length > 0 ? { images: seo.ogImages } : {})
    },

    // ── Twitter / X card ───────────────────────────────────────────────────
    twitter: {
      card:        siteConfig.seo.twitterCard,
      title:       seo.title,
      description: seo.description,
      site:        siteConfig.seo.twitterSite ?? undefined,
      ...(seo.ogImages.length > 0
        ? { images: [seo.ogImages[0].url] }
        : {}
      )
    },

    // ── Robots ─────────────────────────────────────────────────────────────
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
  const ogImages: OgImage[] = buildDefaultOgImages(siteConfig.seo.defaultOgImageUrl)

  return {
    title: {
      default:  siteConfig.name,
      template: `%s | ${siteConfig.name}`
    },
    description:  siteConfig.seo.description,
    metadataBase: new URL(`https://${siteConfig.domain}`),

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
 */
export function resolveOgImages(payload: PublishedArticlePayload): OgImage[] {
  return resolveSharedOgImages(payload, siteConfig.seo.defaultOgImageUrl)
}
