import type { PublishedArticlePayload } from '../types/index.js'

export interface OgImage {
  url: string
  width?: number
  height?: number
  alt?: string
}

export interface DeriveArticleSeoOptions {
  defaultDescription?: string | null
  defaultOgImageUrl?: string | null
}

export interface ArticleSeoFields {
  title: string
  description?: string
  keywords?: string
  canonicalUrl?: string
  publishedTime?: string
  ogImages: OgImage[]
}

export function buildDefaultOgImages(defaultOgImageUrl?: string | null): OgImage[] {
  if (!defaultOgImageUrl) return []
  return [{ url: defaultOgImageUrl, width: 1200, height: 630 }]
}

export function resolveOgImages(
  payload: PublishedArticlePayload,
  defaultOgImageUrl?: string | null,
): OgImage[] {
  for (const slotKey of Object.keys(payload.slots)) {
    const assignments = payload.slots[slotKey] ?? []
    for (const assignment of assignments) {
      const asset = assignment.asset
      if (asset?.public_url) {
        return [{
          url: asset.public_url,
          width: asset.width_px ?? undefined,
          height: asset.height_px ?? undefined,
          alt: asset.alt_text ?? undefined,
        }]
      }
    }
  }

  return buildDefaultOgImages(defaultOgImageUrl)
}

export function deriveArticleSeoFields(
  payload: PublishedArticlePayload,
  options: DeriveArticleSeoOptions = {},
): ArticleSeoFields {
  const { article, delivery } = payload
  const description = article.seo_description ?? article.excerpt ?? options.defaultDescription ?? undefined
  const keywords = article.seo_keywords.length > 0
    ? article.seo_keywords.join(', ')
    : undefined

  return {
    title: article.seo_title ?? article.title,
    description,
    keywords,
    canonicalUrl: delivery.canonical_url ?? undefined,
    publishedTime: delivery.published_at ?? undefined,
    ogImages: resolveOgImages(payload, options.defaultOgImageUrl),
  }
}
