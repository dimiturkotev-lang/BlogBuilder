import type { SupabaseClient } from '@supabase/supabase-js'
import type { PublishJobRecord, PublisherInput, PublisherOutput } from './types.js'

export interface PublishJobRunnerParams {
  supabase: SupabaseClient
  jobId: string
  workerId: string
  claimTtlSeconds?: number
  publisher: (input: PublisherInput) => Promise<PublisherOutput>
}

export type PublishJobRunnerResult =
  | {
      outcome: 'not_claimed'
      reason: string
      jobId: string
    }
  | {
      outcome: 'published'
      jobId: string
      publishedUrl: string
      providerReference: string | null
    }
  | {
      outcome: 'retry_scheduled'
      jobId: string
      reason: string
      nextRetryAt: string
    }
  | {
      outcome: 'failed'
      jobId: string
      reason: string
    }

interface RpcClaimResponse {
  claimed: boolean
  reason: string | null
  job: PublishJobRecord | null
}

interface RpcUpdateResponse {
  updated: boolean
  reason: string | null
  terminal_status?: string | null
  job: PublishJobRecord | null
}

function asSingleRow<T>(data: T[] | null): T | null {
  if (!Array.isArray(data) || data.length === 0) return null
  return data[0] ?? null
}

function assertPublishJobRecord(job: PublishJobRecord | null, context: string): PublishJobRecord {
  if (!job) {
    throw new Error(`RPC ${context} returned no publish job payload.`)
  }
  return job
}

export async function runPublishJobById(params: PublishJobRunnerParams): Promise<PublishJobRunnerResult> {
  const {
    supabase,
    jobId,
    workerId,
    publisher,
    claimTtlSeconds = 300,
  } = params

  const claimRpc = await supabase.rpc('rpc_publish_job_claim', {
    p_job_id: jobId,
    p_worker_id: workerId,
    p_claim_ttl_seconds: claimTtlSeconds,
  })

  if (claimRpc.error) {
    throw new Error(`Failed to claim publish job ${jobId}: ${claimRpc.error.message}`)
  }

  const claimRow = asSingleRow(claimRpc.data as RpcClaimResponse[] | null)
  if (!claimRow) {
    throw new Error(`Claim RPC returned no row for publish job ${jobId}.`)
  }

  if (!claimRow.claimed || !claimRow.job) {
    return {
      outcome: 'not_claimed',
      reason: claimRow.reason ?? 'claim_rejected',
      jobId,
    }
  }

  const claimedJob = claimRow.job
  const attemptStartedAt = claimedJob.last_attempted_at ?? new Date().toISOString()
  const correlationId = `publish:${claimedJob.id}:attempt:${claimedJob.attempt_count}`

  const output = await publisher({
    job: claimedJob,
    attempt_started_at: attemptStartedAt,
    correlation_id: correlationId,
  })

  if (output.status === 'published') {
    const completeRpc = await supabase.rpc('rpc_publish_job_complete', {
      p_job_id: claimedJob.id,
      p_worker_id: workerId,
      p_published_url: output.published_url,
      p_external_reference: output.provider_reference ?? null,
      p_payload_snapshot: null,
      p_published_at: attemptStartedAt,
    })

    if (completeRpc.error) {
      throw new Error(`Failed to complete publish job ${claimedJob.id}: ${completeRpc.error.message}`)
    }

    const completeRow = asSingleRow(completeRpc.data as RpcUpdateResponse[] | null)
    if (!completeRow?.updated) {
      throw new Error(`Complete RPC rejected publish job ${claimedJob.id}: ${completeRow?.reason ?? 'unknown'}`)
    }

    const completedJob = assertPublishJobRecord(completeRow.job, 'complete')

    return {
      outcome: 'published',
      jobId: completedJob.id,
      publishedUrl: completedJob.published_url ?? output.published_url,
      providerReference: output.provider_reference ?? null,
    }
  }

  const shouldForceFail = output.status === 'failed' || output.status === 'canceled'
  const retryAt = output.status === 'retry_scheduled' ? output.next_retry_at : null
  const errorCode = output.status === 'failed'
    ? output.error_code
    : output.status === 'retry_scheduled'
      ? output.error_code
      : 'PUBLISH_CANCELED'
  const errorMessage = output.status === 'canceled'
    ? output.reason
    : output.error_message

  const retryRpc = await supabase.rpc('rpc_publish_job_retry', {
    p_job_id: claimedJob.id,
    p_worker_id: workerId,
    p_error_code: errorCode,
    p_error_message: errorMessage,
    p_next_retry_at: retryAt,
    p_force_failed: shouldForceFail,
  })

  if (retryRpc.error) {
    throw new Error(`Failed to update retry status for publish job ${claimedJob.id}: ${retryRpc.error.message}`)
  }

  const retryRow = asSingleRow(retryRpc.data as RpcUpdateResponse[] | null)
  if (!retryRow?.updated) {
    throw new Error(`Retry RPC rejected publish job ${claimedJob.id}: ${retryRow?.reason ?? 'unknown'}`)
  }

  const terminalStatus = retryRow.terminal_status ?? retryRow.job?.job_status

  if (terminalStatus === 'retry_scheduled') {
    const retriedJob = assertPublishJobRecord(retryRow.job, 'retry')
    return {
      outcome: 'retry_scheduled',
      jobId: retriedJob.id,
      reason: errorMessage,
      nextRetryAt: retriedJob.next_retry_at ?? retryAt ?? new Date().toISOString(),
    }
  }

  return {
    outcome: 'failed',
    jobId: claimedJob.id,
    reason: errorMessage,
  }
}
