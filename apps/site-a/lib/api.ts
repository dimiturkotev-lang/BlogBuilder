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

import {
  isRawFound,
  isPublishedPayload,
  buildCanonicalArticleUrl,
  buildPublishedArticlePayload,
} from '@shelly/rendering'
import { supabaseServer } from './supabase'
import { siteConfig }    from './site-config'

function asObject(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  return value as Record<string, unknown>
}

function hasUsableSlots(content: Record<string, unknown>): boolean {
  const slots = content['slots']
  return Boolean(slots && typeof slots === 'object' && !Array.isArray(slots))
}

function resolveSlugFromContent(content: Record<string, unknown>): string {
  const article = asObject(content['article'])
  const slug = article?.['slug']
  return typeof slug === 'string' && slug.trim().length > 0 ? slug : ''
}

function toDeliveryEnvelope(raw: RawFound, slug: string): Record<string, unknown> {
  return {
    publish_job_id: raw.delivery.publish_job_id,
    published_at: raw.delivery.published_at,
    canonical_url:
      raw.delivery.published_url ??
      buildCanonicalArticleUrl(siteConfig.domain, slug, siteConfig.articlesPathPrefix),
    publish_mode: raw.delivery.publish_mode,
  }
}

function mergeSnapshotWithRuntimeContext(params: {
  snapshotRenderPayload: Record<string, unknown>
  raw: RawFound
}): PublishedArticlePayload | null {
  const { snapshotRenderPayload, raw } = params
  const merged = {
    ...snapshotRenderPayload,
    delivery: toDeliveryEnvelope(raw, resolveSlugFromContent(snapshotRenderPayload)),
    site: raw.site,
  }

  return isPublishedPayload(merged) ? merged : null
}

async function loadSnapshotRenderPayload(
  slug: string,
  raw: RawFound,
): Promise<PublishedArticlePayload | null> {
  const { data, error } = await supabaseServer
    .from('site_a_published_pages')
    .select('publish_payload, published_at')
    .eq('site_id', raw.site.site_id)
    .eq('slug', slug)
    .order('published_at', { ascending: false })
    .limit(1)
    .maybeSingle()

  if (error) {
    console.error('[getPublishedArticle] Snapshot fallback query error:', error.message, { slug })
    return null
  }

  const publishPayload = asObject(data?.publish_payload)
  const snapshotRenderPayload = asObject(publishPayload?.['render_payload'])
  if (!snapshotRenderPayload || !hasUsableSlots(snapshotRenderPayload)) {
    return null
  }

  return mergeSnapshotWithRuntimeContext({
    snapshotRenderPayload,
    raw,
  })
}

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

  const content = asObject(response.content)
  if (content && !hasUsableSlots(content)) {
    const fallbackPayload = await loadSnapshotRenderPayload(slug, response)
    if (fallbackPayload) {
      return fallbackPayload
    }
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
      buildCanonicalArticleUrl(
        siteConfig.domain,
        article['slug'] as string,
        siteConfig.articlesPathPrefix,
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
  return buildPublishedArticlePayload({
    raw,
    siteDomain: siteConfig.domain,
    articlesPathPrefix: siteConfig.articlesPathPrefix,
    resolveAssetPublicUrl: resolvePublicUrl,
  })
}
