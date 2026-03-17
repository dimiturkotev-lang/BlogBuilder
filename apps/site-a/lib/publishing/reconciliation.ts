import 'server-only'

import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { siteConfig } from '@/lib/site-config'

export const SITE_A_RECONCILIATION_OUTCOMES = ['ok', 'warning', 'mismatch', 'missing'] as const

export type SiteAReconciliationOutcome = (typeof SITE_A_RECONCILIATION_OUTCOMES)[number]

export const SITE_A_RECONCILIATION_REASON_CODES = {
  JOB_NOT_FOUND: 'JOB_NOT_FOUND',
  JOB_NOT_PUBLISHED: 'JOB_NOT_PUBLISHED',
  JOB_PUBLISHED_URL_MISSING: 'JOB_PUBLISHED_URL_MISSING',
  SITE_OUTPUT_MISSING: 'SITE_OUTPUT_MISSING',
  SITE_OUTPUT_URL_MISMATCH: 'SITE_OUTPUT_URL_MISMATCH',
  SITE_OUTPUT_ARTICLE_VERSION_MISMATCH: 'SITE_OUTPUT_ARTICLE_VERSION_MISMATCH',
  SITE_OUTPUT_ARTICLE_DRAFT_MISMATCH: 'SITE_OUTPUT_ARTICLE_DRAFT_MISMATCH',
  SITE_OUTPUT_LAYOUT_MISMATCH: 'SITE_OUTPUT_LAYOUT_MISMATCH',
  SITE_OUTPUT_SLUG_MISMATCH: 'SITE_OUTPUT_SLUG_MISMATCH',
  SITE_OUTPUT_DOMAIN_MISMATCH: 'SITE_OUTPUT_DOMAIN_MISMATCH',
  SITE_OUTPUT_DUPLICATE_BY_VERSION: 'SITE_OUTPUT_DUPLICATE_BY_VERSION',
  SITE_OUTPUT_DUPLICATE_BY_URL: 'SITE_OUTPUT_DUPLICATE_BY_URL',
} as const

export type SiteAReconciliationReasonCode =
  (typeof SITE_A_RECONCILIATION_REASON_CODES)[keyof typeof SITE_A_RECONCILIATION_REASON_CODES]

interface PublishJobRow {
  id: string
  job_status: string
  published_url: string | null
  article_draft_id: string
  article_version_id: string | null
  content_request_target_id: string
  content_request_targets: {
    site_id: string
    sites: {
      id: string
      slug: string
      domain: string
    }[]
  }[] | null
}

interface SiteAPublishedRow {
  id: string
  publish_job_id: string
  site_id: string
  article_draft_id: string
  article_version_id: string
  layout_id: string
  slug: string
  canonical_url: string
}

interface ArticleVersionRow {
  id: string
  slug: string
  layout_id: string | null
}

interface ArticleDraftRow {
  id: string
  layout_id: string | null
}

export interface SiteAPublishReconciliationResult {
  publish_job_id: string
  checked_at: string
  outcome: SiteAReconciliationOutcome
  reason_codes: SiteAReconciliationReasonCode[]
  message: string
  expected: {
    status: string
    published_url: string | null
    article_draft_id: string
    article_version_id: string | null
    layout_id: string | null
    slug: string | null
    site_domain: string | null
  }
  observed: {
    has_site_output: boolean
    site_output_id: string | null
    canonical_url: string | null
    article_draft_id: string | null
    article_version_id: string | null
    layout_id: string | null
    slug: string | null
    duplicate_by_version_count: number
    duplicate_by_url_count: number
  }
}

export interface SiteAPublishBatchReconciliationResult {
  checked_at: string
  total_checked: number
  ok: number
  warning: number
  mismatch: number
  missing: number
  rows: SiteAPublishReconciliationResult[]
}

function makeClient(): SupabaseClient {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY

  if (!supabaseUrl || !serviceKey) {
    throw new Error('Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY.')
  }

  return createClient(supabaseUrl, serviceKey)
}

