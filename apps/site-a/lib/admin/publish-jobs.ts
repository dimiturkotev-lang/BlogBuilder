import 'server-only'

import { createClient } from '@supabase/supabase-js'

const MANUAL_PUBLISH_WORKER_ID = 'site-a-admin-manual-worker'

export const PUBLISH_METRIC_WINDOWS = [
  { value: '24h', label: 'Last 24 hours', interval: '24 hours' },
  { value: '7d', label: 'Last 7 days', interval: '7 days' },
  { value: '30d', label: 'Last 30 days', interval: '30 days' },
] as const

export type PublishMetricWindow = (typeof PUBLISH_METRIC_WINDOWS)[number]['value']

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
  claimed_by: string | null
  created_at: string
  execution_worker_id: string | null
  execution_source_label: string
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

interface FetchPublishObservabilityOptions {
  window?: PublishMetricWindow
  recentLimit?: number
}

export interface PublishSiteStatusCount {
  site_id: string
  site_slug: string
  site_domain: string
  total_jobs: number
  published: number
  failed: number
  retry_scheduled: number
  queued: number
  processing: number
  canceled: number
}

export interface PublishObservabilitySummary {
  total_jobs_created: number
  total_published: number
  total_failed: number
  total_retry_scheduled: number
  total_canceled: number
  avg_attempts_per_published_job: number | null
  recent_success_rate: number | null
  recent_failed_count: number
  recent_retry_scheduled_count: number
  recent_published_count: number
  recent_total_terminal_count: number
  recent_window_started_at: string
  per_site_status_counts: PublishSiteStatusCount[]
}

export type PublishObservabilityResult =
  | {
      ok: true
      window: PublishMetricWindow
      windowLabel: string
      summary: PublishObservabilitySummary
      recentFailedJobs: PublishJobAdminRow[]
      recentRetryScheduledJobs: PublishJobAdminRow[]
      recentPublishedJobs: PublishJobAdminRow[]
      note: string
    }
  | {
      ok: false
      error: string
    }

interface JoinedSiteRow {
  slug: string | null
  domain: string | null
}

interface JoinedTargetRow {
  content_request_id: string | null
  sites: JoinedSiteRow | JoinedSiteRow[] | null
}

interface ObservabilityRpcRow {
  total_jobs_created: number | null
  total_published: number | null
  total_failed: number | null
  total_retry_scheduled: number | null
  total_canceled: number | null
  avg_attempts_per_published_job: number | null
  recent_success_rate: number | null
  recent_failed_count: number | null
  recent_retry_scheduled_count: number | null
  recent_published_count: number | null
  recent_total_terminal_count: number | null
  recent_window_started_at: string | null
  per_site_status_counts: unknown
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

function normalizeWindow(value: string | undefined): PublishMetricWindow {
  if (!value) return '24h'
  return PUBLISH_METRIC_WINDOWS.some((item) => item.value === value)
    ? (value as PublishMetricWindow)
    : '24h'
}

function getWindowConfig(window: PublishMetricWindow) {
  return PUBLISH_METRIC_WINDOWS.find((item) => item.value === window) ?? PUBLISH_METRIC_WINDOWS[0]
}

function makeServiceClient() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY

  if (!supabaseUrl || !serviceKey) {
    return { ok: false as const, error: 'Missing server environment variables for publish job fetch.' }
  }

  return {
    ok: true as const,
    client: createClient(supabaseUrl, serviceKey),
  }
}

function parseSiteStatusCounts(input: unknown): PublishSiteStatusCount[] {
  if (!Array.isArray(input)) return []

  return input
    .map((row): PublishSiteStatusCount | null => {
      if (!row || typeof row !== 'object') return null
      const typed = row as Record<string, unknown>

      return {
        site_id: String(typed.site_id ?? ''),
        site_slug: String(typed.site_slug ?? '-'),
        site_domain: String(typed.site_domain ?? '-'),
        total_jobs: Number(typed.total_jobs ?? 0),
        published: Number(typed.published ?? 0),
        failed: Number(typed.failed ?? 0),
        retry_scheduled: Number(typed.retry_scheduled ?? 0),
        queued: Number(typed.queued ?? 0),
        processing: Number(typed.processing ?? 0),
        canceled: Number(typed.canceled ?? 0),
      }
    })
    .filter((row): row is PublishSiteStatusCount => Boolean(row?.site_id))
}

