import 'server-only'

import { createClient } from '@supabase/supabase-js'

export interface PublishJobAdminRow {
  id: string
  job_status: string
  attempt_count: number
  max_attempts: number
  last_attempted_at: string | null
  next_retry_at: string | null
  published_url: string | null
  published_at: string | null
  last_error_code: string | null
  last_error_message: string | null
  content_request_id: string | null
  article_draft_id: string | null
  article_version_id: string | null
  site_domain: string | null
  site_slug: string | null
  created_at: string
}

export type PublishJobsAdminResult =
  | {
      ok: true
      rows: PublishJobAdminRow[]
      total: number
    }
  | {
      ok: false
      error: string
    }

interface FetchPublishJobsOptions {
  status?: string
  limit?: number
}

interface JoinedSiteRow {
  slug: string | null
  domain: string | null
}

interface JoinedTargetRow {
  content_request_id: string | null
  sites: JoinedSiteRow | JoinedSiteRow[] | null
}

const ALLOWED_STATUSES = new Set([
  'queued',
  'processing',
  'retry_scheduled',
  'published',
  'failed',
  'canceled',
])

function normalizeStatus(value: string | undefined): string | null {
  if (!value || value === 'all') return null
  return ALLOWED_STATUSES.has(value) ? value : null
}

export async function fetchPublishJobsForAdmin(options?: FetchPublishJobsOptions): Promise<PublishJobsAdminResult> {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY

  if (!supabaseUrl || !serviceKey) {
    return { ok: false, error: 'Missing server environment variables for publish job fetch.' }
  }

  const supabase = createClient(supabaseUrl, serviceKey)
  const limit = Math.min(Math.max(options?.limit ?? 50, 1), 200)
  const normalizedStatus = normalizeStatus(options?.status)

  let query = supabase
    .from('publish_jobs')
    .select(`
      id,
      job_status,
      attempt_count,
      max_attempts,
      last_attempted_at,
      next_retry_at,
      published_url,
      published_at,
      last_error_code,
      last_error_message,
      article_draft_id,
      article_version_id,
      created_at,
      content_request_targets (
        content_request_id,
        sites (
          slug,
          domain
        )
      )
    `)
    .order('created_at', { ascending: false })
    .limit(limit)

  if (normalizedStatus) {
    query = query.eq('job_status', normalizedStatus)
  }

  const { data, error } = await query

  if (error) {
    return { ok: false, error: `Failed to fetch publish jobs: ${error.message}` }
  }

  const rows: PublishJobAdminRow[] = (data ?? []).map((row) => {
    const targetRelation = row.content_request_targets as JoinedTargetRow | JoinedTargetRow[] | null
    const target = Array.isArray(targetRelation) ? (targetRelation[0] ?? null) : targetRelation
    const siteRelation = target?.sites ?? null
    const site = Array.isArray(siteRelation) ? (siteRelation[0] ?? null) : siteRelation

    return {
      id: row.id as string,
      job_status: row.job_status as string,
      attempt_count: Number(row.attempt_count ?? 0),
      max_attempts: Number(row.max_attempts ?? 0),
      last_attempted_at: (row.last_attempted_at as string | null) ?? null,
      next_retry_at: (row.next_retry_at as string | null) ?? null,
      published_url: (row.published_url as string | null) ?? null,
      published_at: (row.published_at as string | null) ?? null,
      last_error_code: (row.last_error_code as string | null) ?? null,
      last_error_message: (row.last_error_message as string | null) ?? null,
      content_request_id: (target?.content_request_id as string | null) ?? null,
      article_draft_id: (row.article_draft_id as string | null) ?? null,
      article_version_id: (row.article_version_id as string | null) ?? null,
      site_domain: (site?.domain as string | null) ?? null,
      site_slug: (site?.slug as string | null) ?? null,
      created_at: row.created_at as string,
    }
  })

  return {
    ok: true,
    rows,
    total: rows.length,
  }
}