function buildExpectedCanonicalUrl(params: { siteDomain: string | null; slug: string | null }): string | null {
  if (!params.siteDomain || !params.slug) return null

  const normalizedPrefix = siteConfig.articlesPathPrefix.startsWith('/')
    ? siteConfig.articlesPathPrefix
    : `/${siteConfig.articlesPathPrefix}`

  return `https://${params.siteDomain}${normalizedPrefix.replace(/\/$/, '')}/${params.slug}`
}

function toHost(url: string | null): string | null {
  if (!url) return null
  try {
    return new URL(url).host
  } catch {
    return null
  }
}

function rankOutcome(current: SiteAReconciliationOutcome, next: SiteAReconciliationOutcome): SiteAReconciliationOutcome {
  const rank: Record<SiteAReconciliationOutcome, number> = {
    ok: 0,
    warning: 1,
    mismatch: 2,
    missing: 3,
  }

  return rank[next] > rank[current] ? next : current
}

function summarizeResult(result: SiteAPublishReconciliationResult): string {
  const reasons = result.reason_codes.length > 0 ? result.reason_codes.join(', ') : 'RECONCILED'
  return `${result.outcome.toUpperCase()} [${reasons}]`
}

async function logReconciliationResult(params: {
  supabase: SupabaseClient
  result: SiteAPublishReconciliationResult
  actorId?: string | null
}): Promise<void> {
  const { supabase, result, actorId = null } = params

  await supabase
    .from('logs')
    .insert({
      entity_type: 'publish_job',
      entity_id: result.publish_job_id,
      log_level: result.outcome === 'ok' ? 'info' : result.outcome === 'warning' ? 'warning' : 'error',
      event_type: 'publish_job_reconciled',
      message: summarizeResult(result),
      created_by: actorId,
      details: {
        reconciliation: {
          checked_at: result.checked_at,
          outcome: result.outcome,
          reason_codes: result.reason_codes,
          expected: result.expected,
          observed: result.observed,
        },
      },
    })
}

