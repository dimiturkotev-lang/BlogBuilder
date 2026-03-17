import 'server-only'

import { createClient } from '@supabase/supabase-js'
import {
  type SiteAPublishBatchReconciliationResult,
  type SiteAReconciliationReasonCode,
  type SiteAPublishReconciliationResult,
  type SiteAReconciliationOutcome,
  reconcileRecentSiteAPublishedJobs,
  reconcileSiteAPublishJobById,
} from '@/lib/publishing/reconciliation'

export interface PublishReconciliationLogRow {
  log_id: string
  created_at: string
  publish_job_id: string
  outcome: SiteAReconciliationOutcome
  reason_codes: SiteAReconciliationReasonCode[]
  message: string
  site_output_id: string | null
  canonical_url: string | null
  expected_published_url: string | null
}

export type PublishReconciliationLogsResult =
  | {
      ok: true
      rows: PublishReconciliationLogRow[]
      total: number
    }
  | {
      ok: false
      error: string
    }

function makeClient() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY

  if (!supabaseUrl || !serviceKey) {
    return { ok: false as const, error: 'Missing server environment variables for reconciliation fetch.' }
  }

  return {
    ok: true as const,
    client: createClient(supabaseUrl, serviceKey),
  }
}

function parseReconciliationLog(input: {
  id: string
  created_at: string
  entity_id: string
  message: string
  details: unknown
}): PublishReconciliationLogRow | null {
  const details = input.details as Record<string, unknown> | null
  const reconciliation = details?.reconciliation as Record<string, unknown> | undefined

  if (!reconciliation) return null

  const outcomeRaw = reconciliation.outcome
  const outcome: SiteAReconciliationOutcome =
    outcomeRaw === 'ok' || outcomeRaw === 'warning' || outcomeRaw === 'mismatch' || outcomeRaw === 'missing'
      ? outcomeRaw
      : 'warning'

  const reasonCodesRaw = reconciliation.reason_codes
  const reasonCodes = Array.isArray(reasonCodesRaw)
    ? reasonCodesRaw.filter((item): item is SiteAReconciliationReasonCode => typeof item === 'string')
    : []

  const observed = reconciliation.observed as Record<string, unknown> | undefined
  const expected = reconciliation.expected as Record<string, unknown> | undefined

  return {
    log_id: input.id,
    created_at: input.created_at,
    publish_job_id: input.entity_id,
    outcome,
    reason_codes: reasonCodes,
    message: typeof input.message === 'string' ? input.message : 'publish_job_reconciled',
    site_output_id: typeof observed?.site_output_id === 'string' ? observed.site_output_id : null,
    canonical_url: typeof observed?.canonical_url === 'string' ? observed.canonical_url : null,
    expected_published_url: typeof expected?.published_url === 'string' ? expected.published_url : null,
  }
}

export async function runSiteAPublishJobReconciliation(params: {
  jobId: string
  actorId?: string | null
}): Promise<SiteAPublishReconciliationResult> {
  return reconcileSiteAPublishJobById({
    jobId: params.jobId,
    persist: true,
    actorId: params.actorId,
  })
}

export async function runRecentSiteAPublishReconciliation(params?: {
  limit?: number
  actorId?: string | null
}): Promise<SiteAPublishBatchReconciliationResult> {
  return reconcileRecentSiteAPublishedJobs({
    limit: params?.limit,
    persist: true,
    actorId: params?.actorId,
  })
}

export async function fetchRecentPublishReconciliationLogs(params?: {
  limit?: number
}): Promise<PublishReconciliationLogsResult> {
  const clientResult = makeClient()
  if (!clientResult.ok) return { ok: false, error: clientResult.error }

  const limit = Math.min(Math.max(params?.limit ?? 30, 1), 100)

  const { data, error } = await clientResult.client
    .from('logs')
    .select('id, created_at, entity_id, message, details')
    .eq('entity_type', 'publish_job')
    .eq('event_type', 'publish_job_reconciled')
    .order('created_at', { ascending: false })
    .limit(limit)

  if (error) {
    return { ok: false, error: `Failed to load reconciliation logs: ${error.message}` }
  }

  const rows = (data ?? [])
    .map((row) => parseReconciliationLog({
      id: row.id as string,
      created_at: row.created_at as string,
      entity_id: row.entity_id as string,
      message: row.message as string,
      details: row.details,
    }))
    .filter((row): row is PublishReconciliationLogRow => row !== null)

  return {
    ok: true,
    rows,
    total: rows.length,
  }
}
