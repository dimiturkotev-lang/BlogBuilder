import type { SupabaseClient } from '@supabase/supabase-js'
import type {
  PublishJobDispatchContext,
  PublishJobRecord,
  PublishSiteCapabilitiesInput,
  PublishResolvedSiteContext,
  PublishJobSiteTarget,
  PublisherHandler,
} from './types.js'
import {
  isPublishingEnabledForSite,
  mergePublishSiteCapabilities,
  normalizePublishSiteCapabilities,
} from './site-capabilities.js'

export interface PublishJobRunnerParams {
  supabase: SupabaseClient
  workerId: string
  actorId?: string | null
  jobId?: string
  targetSiteDomain?: string
  claimTtlSeconds?: number
  resolvePublisher: (context: PublishJobDispatchContext) => Promise<PublisherHandler | null>
  resolveSiteContext?: (context: PublishJobDispatchContext) => Promise<PublishResolvedSiteContext>
  onEvent?: (event: PublishRunnerEvent) => Promise<void> | void
}

export type PublishJobRunnerResult =
  | {
      outcome: 'not_claimed'
      reason: string
      jobId: string | null
    }
  | {
      outcome: 'published'
      jobId: string
      publishedUrl: string
      providerReference: string | null
      siteDomain: string
    }
  | {
      outcome: 'retry_scheduled'
      jobId: string
      reason: string
      nextRetryAt: string
      siteDomain: string
    }
  | {
      outcome: 'failed'
      jobId: string
      reason: string
      siteDomain: string
    }

export interface PublishRunnerEvent {
  type:
    | 'publish_job_not_claimed'
    | 'publish_job_claimed'
    | 'publish_job_dispatched'
    | 'publish_job_published'
    | 'publish_job_retry_scheduled'
    | 'publish_job_failed'
  jobId: string | null
  workerId: string
  siteDomain?: string
  reason?: string
  details?: Record<string, unknown>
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

function asCapabilitiesOverride(value: unknown): PublishSiteCapabilitiesInput | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return undefined
  }

  return value as PublishSiteCapabilitiesInput
}

function asSiteTargetRow(data: unknown): PublishJobSiteTarget | null {
  if (!Array.isArray(data) || data.length === 0) return null
  const row = data[0] as {
    content_request_target_id: string
    target_locale: string | null
    sites:
      | {
          id: string
          site_key?: string | null
          slug: string
          name: string | null
          domain: string
          default_locale: string
          capabilities?: unknown
        }
      | Array<{
          id: string
          site_key?: string | null
          slug: string
          name: string | null
          domain: string
          default_locale: string
          capabilities?: unknown
        }>
      | null
  }

  const site = Array.isArray(row.sites)
    ? row.sites[0]
    : row.sites

  if (!site) return null

  return {
    content_request_target_id: row.content_request_target_id,
    target_locale: row.target_locale,
    site,
  }
}

async function writeAuditLog(params: {
  supabase: SupabaseClient
  event: PublishRunnerEvent
  actorId?: string | null
}): Promise<void> {
  const { supabase, event, actorId = null } = params
  if (!event.jobId) return

  await supabase
    .from('logs')
    .insert({
      entity_type: 'publish_job',
      entity_id: event.jobId,
      log_level: event.type === 'publish_job_failed' ? 'error' : 'info',
      event_type: event.type,
      message: event.reason ?? event.type,
      created_by: actorId,
      details: {
        worker_id: event.workerId,
        site_domain: event.siteDomain ?? null,
        ...event.details,
      },
    })
}

async function emitEvent(params: {
  supabase: SupabaseClient
  event: PublishRunnerEvent
  actorId?: string | null
  onEvent?: (event: PublishRunnerEvent) => Promise<void> | void
}): Promise<void> {
  const { supabase, event, actorId, onEvent } = params

  try {
    await writeAuditLog({ supabase, event, actorId })
  } catch {
    // Logging must not block publishing state transitions.
  }

  if (!onEvent) return
  await onEvent(event)
}

async function loadSiteTargetForJob(params: {
  supabase: SupabaseClient
  job: PublishJobRecord
}): Promise<PublishJobSiteTarget> {
  const { supabase, job } = params

  const targetResult = await supabase
    .from('content_request_targets')
    .select('id, target_locale, sites!inner(id, slug, name, domain, default_locale, capabilities)')
    .eq('id', job.content_request_target_id)
    .limit(1)

  if (targetResult.error) {
    throw new Error(`Failed to load content_request_target for publish job ${job.id}: ${targetResult.error.message}`)
  }

  const siteTarget = asSiteTargetRow((targetResult.data ?? []).map((row) => ({
    content_request_target_id: row.id,
    target_locale: row.target_locale,
    sites: row.sites as Array<{
      id: string
      site_key?: string | null
      slug: string
      name: string | null
      domain: string
      default_locale: string
      capabilities?: unknown
    }>,
  })))

  if (!siteTarget) {
    throw new Error(`No site target found for publish job ${job.id}.`)
  }

  return siteTarget
}

