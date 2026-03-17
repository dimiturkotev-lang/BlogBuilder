import 'server-only'

import { createClient } from '@supabase/supabase-js'

export type ManualRemediationAction = 'manual_retry' | 'manual_republish' | 'reconcile_only'

interface RetryPrepareRpcRow {
  accepted: boolean
  reason: string | null
  target_job_id: string | null
  target_job_status: string | null
}

interface RepublishPrepareRpcRow {
  accepted: boolean
  reason: string | null
  target_job_id: string | null
  target_job_status: string | null
  source_job_status: string | null
}

export interface ManualRemediationPrepareResult {
  accepted: boolean
  reason: string
  targetJobId: string | null
  targetJobStatus: string | null
  sourceJobStatus?: string | null
}

interface AuditRemediationEventParams {
  actorId: string | null
  action: ManualRemediationAction
  targetJobId: string
  accepted: boolean
  reason: string
  requestedJobId: string
  dispatchedJobId?: string | null
  resultingJobStatus?: string | null
  resultingOutcome?: string | null
  publishedUrl?: string | null
  nextRetryAt?: string | null
  failureDetails?: string | null
}

function asSingleRow<T>(data: T[] | null): T | null {
  if (!Array.isArray(data) || data.length === 0) return null
  return data[0] ?? null
}

function makeClient() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY

  if (!supabaseUrl || !serviceKey) {
    throw new Error('Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY.')
  }

  return createClient(supabaseUrl, serviceKey)
}

export async function prepareManualRetryByJobId(jobId: string): Promise<ManualRemediationPrepareResult> {
  const supabase = makeClient()
  const rpcResult = await supabase.rpc('rpc_publish_job_manual_retry_prepare', {
    p_job_id: jobId,
  })

  if (rpcResult.error) {
    throw new Error(`Failed to prepare manual retry for ${jobId}: ${rpcResult.error.message}`)
  }

  const row = asSingleRow(rpcResult.data as RetryPrepareRpcRow[] | null)
  if (!row) {
    throw new Error(`Retry prepare RPC returned no row for ${jobId}.`)
  }

  return {
    accepted: Boolean(row.accepted),
    reason: row.reason ?? 'unknown',
    targetJobId: row.target_job_id,
    targetJobStatus: row.target_job_status,
  }
}

export async function prepareManualRepublishByJobId(sourceJobId: string): Promise<ManualRemediationPrepareResult> {
  const supabase = makeClient()
  const rpcResult = await supabase.rpc('rpc_publish_job_manual_republish_prepare', {
    p_source_job_id: sourceJobId,
    p_require_mismatch: true,
  })

  if (rpcResult.error) {
    throw new Error(`Failed to prepare manual republish for ${sourceJobId}: ${rpcResult.error.message}`)
  }

  const row = asSingleRow(rpcResult.data as RepublishPrepareRpcRow[] | null)
  if (!row) {
    throw new Error(`Republish prepare RPC returned no row for ${sourceJobId}.`)
  }

  return {
    accepted: Boolean(row.accepted),
    reason: row.reason ?? 'unknown',
    targetJobId: row.target_job_id,
    targetJobStatus: row.target_job_status,
    sourceJobStatus: row.source_job_status,
  }
}

export async function logManualRemediationEvent(params: AuditRemediationEventParams): Promise<void> {
  const supabase = makeClient()

  const { error } = await supabase
    .from('logs')
    .insert({
      entity_type: 'publish_job',
      entity_id: params.targetJobId,
      log_level: params.accepted ? 'info' : 'warning',
      event_type: 'publish_job_manual_remediation',
      message: `${params.action}:${params.accepted ? 'accepted' : 'rejected'}:${params.reason}`,
      created_by: params.actorId,
      details: {
        manual_remediation: {
          action: params.action,
          accepted: params.accepted,
          reason: params.reason,
          requested_job_id: params.requestedJobId,
          dispatched_job_id: params.dispatchedJobId ?? null,
          resulting_job_status: params.resultingJobStatus ?? null,
          resulting_outcome: params.resultingOutcome ?? null,
          published_url: params.publishedUrl ?? null,
          next_retry_at: params.nextRetryAt ?? null,
          failure_details: params.failureDetails ?? null,
        },
      },
    })

  if (error) {
    throw new Error(`Failed to write manual remediation audit log: ${error.message}`)
  }
}