function resolveExecutionSource(workerId: string | null): string {
  if (!workerId) return 'Unknown source'

  const configuredAutomationWorker = process.env.PUBLISH_AUTOMATION_WORKER_ID?.trim() || 'site-a-scheduled-publisher'
  if (workerId === MANUAL_PUBLISH_WORKER_ID) return 'Manual run (admin)'
  if (workerId === configuredAutomationWorker) return 'Automation run (scheduler)'
  return `Worker ${workerId}`
}

type RawJobRow = {
  id: string
  job_status: string
  attempt_count: number | null
  max_attempts: number | null
  last_attempted_at: string | null
  next_retry_at: string | null
  published_url: string | null
  published_at: string | null
  last_error_code: string | null
  last_error_message: string | null
  article_draft_id: string | null
  article_version_id: string | null
  created_at: string
  claimed_by: string | null
  content_request_targets: JoinedTargetRow | JoinedTargetRow[] | null
}

function normalizeJobRows(rows: RawJobRow[], workerByJobId?: Map<string, string | null>): PublishJobAdminRow[] {
  return rows.map((row) => {
    const targetRelation = row.content_request_targets as JoinedTargetRow | JoinedTargetRow[] | null
    const target = Array.isArray(targetRelation) ? (targetRelation[0] ?? null) : targetRelation
    const siteRelation = target?.sites ?? null
    const site = Array.isArray(siteRelation) ? (siteRelation[0] ?? null) : siteRelation
    const workerId = workerByJobId?.get(row.id) ?? row.claimed_by ?? null

    return {
      id: row.id,
      job_status: row.job_status,
      attempt_count: Number(row.attempt_count ?? 0),
      max_attempts: Number(row.max_attempts ?? 0),
      last_attempted_at: row.last_attempted_at,
      next_retry_at: row.next_retry_at,
      published_url: row.published_url,
      published_at: row.published_at,
      last_error_code: row.last_error_code,
      last_error_message: row.last_error_message,
      content_request_id: (target?.content_request_id as string | null) ?? null,
      article_draft_id: row.article_draft_id,
      article_version_id: row.article_version_id,
      site_domain: (site?.domain as string | null) ?? null,
      site_slug: (site?.slug as string | null) ?? null,
      claimed_by: row.claimed_by,
      created_at: row.created_at,
      execution_worker_id: workerId,
      execution_source_label: resolveExecutionSource(workerId),
    }
  })
}

async function fetchWorkerIdsForJobs(jobIds: string[]): Promise<Map<string, string | null>> {
  if (jobIds.length === 0) return new Map<string, string | null>()

  const clientResult = makeServiceClient()
  if (!clientResult.ok) return new Map<string, string | null>()

  const { data, error } = await clientResult.client
    .from('logs')
    .select('entity_id, event_type, created_at, details')
    .eq('entity_type', 'publish_job')
    .in('entity_id', jobIds)
    .in('event_type', ['publish_job_published', 'publish_job_retry_scheduled', 'publish_job_failed', 'publish_job_claimed'])
    .order('created_at', { ascending: false })

  if (error || !data) return new Map<string, string | null>()

  const map = new Map<string, string | null>()

  for (const row of data) {
    const entityId = row.entity_id as string | null
    if (!entityId || map.has(entityId)) continue

    const details = row.details as Record<string, unknown> | null
    const workerId = typeof details?.worker_id === 'string' ? details.worker_id : null
    map.set(entityId, workerId)
  }

  return map
}