export async function reconcileSiteAPublishJobById(params: {
  jobId: string
  persist?: boolean
  actorId?: string | null
  supabase?: SupabaseClient
}): Promise<SiteAPublishReconciliationResult> {
  const supabase = params.supabase ?? makeClient()
  const checkedAt = new Date().toISOString()

  const { data: jobData, error: jobError } = await supabase
    .from('publish_jobs')
    .select(`
      id,
      job_status,
      published_url,
      article_draft_id,
      article_version_id,
      content_request_target_id,
      content_request_targets!inner (
        site_id,
        sites!inner (
          id,
          slug,
          domain
        )
      )
    `)
    .eq('id', params.jobId)
    .limit(1)

  if (jobError) {
    throw new Error(`Failed to load publish job ${params.jobId}: ${jobError.message}`)
  }

  const job = ((jobData ?? [])[0] ?? null) as PublishJobRow | null

  if (!job) {
    return {
      publish_job_id: params.jobId,
      checked_at: checkedAt,
      outcome: 'missing',
      reason_codes: [SITE_A_RECONCILIATION_REASON_CODES.JOB_NOT_FOUND],
      message: 'Publish job does not exist.',
      expected: {
        status: 'unknown',
        published_url: null,
        article_draft_id: '',
        article_version_id: null,
        layout_id: null,
        slug: null,
        site_domain: null,
      },
      observed: {
        has_site_output: false,
        site_output_id: null,
        canonical_url: null,
        article_draft_id: null,
        article_version_id: null,
        layout_id: null,
        slug: null,
        duplicate_by_version_count: 0,
        duplicate_by_url_count: 0,
      },
    }
  }

  const targetRelation = Array.isArray(job.content_request_targets)
    ? (job.content_request_targets[0] ?? null)
    : null
  const siteRelation = targetRelation?.sites
  const site = Array.isArray(siteRelation) ? (siteRelation[0] ?? null) : null

  const { data: outputData, error: outputError } = await supabase
    .from('site_a_published_pages')
    .select('id, publish_job_id, site_id, article_draft_id, article_version_id, layout_id, slug, canonical_url')
    .eq('publish_job_id', job.id)
    .limit(1)

  if (outputError) {
    throw new Error(`Failed to load site-a published output for job ${job.id}: ${outputError.message}`)
  }

  const output = ((outputData ?? [])[0] ?? null) as SiteAPublishedRow | null

  const [versionResult, draftResult] = await Promise.all([
    job.article_version_id
      ? supabase
        .from('article_versions')
        .select('id, slug, layout_id')
        .eq('id', job.article_version_id)
        .maybeSingle<ArticleVersionRow>()
      : Promise.resolve({ data: null, error: null }),
    supabase
      .from('article_drafts')
      .select('id, layout_id')
      .eq('id', job.article_draft_id)
      .maybeSingle<ArticleDraftRow>(),
  ])

  if (versionResult.error) {
    throw new Error(`Failed to load article_version for job ${job.id}: ${versionResult.error.message}`)
  }

  if (draftResult.error) {
    throw new Error(`Failed to load article_draft for job ${job.id}: ${draftResult.error.message}`)
  }

  const expectedSlug = versionResult.data?.slug ?? null
  const expectedLayoutId = versionResult.data?.layout_id ?? draftResult.data?.layout_id ?? null
  const expectedPublishedUrl = buildExpectedCanonicalUrl({
    siteDomain: site?.domain ?? null,
    slug: expectedSlug,
  })

  const expected = {
    status: job.job_status,
    published_url: job.published_url,
    article_draft_id: job.article_draft_id,
    article_version_id: job.article_version_id,
    layout_id: expectedLayoutId,
    slug: expectedSlug,
    site_domain: site?.domain ?? null,
  }

  const observed = {
    has_site_output: Boolean(output),
    site_output_id: output?.id ?? null,
    canonical_url: output?.canonical_url ?? null,
    article_draft_id: output?.article_draft_id ?? null,
    article_version_id: output?.article_version_id ?? null,
    layout_id: output?.layout_id ?? null,
    slug: output?.slug ?? null,
    duplicate_by_version_count: 0,
    duplicate_by_url_count: 0,
  }

  const reasonCodes: SiteAReconciliationReasonCode[] = []
  let outcome: SiteAReconciliationOutcome = 'ok'

  if (job.job_status !== 'published') {
    reasonCodes.push(SITE_A_RECONCILIATION_REASON_CODES.JOB_NOT_PUBLISHED)
    outcome = rankOutcome(outcome, 'warning')
  }

  if (!job.published_url) {
    reasonCodes.push(SITE_A_RECONCILIATION_REASON_CODES.JOB_PUBLISHED_URL_MISSING)
    outcome = rankOutcome(outcome, 'missing')
  }

  if (!output) {
    reasonCodes.push(SITE_A_RECONCILIATION_REASON_CODES.SITE_OUTPUT_MISSING)
    outcome = rankOutcome(outcome, 'missing')
  } else {
    if (job.published_url && output.canonical_url !== job.published_url) {
      reasonCodes.push(SITE_A_RECONCILIATION_REASON_CODES.SITE_OUTPUT_URL_MISMATCH)
      outcome = rankOutcome(outcome, 'mismatch')
    }

    if (job.article_version_id && output.article_version_id !== job.article_version_id) {
      reasonCodes.push(SITE_A_RECONCILIATION_REASON_CODES.SITE_OUTPUT_ARTICLE_VERSION_MISMATCH)
      outcome = rankOutcome(outcome, 'mismatch')
    }

    if (output.article_draft_id !== job.article_draft_id) {
      reasonCodes.push(SITE_A_RECONCILIATION_REASON_CODES.SITE_OUTPUT_ARTICLE_DRAFT_MISMATCH)
      outcome = rankOutcome(outcome, 'mismatch')
    }

    if (expectedLayoutId && output.layout_id !== expectedLayoutId) {
      reasonCodes.push(SITE_A_RECONCILIATION_REASON_CODES.SITE_OUTPUT_LAYOUT_MISMATCH)
      outcome = rankOutcome(outcome, 'mismatch')
    }

    if (expectedSlug && output.slug !== expectedSlug) {
      reasonCodes.push(SITE_A_RECONCILIATION_REASON_CODES.SITE_OUTPUT_SLUG_MISMATCH)
      outcome = rankOutcome(outcome, 'mismatch')
    }

    const outputDomain = toHost(output.canonical_url)
    if (site?.domain && outputDomain && outputDomain !== site.domain) {
      reasonCodes.push(SITE_A_RECONCILIATION_REASON_CODES.SITE_OUTPUT_DOMAIN_MISMATCH)
      outcome = rankOutcome(outcome, 'mismatch')
    }

    if (site?.id && job.article_version_id) {
      const { count: duplicateByVersionCount, error: duplicatesByVersionError } = await supabase
        .from('site_a_published_pages')
        .select('id', { count: 'exact', head: true })
        .eq('site_id', site.id)
        .eq('article_version_id', job.article_version_id)

      if (duplicatesByVersionError) {
        throw new Error(`Failed to check duplicate outputs by version for job ${job.id}: ${duplicatesByVersionError.message}`)
      }

      observed.duplicate_by_version_count = duplicateByVersionCount ?? 0
      if (observed.duplicate_by_version_count > 1) {
        reasonCodes.push(SITE_A_RECONCILIATION_REASON_CODES.SITE_OUTPUT_DUPLICATE_BY_VERSION)
        outcome = rankOutcome(outcome, 'mismatch')
      }
    }

    if (site?.id && output.canonical_url) {
      const { count: duplicateByUrlCount, error: duplicatesByUrlError } = await supabase
        .from('site_a_published_pages')
        .select('id', { count: 'exact', head: true })
        .eq('site_id', site.id)
        .eq('canonical_url', output.canonical_url)

      if (duplicatesByUrlError) {
        throw new Error(`Failed to check duplicate outputs by URL for job ${job.id}: ${duplicatesByUrlError.message}`)
      }

      observed.duplicate_by_url_count = duplicateByUrlCount ?? 0
      if (observed.duplicate_by_url_count > 1) {
        reasonCodes.push(SITE_A_RECONCILIATION_REASON_CODES.SITE_OUTPUT_DUPLICATE_BY_URL)
        outcome = rankOutcome(outcome, 'mismatch')
      }
    }
  }

  if (output && expectedPublishedUrl && output.canonical_url !== expectedPublishedUrl) {
    if (!reasonCodes.includes(SITE_A_RECONCILIATION_REASON_CODES.SITE_OUTPUT_URL_MISMATCH)) {
      reasonCodes.push(SITE_A_RECONCILIATION_REASON_CODES.SITE_OUTPUT_URL_MISMATCH)
    }
    outcome = rankOutcome(outcome, 'mismatch')
  }

  const result: SiteAPublishReconciliationResult = {
    publish_job_id: job.id,
    checked_at: checkedAt,
    outcome,
    reason_codes: reasonCodes,
    message: summarizeResult({
      publish_job_id: job.id,
      checked_at: checkedAt,
      outcome,
      reason_codes: reasonCodes,
      message: '',
      expected,
      observed,
    }),
    expected,
    observed,
  }

  if (params.persist !== false) {
    await logReconciliationResult({
      supabase,
      result,
      actorId: params.actorId,
    })
  }

  return result
}

