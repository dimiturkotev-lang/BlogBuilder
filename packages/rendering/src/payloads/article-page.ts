import type {
  PublishedArticlePayload,
  RawAsset,
  RawFound,
} from '../types/index.js'

export interface BuildPublishedArticlePayloadOptions {
  raw: RawFound
  siteDomain: string
  articlesPathPrefix?: string
  resolveAssetPublicUrl: (asset: RawAsset) => string | null
}

function asString(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0 ? value : null
}

export function normalizeArticlesPathPrefix(prefix?: string): string {
  const trimmed = (prefix ?? '').trim()
  if (!trimmed) return '/articles'
  if (trimmed === '/') return ''
  if (!trimmed.startsWith('/')) return `/${trimmed}`
  return trimmed
}

export function buildCanonicalArticlePath(slug: string, prefix?: string): string {
  const normalizedPrefix = normalizeArticlesPathPrefix(prefix)
  return `${normalizedPrefix}/${slug}`
}

export function buildCanonicalArticleUrl(
  domain: string,
  slug: string,
  prefix?: string,
): string {
  return `https://${domain}${buildCanonicalArticlePath(slug, prefix)}`
}

function enrichAssetObject(
  raw: RawAsset,
  resolveAssetPublicUrl: (asset: RawAsset) => string | null,
): Record<string, unknown> {
  const existingPublicUrl = asString((raw as unknown as Record<string, unknown>)['public_url'])
  const resolvedPublicUrl = resolveAssetPublicUrl(raw)

  return {
    asset_id: raw.asset_id,
    public_url: resolvedPublicUrl ?? existingPublicUrl ?? '',
    alt_text: raw.alt_text,
    caption: raw.caption,
    attribution: raw.attribution,
    mime_type: raw.mime_type,
    width_px: raw.width_px,
    height_px: raw.height_px,
  }
}

export function enrichPayloadAssets(
  content: Record<string, unknown>,
  resolveAssetPublicUrl: (asset: RawAsset) => string | null,
): Record<string, unknown> {
  const payload = structuredClone(content)

  const slots = payload['slots'] as Record<string, unknown[]> | null
  if (!slots || typeof slots !== 'object') return payload

  for (const slotKey of Object.keys(slots)) {
    const assignments = slots[slotKey]
    if (!Array.isArray(assignments)) continue

    for (const assignment of assignments) {
      if (typeof assignment !== 'object' || assignment === null) continue
      const nextAssignment = assignment as Record<string, unknown>

      if (nextAssignment['asset'] && typeof nextAssignment['asset'] === 'object') {
        nextAssignment['asset'] = enrichAssetObject(
          nextAssignment['asset'] as RawAsset,
          resolveAssetPublicUrl,
        )
      }

      const block = nextAssignment['block'] as Record<string, unknown> | null
      if (!block || typeof block !== 'object') continue

      const data = block['data'] as Record<string, unknown> | undefined
      if (!data || typeof data !== 'object') continue

      if (data['asset_id']) {
        delete data['image_plan']
      }
    }
  }

  return payload
}

export function buildPublishedArticlePayload(
  options: BuildPublishedArticlePayloadOptions,
): PublishedArticlePayload {
  const {
    raw,
    siteDomain,
    articlesPathPrefix,
    resolveAssetPublicUrl,
  } = options

  const enrichedContent = enrichPayloadAssets(
    raw.content as Record<string, unknown>,
    resolveAssetPublicUrl,
  )

  const article = enrichedContent['article'] as Record<string, unknown> | undefined
  const articleSlug = asString(article?.['slug']) ?? ''
  const rawSlots = enrichedContent['slots']
  const normalizedSlots =
    rawSlots && typeof rawSlots === 'object' && !Array.isArray(rawSlots)
      ? (rawSlots as Record<string, unknown>)
      : {}

  return {
    ...enrichedContent,
    slots: normalizedSlots,
    delivery: {
      publish_job_id: raw.delivery.publish_job_id,
      published_at: raw.delivery.published_at,
      canonical_url:
        raw.delivery.published_url ??
        buildCanonicalArticleUrl(siteDomain, articleSlug, articlesPathPrefix),
      publish_mode: raw.delivery.publish_mode,
    },
    site: raw.site,
  } as PublishedArticlePayload
}