async function fetchRecentJobsByStatus(params: {
  status: 'failed' | 'retry_scheduled' | 'published'
  sinceIso: string
  limit: number
}): Promise<PublishJobAdminRow[]> {
  const { status, sinceIso, limit } = params
  const clientResult = makeServiceClient()
  if (!clientResult.ok) return []

  const supabase = clientResult.client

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
      claimed_by,
      content_request_targets (
        content_request_id,
        sites (
          slug,
          domain
        )
      )
    `)
    .eq('job_status', status)
    .limit(limit)

  if (status === 'published') {
    query = query.gte('published_at', sinceIso).order('published_at', { ascending: false })
  } else if (status === 'failed') {
    query = query.or(`failed_at.gte.${sinceIso},updated_at.gte.${sinceIso}`).order('failed_at', { ascending: false })
  } else {
    query = query.or(`last_attempted_at.gte.${sinceIso},updated_at.gte.${sinceIso}`).order('last_attempted_at', { ascending: false })
  }

  const { data, error } = await query
  if (error || !data) return []

  const rawRows = data as unknown as RawJobRow[]
  const workersByJobId = await fetchWorkerIdsForJobs(rawRows.map((row) => row.id))
  return normalizeJobRows(rawRows, workersByJobId)
}

export async function fetchPublishJobsForAdmin(options?: FetchPublishJobsOptions): Promise<PublishJobsAdminResult> {
  const clientResult = makeServiceClient()
  if (!clientResult.ok) return { ok: false, error: clientResult.error }

  const supabase = clientResult.client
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
      claimed_by,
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

  const rawRows = (data ?? []) as unknown as RawJobRow[]
  const workersByJobId = await fetchWorkerIdsForJobs(rawRows.map((row) => row.id))
  const rows = normalizeJobRows(rawRows, workersByJobId)

  return {
    ok: true,
    rows,
    total: rows.length,
  }
}

export async function fetchPublishObservabilityForAdmin(
  options?: FetchPublishObservabilityOptions,
): Promise<PublishObservabilityResult> {
  const clientResult = makeServiceClient()
  if (!clientResult.ok) return { ok: false, error: clientResult.error }

  const supabase = clientResult.client
  const window = normalizeWindow(options?.window)
  const windowConfig = getWindowConfig(window)
  const recentLimit = Math.min(Math.max(options?.recentLimit ?? 12, 1), 50)

  const summaryRpc = await supabase.rpc('rpc_publish_observability_summary', {
    p_window: windowConfig.interval,
  })

  if (summaryRpc.error) {
    return { ok: false, error: `Failed to load observability summary: ${summaryRpc.error.message}` }
  }

  const row = (Array.isArray(summaryRpc.data) ? summaryRpc.data[0] : null) as ObservabilityRpcRow | null
  if (!row) {
    return { ok: false, error: 'Observability summary RPC returned no rows.' }
  }

  const sinceIso = row.recent_window_started_at ?? new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()

  const [recentFailedJobs, recentRetryScheduledJobs, recentPublishedJobs] = await Promise.all([
    fetchRecentJobsByStatus({ status: 'failed', sinceIso, limit: recentLimit }),
    fetchRecentJobsByStatus({ status: 'retry_scheduled', sinceIso, limit: recentLimit }),
    fetchRecentJobsByStatus({ status: 'published', sinceIso, limit: recentLimit }),
  ])

  return {
    ok: true,
    window,
    windowLabel: windowConfig.label,
    summary: {
      total_jobs_created: Number(row.total_jobs_created ?? 0),
      total_published: Number(row.total_published ?? 0),
      total_failed: Number(row.total_failed ?? 0),
      total_retry_scheduled: Number(row.total_retry_scheduled ?? 0),
      total_canceled: Number(row.total_canceled ?? 0),
      avg_attempts_per_published_job:
        row.avg_attempts_per_published_job == null ? null : Number(row.avg_attempts_per_published_job),
      recent_success_rate: row.recent_success_rate == null ? null : Number(row.recent_success_rate),
      recent_failed_count: Number(row.recent_failed_count ?? 0),
      recent_retry_scheduled_count: Number(row.recent_retry_scheduled_count ?? 0),
      recent_published_count: Number(row.recent_published_count ?? 0),
      recent_total_terminal_count: Number(row.recent_total_terminal_count ?? 0),
      recent_window_started_at: sinceIso,
      per_site_status_counts: parseSiteStatusCounts(row.per_site_status_counts),
    },
    recentFailedJobs,
    recentRetryScheduledJobs,
    recentPublishedJobs,
    note:
      'Durable source of truth remains publish_jobs. This observability layer is a lightweight internal read model for Phase 8 operations and can be replaced by external monitoring in later phases.',
  }
}
