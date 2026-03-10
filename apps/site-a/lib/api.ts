/**
 * lib/api.ts
 *
 * Website data-access layer — the only file that issues Supabase calls.
 *
 * All functions in this file are server-side only (they import from
 * lib/supabase.ts which imports 'server-only'). They are called from:
 *   - Next.js Server Components
 *   - generateStaticParams and generateMetadata
 *   - Route Handlers (if added later)
 *
 * Architecture:
 *   Each function calls a SECURITY DEFINER DB function via Supabase RPC.
 *   The DB functions are in the public schema and only accessible with the
 *   service role key. They return typed JSON from the published-content
 *   read layer (published_articles_v view + assembly logic).
 *
 * Asset URL resolution:
 *   The DB function returns raw asset objects that include storage_bucket
 *   and storage_path (internal storage fields). This layer resolves them
 *   to public_url using Supabase Storage's getPublicUrl() helper, which
 *   is a synchronous URL computation — no network call.
 *   Internal storage fields (storage_bucket, storage_path, uploaded_by,
 *   file_size_bytes, asset_status) are stripped before returning.
 *
 * Phase 5 migration path:
 *   When Edge Functions are deployed, replace `supabaseServer.rpc(...)` calls
 *   with `fetch(edgeFunctionUrl, ...)`. Return types and calling signatures
 *   in this file do not change — only the transport does.
 */
import 'server-only'

import type {
  PublishedArticlePayload,
  ArticleListingResult,
  RawArticleResponse,
  RawFound,
  RawAsset
} from '@shelly/rendering'

import { isRawFound }  from '@shelly/rendering'
import { supabaseServer } from './supabase'
import { siteConfig }    from './site-config'

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

/**
 * Resolve one RawAsset to a public URL string using Supabase Storage.
 * Returns null when bucket or path is missing (should not happen on live site).
 */
function resolvePublicUrl(asset: RawAsset): string | null {
  if (!asset.storage_bucket || !asset.storage_path) return null
  const { data } = supabaseServer.storage
    .from(asset.storage_bucket)
    .getPublicUrl(asset.storage_path)
  return data?.publicUrl ?? null
}

/**
 * Walk a raw content payload (as returned by get_published_article_raw)
 * and replace every asset object with a public-safe version:
 *   - public_url resolved from storage_bucket + storage_path
 *   - storage_bucket, storage_path, file_size_bytes, asset_status,
 *     uploaded_by, file_name stripped (internal fields)
 *
 * The walk is structural — it mutates a deep clone, not the original.
 * Complexity is proportional to the number of slot assignments (typically
 * < 50 per article), so no performance concern at this scale.
 */
function enrichPayloadAssets(
  content: Record<string, unknown>
): Record<string, unknown> {
  // Deep clone to avoid mutating the raw DB response
  const payload = structuredClone(content)

  const slots = payload['slots'] as Record<string, unknown[]> | null
  if (!slots || typeof slots !== 'object') return payload

  for (const slotKey of Object.keys(slots)) {
    const assignments = slots[slotKey]
    if (!Array.isArray(assignments)) continue

    for (const assignment of assignments) {
      if (typeof assignment !== 'object' || assignment === null) continue
      const a = assignment as Record<string, unknown>

      // Enrich top-level asset field (present for asset_ref and image blocks)
      if (a['asset'] && typeof a['asset'] === 'object') {
        a['asset'] = enrichAssetObject(a['asset'] as RawAsset)
      }

      // Enrich asset nested inside an image block's data
      const block = a['block'] as Record<string, unknown> | null
      if (block && typeof block === 'object') {
        const data = block['data'] as Record<string, unknown> | undefined
        if (data && typeof data === 'object' && data['asset_id']) {
          // asset_id is present; the top-level .asset field holds the resolved
          // object. image_plan is an editorial planning field — strip it.
          delete data['image_plan']
        }
      }
    }
  }

  return payload
}

/**
 * Convert one raw asset object to a public-safe ResolvedAsset.
 * Strips internal-only fields and adds public_url.
 */
function enrichAssetObject(raw: RawAsset): Record<string, unknown> {
  const public_url = resolvePublicUrl(raw)
  return {
    asset_id:    raw.asset_id,
    public_url:  public_url ?? '',
    alt_text:    raw.alt_text,
    caption:     raw.caption,
    attribution: raw.attribution,
    mime_type:   raw.mime_type,
    width_px:    raw.width_px,
    height_px:   raw.height_px
    // Excluded: storage_bucket, storage_path, file_name,
    //           file_size_bytes, asset_status, uploaded_by
  }
}

/**
 * Build delivery.canonical_url from site domain + article slug when
 * publish_jobs.published_url is null (Phase 4 — before publishing automation).
 * Phase 5: publishing adapter will set published_url; this fallback becomes unused.
 */