async function claimPublishJob(params: {
  supabase: SupabaseClient
  workerId: string
  claimTtlSeconds: number
  jobId?: string
  targetSiteDomain?: string
}): Promise<RpcClaimResponse | null> {
  const { supabase, workerId, claimTtlSeconds, jobId, targetSiteDomain } = params

  if (jobId) {
    const claimRpc = await supabase.rpc('rpc_publish_job_claim', {
      p_job_id: jobId,
      p_worker_id: workerId,
      p_claim_ttl_seconds: claimTtlSeconds,
    })
    if (claimRpc.error) {
      throw new Error(`Failed to claim publish job ${jobId}: ${claimRpc.error.message}`)
    }
    return asSingleRow(claimRpc.data as RpcClaimResponse[] | null)
  }

  const claimNextRpc = await supabase.rpc('rpc_publish_job_claim_next', {
    p_worker_id: workerId,
    p_claim_ttl_seconds: claimTtlSeconds,
    p_target_site_domain: targetSiteDomain ?? null,
  })

  if (claimNextRpc.error) {
    throw new Error(`Failed to claim next publish job: ${claimNextRpc.error.message}`)
  }

  return asSingleRow(claimNextRpc.data as RpcClaimResponse[] | null)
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
    workerId,
    actorId,
    jobId,
    resolvePublisher,
    resolveSiteContext,
    onEvent,
    claimTtlSeconds = 300,
    targetSiteDomain,
  } = params

  const claimRow = await claimPublishJob({
    supabase,
    workerId,
    claimTtlSeconds,
    jobId,
    targetSiteDomain,
  })

  if (!claimRow) {
    throw new Error('Claim RPC returned no row.')
  }

  if (!claimRow.claimed || !claimRow.job) {
    await emitEvent({
      supabase,
      onEvent,
      event: {
        type: 'publish_job_not_claimed',
        jobId: claimRow.job?.id ?? jobId ?? null,
        workerId,
        reason: claimRow.reason ?? 'claim_rejected',
      },
      actorId,
    })

    return {
      outcome: 'not_claimed',
      reason: claimRow.reason ?? 'claim_rejected',
      jobId: claimRow.job?.id ?? jobId ?? null,
    }
  }

  const claimedJob = claimRow.job
  await emitEvent({
    supabase,
    onEvent,
    event: {
      type: 'publish_job_claimed',
      jobId: claimedJob.id,
      workerId,
      details: { attempt_count: claimedJob.attempt_count },
    },
    actorId,
  })

  let siteTarget: PublishJobSiteTarget
  try {
    siteTarget = await loadSiteTargetForJob({ supabase, job: claimedJob })
  } catch (error) {
    const reason = error instanceof Error ? error.message : 'Failed to resolve site target for publish job.'
    const retryRpc = await supabase.rpc('rpc_publish_job_retry', {
      p_job_id: claimedJob.id,
      p_worker_id: workerId,
      p_error_code: 'SITE_TARGET_LOOKUP_FAILED',
      p_error_message: reason,
      p_next_retry_at: null,
      p_force_failed: true,
    })

    if (retryRpc.error) {
      throw new Error(`Failed to mark publish job ${claimedJob.id} as failed after site-target lookup error: ${retryRpc.error.message}`)
    }

    await emitEvent({
      supabase,
      onEvent,
      event: {
        type: 'publish_job_failed',
        jobId: claimedJob.id,
        workerId,
        reason,
        details: { error_code: 'SITE_TARGET_LOOKUP_FAILED' },
      },
      actorId,
    })

    return {
      outcome: 'failed',
      jobId: claimedJob.id,
      reason,
      siteDomain: 'unknown',
    }
  }

  const dispatchContext = { job: claimedJob, siteTarget }
  const resolvedSiteContext = resolveSiteContext
    ? await resolveSiteContext(dispatchContext)
    : {
      registration: null,
      capabilities: normalizePublishSiteCapabilities(undefined),
    }

  const capabilityOverride = asCapabilitiesOverride(siteTarget.site.capabilities)
  const effectiveSiteContext = {
    ...resolvedSiteContext,
    capabilities: mergePublishSiteCapabilities(
      resolvedSiteContext.capabilities,
      capabilityOverride,
    ),
  }

  if (!isPublishingEnabledForSite(effectiveSiteContext.capabilities)) {
    const retryRpc = await supabase.rpc('rpc_publish_job_retry', {
      p_job_id: claimedJob.id,
      p_worker_id: workerId,
      p_error_code: 'SITE_PUBLISHING_DISABLED',
      p_error_message: `Publishing is disabled for site ${siteTarget.site.domain}.`,
      p_next_retry_at: null,
      p_force_failed: true,
    })

    if (retryRpc.error) {
      throw new Error(`Failed to mark publish-disabled job ${claimedJob.id} as failed: ${retryRpc.error.message}`)
    }

    await emitEvent({
      supabase,
      onEvent,
      event: {
        type: 'publish_job_failed',
        jobId: claimedJob.id,
        workerId,
        siteDomain: siteTarget.site.domain,
        reason: `Publishing disabled for ${siteTarget.site.domain}`,
      },
      actorId,
    })

    return {
      outcome: 'failed',
      jobId: claimedJob.id,
      reason: `Publishing disabled for ${siteTarget.site.domain}`,
      siteDomain: siteTarget.site.domain,
    }
  }

  const publisher = await resolvePublisher(dispatchContext)

  if (!publisher) {
    const retryRpc = await supabase.rpc('rpc_publish_job_retry', {
      p_job_id: claimedJob.id,
      p_worker_id: workerId,
      p_error_code: 'NO_SITE_PUBLISHER_REGISTERED',
      p_error_message: `No publisher registered for site domain ${siteTarget.site.domain}.`,
      p_next_retry_at: null,
      p_force_failed: true,
    })

    if (retryRpc.error) {
      throw new Error(`Failed to mark unhandled site publish job ${claimedJob.id} as failed: ${retryRpc.error.message}`)
    }

    await emitEvent({
      supabase,
      onEvent,
      event: {
        type: 'publish_job_failed',
        jobId: claimedJob.id,
        workerId,
        siteDomain: siteTarget.site.domain,
        reason: `No publisher registered for ${siteTarget.site.domain}`,
      },
      actorId,
    })

    return {
      outcome: 'failed',
      jobId: claimedJob.id,
      reason: `No publisher registered for ${siteTarget.site.domain}`,
      siteDomain: siteTarget.site.domain,
    }
  }

  await emitEvent({
    supabase,
    onEvent,
    event: {
      type: 'publish_job_dispatched',
      jobId: claimedJob.id,
      workerId,
      siteDomain: siteTarget.site.domain,
    },
    actorId,
  })

  const attemptStartedAt = claimedJob.last_attempted_at ?? new Date().toISOString()
  const correlationId = `publish:${claimedJob.id}:attempt:${claimedJob.attempt_count}`

  const output = await publisher({
    job: claimedJob,
    attempt_started_at: attemptStartedAt,
    correlation_id: correlationId,
    siteTarget,
    siteRegistration: effectiveSiteContext.registration,
    siteCapabilities: effectiveSiteContext.capabilities,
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

    await emitEvent({
      supabase,
      onEvent,
      event: {
        type: 'publish_job_published',
        jobId: completedJob.id,
        workerId,
        siteDomain: siteTarget.site.domain,
        details: {
          published_url: completedJob.published_url ?? output.published_url,
          provider_reference: output.provider_reference ?? null,
        },
      },
      actorId,
    })

    return {
      outcome: 'published',
      jobId: completedJob.id,
      publishedUrl: completedJob.published_url ?? output.published_url,
      providerReference: output.provider_reference ?? null,
      siteDomain: siteTarget.site.domain,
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

    await emitEvent({
      supabase,
      onEvent,
      event: {
        type: 'publish_job_retry_scheduled',
        jobId: retriedJob.id,
        workerId,
        siteDomain: siteTarget.site.domain,
        reason: errorMessage,
        details: {
          next_retry_at: retriedJob.next_retry_at ?? retryAt,
          error_code: errorCode,
        },
      },
      actorId,
    })

    return {
      outcome: 'retry_scheduled',
      jobId: retriedJob.id,
      reason: errorMessage,
      nextRetryAt: retriedJob.next_retry_at ?? retryAt ?? new Date().toISOString(),
      siteDomain: siteTarget.site.domain,
    }
  }

  await emitEvent({
    supabase,
    onEvent,
    event: {
      type: 'publish_job_failed',
      jobId: claimedJob.id,
      workerId,
      siteDomain: siteTarget.site.domain,
      reason: errorMessage,
      details: { error_code: errorCode },
    },
    actorId,
  })

  return {
    outcome: 'failed',
    jobId: claimedJob.id,
    reason: errorMessage,
    siteDomain: siteTarget.site.domain,
  }
}

export async function runNextEligiblePublishJob(params: Omit<PublishJobRunnerParams, 'jobId'>): Promise<PublishJobRunnerResult> {
  return runPublishJobById({
    ...params,
    jobId: undefined,
  })
}