export async function reconcileRecentSiteAPublishedJobs(params?: {
  limit?: number
  persist?: boolean
  actorId?: string | null
  supabase?: SupabaseClient
}): Promise<SiteAPublishBatchReconciliationResult> {
  const supabase = params?.supabase ?? makeClient()
  const limit = Math.min(Math.max(params?.limit ?? 25, 1), 100)

  const { data, error } = await supabase
    .from('publish_jobs')
    .select('id')
    .eq('job_status', 'published')
    .order('published_at', { ascending: false })
    .limit(limit)

  if (error) {
    throw new Error(`Failed to load recent published jobs for reconciliation: ${error.message}`)
  }

  const checkedAt = new Date().toISOString()
  const rows: SiteAPublishReconciliationResult[] = []

  for (const row of data ?? []) {
    const typed = row as { id: string }
    const result = await reconcileSiteAPublishJobById({
      jobId: typed.id,
      persist: params?.persist,
      actorId: params?.actorId,
      supabase,
    })
    rows.push(result)
  }

  return {
    checked_at: checkedAt,
    total_checked: rows.length,
    ok: rows.filter((row) => row.outcome === 'ok').length,
    warning: rows.filter((row) => row.outcome === 'warning').length,
    mismatch: rows.filter((row) => row.outcome === 'mismatch').length,
    missing: rows.filter((row) => row.outcome === 'missing').length,
    rows,
  }
}