function buildCanonicalUrl(domain: string, slug: string): string {
  // /articles/<slug> is Site A's article URL path convention.
  // When Site B uses a different path prefix (/blog/<slug>), it sets its own
  // path convention here or via an env var (NEXT_PUBLIC_ARTICLES_PATH_PREFIX).
  const prefix = process.env.NEXT_PUBLIC_ARTICLES_PATH_PREFIX ?? '/articles'
  return `https://${domain}${prefix}/${slug}`
}

// ---------------------------------------------------------------------------
// Exported API functions
// ---------------------------------------------------------------------------

/**
 * Fetch a single published article by slug for this site.
 *
 * Returns null when:
 *   - No completed publish job exists for (site_domain, slug)
 *   - The site is inactive
 *   - The DB function returns an internal error
 *
 * The calling page component calls Next.js notFound() on null.
 *
 * @example
 *   const payload = await getPublishedArticle('how-to-choose-right-crm-2026')
 *   if (!payload) notFound()
 */
export async function getPublishedArticle(
  slug: string
): Promise<PublishedArticlePayload | null> {
  const { data, error } = await supabaseServer.rpc(
    'get_published_article_raw',
    {
      p_domain: siteConfig.domain,
      p_slug:   slug
    }
  )

  if (error) {
    // Log server-side only — never surfaces in browser.
    console.error('[getPublishedArticle] RPC error:', error.message, { slug })
    return null
  }

  const response = data as RawArticleResponse
  if (!isRawFound(response)) {
    return null
  }

  return buildPublishedPayload(response)
}

/**
 * Fetch lightweight article listing cards for this site.
 * Used by listing pages (homepage, index, category) and RSS feed builders.
 * Does not fetch body content — only metadata fields.
 *
 * @param limit  Number of articles per page (1–100; server caps at 100)
 * @param offset 0-based pagination offset
 */
export async function getSiteArticleListing(
  limit  = 10,
  offset = 0
): Promise<ArticleListingResult | null> {
  const { data, error } = await supabaseServer.rpc(
    'get_site_article_listing_raw',
    {
      p_domain: siteConfig.domain,
      p_limit:  limit,
      p_offset: offset
    }
  )

  if (error) {
    console.error('[getSiteArticleListing] RPC error:', error.message)
    return null
  }

  const raw = data as {
    site:     Record<string, unknown> | null
    total:    number
    articles: Record<string, unknown>[]
  }

  if (!raw.site) {
    // Site not found or inactive.
    return null
  }

  // Build canonical_url for each listing card (Phase 4 fallback)
  const articles = (raw.articles ?? []).map((article) => ({
    ...article,
    canonical_url:
      (article['published_url'] as string | null) ??
      buildCanonicalUrl(
        siteConfig.domain,
        article['slug'] as string
      )
  }))

  return {
    site:     raw.site as unknown as ArticleListingResult['site'],
    total:    raw.total,
    articles: articles as ArticleListingResult['articles']
  }
}

/**
 * Fetch all published slugs for this site.
 * Used by Next.js generateStaticParams() to pre-render all article pages
 * at build time.
 *
 * Returns an empty array when no published articles exist (new site) or
 * the site domain is not found. generateStaticParams handles an empty array
 * gracefully — no pages are pre-rendered, fallback fetches on demand.
 */
export async function getAllPublishedSlugs(): Promise<string[]> {
  const { data, error } = await supabaseServer.rpc(
    'get_all_published_slugs',
    { p_domain: siteConfig.domain }
  )

  if (error) {
    console.error('[getAllPublishedSlugs] RPC error:', error.message)
    return []
  }

  // data is a jsonb array of slug strings from the DB function
  return Array.isArray(data) ? (data as string[]) : []
}

// ---------------------------------------------------------------------------
// Private — payload builder
// ---------------------------------------------------------------------------

/**
 * Convert a RawFound DB response into a fully typed PublishedArticlePayload.
 * Steps:
 *   1. Enrich all asset objects with resolved public_url
 *   2. Build canonical_url when published_url is null (Phase 4 fallback)
 *   3. Inject delivery and site context envelopes from the DB response
 *   4. Type-assert the result
 *
 * In Phase 5, this function is replaced or supplemented by the Edge Function
 * which performs equivalent enrichment before sending the response.
 */
function buildPublishedPayload(raw: RawFound): PublishedArticlePayload {
  // Enrich asset public URLs and strip internal storage fields
  const enrichedContent = enrichPayloadAssets(
    raw.content as Record<string, unknown>
  )

  // Resolve canonical URL — published_url from DB or computed fallback
  const article = enrichedContent['article'] as { slug: string }
  const canonicalUrl =
    raw.delivery.published_url ??
    buildCanonicalUrl(siteConfig.domain, article.slug)

  // Merge delivery and site context into the render payload.
  // The render payload from build_render_payload() does not include these —
  // they are added at this boundary layer.
  return {
    ...enrichedContent,
    delivery: {
      publish_job_id: raw.delivery.publish_job_id,
      published_at:   raw.delivery.published_at,
      canonical_url:  canonicalUrl,
      publish_mode:   raw.delivery.publish_mode
    },
    site: raw.site
  } as PublishedArticlePayload
}
