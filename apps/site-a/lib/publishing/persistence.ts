import 'server-only'

import { createHash } from 'node:crypto'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import type { SiteAPublishPayload, SiteAPublishedPageRow } from './types'

interface PersistResult {
  row: SiteAPublishedPageRow
  idempotency: 'reused' | 'upserted'
}

function makeClient(): SupabaseClient {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY

  if (!supabaseUrl || !serviceKey) {
    throw new Error('Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY.')
  }

  return createClient(supabaseUrl, serviceKey)
}

function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value)
  }

  if (Array.isArray(value)) {
    return `[${value.map((item) => stableStringify(item)).join(',')}]`
  }

  const entries = Object.entries(value as Record<string, unknown>)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, val]) => `${JSON.stringify(key)}:${stableStringify(val)}`)

  return `{${entries.join(',')}}`
}

export function computeSiteAPayloadHash(payload: SiteAPublishPayload): string {
  return createHash('sha256')
    .update(stableStringify(payload))
    .digest('hex')
}

export async function persistSiteAPublishedPage(params: {
  payload: SiteAPublishPayload
}): Promise<PersistResult> {
  const { payload } = params
  const supabase = makeClient()

  const payloadHash = computeSiteAPayloadHash(payload)

  const { data: existingByJob, error: existingByJobError } = await supabase
    .from('site_a_published_pages')
    .select('id, publish_job_id, site_id, slug, canonical_path, canonical_url, payload_hash, published_at')
    .eq('publish_job_id', payload.article.publish_job_id)
    .maybeSingle()

  if (existingByJobError) {
    throw new Error(`Failed to check existing site_a_published_pages by publish_job_id: ${existingByJobError.message}`)
  }

  if (existingByJob) {
    return {
      row: existingByJob as SiteAPublishedPageRow,
      idempotency: 'reused',
    }
  }

  const rowToPersist = {
    publish_job_id: payload.article.publish_job_id,
    site_id: payload.target.site_id,
    content_request_target_id: payload.article.content_request_target_id,
    article_draft_id: payload.article.article_draft_id,
    article_version_id: payload.article.article_version_id,
    slug: payload.slug,
    canonical_path: payload.canonical_path,
    canonical_url: payload.canonical_url,
    title: payload.title,
    excerpt: payload.excerpt,
    seo_title: payload.seo.seo_title,
    seo_description: payload.seo.seo_description,
    seo_keywords: payload.seo.seo_keywords,
    layout_id: payload.layout.layout_id,
    layout_key: payload.layout.layout_key,
    body_structured: payload.body_structured,
    slot_assignments: payload.slot_assignments,
    referenced_assets: payload.referenced_assets,
    publish_payload: payload,
    payload_hash: payloadHash,
    published_at: payload.publish_timestamp,
    updated_at: new Date().toISOString(),
  }

  const { data: upserted, error: upsertError } = await supabase
    .from('site_a_published_pages')
    .upsert(rowToPersist, { onConflict: 'site_id,slug' })
    .select('id, publish_job_id, site_id, slug, canonical_path, canonical_url, payload_hash, published_at')
    .single()

  if (upsertError || !upserted) {
    throw new Error(`Failed to persist site_a published page: ${upsertError?.message ?? 'Unknown error'}`)
  }

  return {
    row: upserted as SiteAPublishedPageRow,
    idempotency: 'upserted',
  }
}
