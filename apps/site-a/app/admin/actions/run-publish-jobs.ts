'use server'

import { redirect } from 'next/navigation'
import { isRedirectError } from 'next/dist/client/components/redirect-error'
import { revalidatePath } from 'next/cache'
import { createClient } from '@supabase/supabase-js'
import { AdminAuthError, requireAdminSession } from '@/lib/admin/require-admin-session'
import {
  resolveSiteAPublishAutomationConfig,
  runNextSiteAPublishJob,
  runSiteAPublishAutomationTick,
  runSiteAPublishJobById,
} from '@/lib/publishing'
import { runRecentSiteAPublishReconciliation, runSiteAPublishJobReconciliation } from '@/lib/admin/publish-reconciliation'
import {
  logManualRemediationEvent,
  prepareManualRepublishByJobId,
  prepareManualRetryByJobId,
} from '@/lib/admin/publish-remediation'

type FeedbackScope =
  | 'run_by_id'
  | 'run_next'
  | 'scheduled_tick'
  | 'reconcile_by_id'
  | 'reconcile_recent'
  | 'manual_retry'
  | 'manual_republish'

const MANUAL_PUBLISH_WORKER_ID = 'site-a-admin-manual-worker'
const DEFAULT_RETURN_PATH = '/admin/publish-jobs'
const VALID_RETURN_PATHS = new Set(['/admin/publish-jobs', '/admin/publish-jobs/validation'])

interface JobSnapshot {
  id: string
  job_status: string
  published_url: string | null
  next_retry_at: string | null
}

function makeClient() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!supabaseUrl || !serviceKey) return null
  return createClient(supabaseUrl, serviceKey)
}

async function loadJobSnapshot(jobId: string): Promise<JobSnapshot | null> {
  const supabase = makeClient()
  if (!supabase) return null

  const { data, error } = await supabase
    .from('publish_jobs')
    .select('id, job_status, published_url, next_retry_at')
    .eq('id', jobId)
    .single<JobSnapshot>()

  if (error || !data) return null
  return data
}

function toShort(value: string | null | undefined, max = 240): string | null {
  if (!value) return null
  return value.length <= max ? value : `${value.slice(0, max - 1)}...`
}

function mapManualReason(reason: string): string {
  switch (reason) {
    case 'not_found':
      return 'Publish job not found.'
    case 'already_processing':
      return 'Job is currently processing and cannot be manually remediated.'
    case 'not_failed':
      return 'Manual retry is only available for failed jobs.'
    case 'not_published':
      return 'Manual republish is only available for published jobs.'
    case 'reconciliation_required':
      return 'Run reconciliation first. Republish requires a mismatch/missing reconciliation result.'
    case 'not_mismatched':
      return 'Latest reconciliation is not mismatch/missing, so manual republish was rejected.'
    case 'active_job_exists':
      return 'A queued/processing/retry job already exists for this draft and target. Reusing that job.'
    case 'retry_scheduled':
      return 'Manual retry accepted. Job moved to retry_scheduled for immediate claim.'
    case 'republish_queued':
      return 'Manual republish accepted. New queued job was created.'
    default:
      return reason
  }
}

function normalizeReturnTo(value: string | null | undefined): string {
  if (!value) return DEFAULT_RETURN_PATH
  const trimmed = value.trim()
  return VALID_RETURN_PATHS.has(trimmed) ? trimmed : DEFAULT_RETURN_PATH
}

function revalidatePublishAdminViews() {
  revalidatePath('/admin/publish-jobs')
  revalidatePath('/admin/publish-jobs/validation')
}

function buildRedirectUrl(params: {
  returnTo?: string
  status: string
  window: string
  scope: FeedbackScope
  outcome?: string
  message?: string
  jobId?: string | null
  finalStatus?: string | null
  publishedUrl?: string | null
  nextRetryAt?: string | null
}): string {
  const qp = new URLSearchParams()

  if (params.status && params.status !== 'all') {
    qp.set('status', params.status)
  }

  if (params.window) {
    qp.set('window', params.window)
  }

  qp.set('feedback_scope', params.scope)
  if (params.outcome) qp.set('feedback_outcome', params.outcome)
  if (params.message) qp.set('feedback_message', params.message)
  if (params.jobId) qp.set('feedback_job_id', params.jobId)
  if (params.finalStatus) qp.set('feedback_final_status', params.finalStatus)
  if (params.publishedUrl) qp.set('feedback_published_url', params.publishedUrl)
  if (params.nextRetryAt) qp.set('feedback_next_retry_at', params.nextRetryAt)

  const query = qp.toString()
  const basePath = normalizeReturnTo(params.returnTo)
  return query ? `${basePath}?${query}` : basePath
}

export async function runPublishJobByIdAction(formData: FormData): Promise<void> {
  const status = (formData.get('status')?.toString() ?? 'all').trim() || 'all'
  const window = (formData.get('window')?.toString() ?? '24h').trim() || '24h'
  const returnTo = normalizeReturnTo(formData.get('return_to')?.toString())
  const jobId = (formData.get('job_id')?.toString() ?? '').trim()
  let actorId: string | null = null

  try {
    const session = await requireAdminSession()
    actorId = session.actorId
  } catch (error) {
    const message = error instanceof AdminAuthError ? error.message : 'Authentication failed.'
    redirect(buildRedirectUrl({ returnTo, status, window, scope: 'run_by_id', outcome: 'failed', message }))
  }

  if (!jobId) {
    redirect(buildRedirectUrl({
      returnTo,
      status,
      window,
      scope: 'run_by_id',
      outcome: 'failed',
      message: 'Job ID is required.',
    }))
  }

  try {
    const result = await runSiteAPublishJobById({
      jobId,
      workerId: MANUAL_PUBLISH_WORKER_ID,
      actorId,
    })
    const snapshot = result.jobId ? await loadJobSnapshot(result.jobId) : null

    revalidatePublishAdminViews()

    if (result.outcome === 'published') {
      redirect(buildRedirectUrl({
        returnTo,
        status,
        window,
        scope: 'run_by_id',
        outcome: 'published',
        message: 'Publish job executed successfully.',
        jobId: result.jobId,
        finalStatus: snapshot?.job_status ?? 'published',
        publishedUrl: snapshot?.published_url ?? result.publishedUrl,
      }))
    }

    if (result.outcome === 'retry_scheduled') {
      redirect(buildRedirectUrl({
        returnTo,
        status,
        window,
        scope: 'run_by_id',
        outcome: 'retry_scheduled',
        message: toShort(result.reason) ?? 'Retry scheduled.',
        jobId: result.jobId,
        finalStatus: snapshot?.job_status ?? 'retry_scheduled',
        nextRetryAt: snapshot?.next_retry_at ?? result.nextRetryAt,
      }))
    }

    if (result.outcome === 'failed') {
      redirect(buildRedirectUrl({
        returnTo,
        status,
        window,
        scope: 'run_by_id',
        outcome: 'failed',
        message: toShort(result.reason) ?? 'Job failed.',
        jobId: result.jobId,
        finalStatus: snapshot?.job_status ?? 'failed',
      }))
    }

    redirect(buildRedirectUrl({
      returnTo,
      status,
      window,
      scope: 'run_by_id',
      outcome: 'not_claimed',
      message: toShort(result.reason) ?? 'Job was not claimable.',
      jobId: result.jobId,
      finalStatus: snapshot?.job_status ?? null,
    }))
  } catch (error) {
    if (isRedirectError(error)) {
      throw error
    }

    const message = error instanceof Error ? toShort(error.message) ?? undefined : 'Unexpected run error.'
    redirect(buildRedirectUrl({
      returnTo,
      status,
      window,
      scope: 'run_by_id',
      outcome: 'failed',
      message,
      jobId,
    }))
  }
}

export async function runNextPublishJobAction(formData: FormData): Promise<void> {
  const status = (formData.get('status')?.toString() ?? 'all').trim() || 'all'
  const window = (formData.get('window')?.toString() ?? '24h').trim() || '24h'
  const returnTo = normalizeReturnTo(formData.get('return_to')?.toString())
  let actorId: string | null = null

  try {
    const session = await requireAdminSession()
    actorId = session.actorId
  } catch (error) {
    const message = error instanceof AdminAuthError ? error.message : 'Authentication failed.'
    redirect(buildRedirectUrl({ returnTo, status, window, scope: 'run_next', outcome: 'failed', message }))
  }

  try {
    const result = await runNextSiteAPublishJob({
      workerId: MANUAL_PUBLISH_WORKER_ID,
      actorId,
    })
    const snapshot = result.jobId ? await loadJobSnapshot(result.jobId) : null

    revalidatePublishAdminViews()

    if (result.outcome === 'published') {
      redirect(buildRedirectUrl({
        returnTo,
        status,
        window,
        scope: 'run_next',
        outcome: 'published',
        message: 'Next eligible job published successfully.',
        jobId: result.jobId,
        finalStatus: snapshot?.job_status ?? 'published',
        publishedUrl: snapshot?.published_url ?? result.publishedUrl,
      }))
    }

    if (result.outcome === 'retry_scheduled') {
      redirect(buildRedirectUrl({
        returnTo,
        status,
        window,
        scope: 'run_next',
        outcome: 'retry_scheduled',
        message: toShort(result.reason) ?? 'Retry scheduled.',
        jobId: result.jobId,
        finalStatus: snapshot?.job_status ?? 'retry_scheduled',
        nextRetryAt: snapshot?.next_retry_at ?? result.nextRetryAt,
      }))
    }

    if (result.outcome === 'failed') {
      redirect(buildRedirectUrl({
        returnTo,
        status,
        window,
        scope: 'run_next',
        outcome: 'failed',
        message: toShort(result.reason) ?? 'Job failed.',
        jobId: result.jobId,
        finalStatus: snapshot?.job_status ?? 'failed',
      }))
    }

    redirect(buildRedirectUrl({
      returnTo,
      status,
      window,
      scope: 'run_next',
      outcome: 'not_claimed',
      message: toShort(result.reason) ?? 'No eligible jobs to claim.',
      jobId: result.jobId,
      finalStatus: snapshot?.job_status ?? null,
    }))
  } catch (error) {
    const message = error instanceof Error ? toShort(error.message) ?? undefined : 'Unexpected run error.'
    redirect(buildRedirectUrl({
      returnTo,
      status,
      window,
      scope: 'run_next',
      outcome: 'failed',
      message,
    }))
  }
}

export async function runReconcilePublishJobByIdAction(formData: FormData): Promise<void> {
  const status = (formData.get('status')?.toString() ?? 'all').trim() || 'all'
  const window = (formData.get('window')?.toString() ?? '24h').trim() || '24h'
  const returnTo = normalizeReturnTo(formData.get('return_to')?.toString())
  const jobId = (formData.get('job_id')?.toString() ?? '').trim()
  let actorId: string | null = null

  try {
    const session = await requireAdminSession()
    actorId = session.actorId
  } catch (error) {
    const message = error instanceof AdminAuthError ? error.message : 'Authentication failed.'
    redirect(buildRedirectUrl({ returnTo, status, window, scope: 'reconcile_by_id', outcome: 'failed', message }))
  }

  if (!jobId) {
    redirect(buildRedirectUrl({
      returnTo,
      status,
      window,
      scope: 'reconcile_by_id',
      outcome: 'failed',
      message: 'Job ID is required for reconciliation.',
    }))
  }

  try {
    const result = await runSiteAPublishJobReconciliation({
      jobId,
      actorId,
    })

    await logManualRemediationEvent({
      actorId,
      action: 'reconcile_only',
      targetJobId: jobId,
      accepted: true,
      reason: 'reconciled',
      requestedJobId: jobId,
      dispatchedJobId: jobId,
      resultingJobStatus: result.expected.status,
      resultingOutcome: result.outcome,
      publishedUrl: result.observed.canonical_url ?? result.expected.published_url,
    })

    revalidatePublishAdminViews()

    redirect(buildRedirectUrl({
      returnTo,
      status,
      window,
      scope: 'reconcile_by_id',
      outcome: result.outcome,
      message: toShort(result.reason_codes.join(', ')) ?? 'Reconciliation completed.',
      jobId: result.publish_job_id,
      finalStatus: result.outcome,
      publishedUrl: result.observed.canonical_url ?? result.expected.published_url,
    }))
  } catch (error) {
    const message = error instanceof Error ? toShort(error.message) ?? undefined : 'Unexpected reconciliation error.'

    if (jobId) {
      try {
        await logManualRemediationEvent({
          actorId,
          action: 'reconcile_only',
          targetJobId: jobId,
          accepted: false,
          reason: 'reconcile_error',
          requestedJobId: jobId,
          failureDetails: message ?? null,
        })
      } catch {
        // Audit errors should not hide the original action error feedback.
      }
    }

    redirect(buildRedirectUrl({
      returnTo,
      status,
      window,
      scope: 'reconcile_by_id',
      outcome: 'failed',
      message,
      jobId,
    }))
  }
}

export async function runReconcileRecentPublishedJobsAction(formData: FormData): Promise<void> {
  const status = (formData.get('status')?.toString() ?? 'all').trim() || 'all'
  const window = (formData.get('window')?.toString() ?? '24h').trim() || '24h'
  const returnTo = normalizeReturnTo(formData.get('return_to')?.toString())
  const limitInput = Number(formData.get('limit')?.toString() ?? '20')
  const limit = Number.isFinite(limitInput) ? Math.min(Math.max(limitInput, 1), 100) : 20
  let actorId: string | null = null

  try {
    const session = await requireAdminSession()
    actorId = session.actorId
  } catch (error) {
    const message = error instanceof AdminAuthError ? error.message : 'Authentication failed.'
    redirect(buildRedirectUrl({ returnTo, status, window, scope: 'reconcile_recent', outcome: 'failed', message }))
  }

  try {
    const batch = await runRecentSiteAPublishReconciliation({
      limit,
      actorId,
    })

    revalidatePublishAdminViews()

    redirect(buildRedirectUrl({
      returnTo,
      status,
      window,
      scope: 'reconcile_recent',
      outcome: batch.mismatch > 0 || batch.missing > 0 ? 'mismatch' : batch.warning > 0 ? 'warning' : 'ok',
      message: `Checked ${batch.total_checked}. ok=${batch.ok}, warning=${batch.warning}, mismatch=${batch.mismatch}, missing=${batch.missing}`,
    }))
  } catch (error) {
    const message = error instanceof Error ? toShort(error.message) ?? undefined : 'Unexpected batch reconciliation error.'
    redirect(buildRedirectUrl({
      returnTo,
      status,
      window,
      scope: 'reconcile_recent',
      outcome: 'failed',
      message,
    }))
  }
}

export async function runManualRetryFailedPublishJobAction(formData: FormData): Promise<void> {
  const status = (formData.get('status')?.toString() ?? 'all').trim() || 'all'
  const window = (formData.get('window')?.toString() ?? '24h').trim() || '24h'
  const returnTo = normalizeReturnTo(formData.get('return_to')?.toString())
  const jobId = (formData.get('job_id')?.toString() ?? '').trim()
  let actorId: string | null = null

  try {
    const session = await requireAdminSession()
    actorId = session.actorId
  } catch (error) {
    const message = error instanceof AdminAuthError ? error.message : 'Authentication failed.'
    redirect(buildRedirectUrl({ returnTo, status, window, scope: 'manual_retry', outcome: 'failed', message }))
  }

  if (!jobId) {
    redirect(buildRedirectUrl({
      returnTo,
      status,
      window,
      scope: 'manual_retry',
      outcome: 'failed',
      message: 'Job ID is required for manual retry.',
    }))
  }

  try {
    const prepare = await prepareManualRetryByJobId(jobId)

    if (!prepare.accepted || !prepare.targetJobId) {
      await logManualRemediationEvent({
        actorId,
        action: 'manual_retry',
        targetJobId: jobId,
        accepted: false,
        reason: prepare.reason,
        requestedJobId: jobId,
        resultingJobStatus: prepare.targetJobStatus,
      })

      redirect(buildRedirectUrl({
        returnTo,
        status,
        window,
        scope: 'manual_retry',
        outcome: 'rejected',
        message: mapManualReason(prepare.reason),
        jobId,
        finalStatus: prepare.targetJobStatus,
      }))
    }

    const result = await runSiteAPublishJobById({
      jobId: prepare.targetJobId,
      workerId: MANUAL_PUBLISH_WORKER_ID,
      actorId,
    })

    const snapshot = await loadJobSnapshot(prepare.targetJobId)
    const finalStatus = snapshot?.job_status ?? null
    const publishedUrl = snapshot?.published_url ?? (result.outcome === 'published' ? result.publishedUrl : null)
    const nextRetryAt = snapshot?.next_retry_at ?? (result.outcome === 'retry_scheduled' ? result.nextRetryAt : null)

    await logManualRemediationEvent({
      actorId,
      action: 'manual_retry',
      targetJobId: jobId,
      accepted: true,
      reason: prepare.reason,
      requestedJobId: jobId,
      dispatchedJobId: prepare.targetJobId,
      resultingJobStatus: finalStatus,
      resultingOutcome: result.outcome,
      publishedUrl,
      nextRetryAt,
      failureDetails: result.outcome === 'failed' ? result.reason : null,
    })

    revalidatePublishAdminViews()

    redirect(buildRedirectUrl({
      returnTo,
      status,
      window,
      scope: 'manual_retry',
      outcome: result.outcome,
      message:
        result.outcome === 'not_claimed'
          ? toShort(result.reason) ?? mapManualReason(prepare.reason)
          : result.outcome === 'failed'
            ? toShort(result.reason) ?? 'Retry execution failed.'
            : mapManualReason(prepare.reason),
      jobId: prepare.targetJobId,
      finalStatus,
      publishedUrl,
      nextRetryAt,
    }))
  } catch (error) {
    const message = error instanceof Error ? toShort(error.message) ?? undefined : 'Unexpected manual retry error.'

    try {
      await logManualRemediationEvent({
        actorId,
        action: 'manual_retry',
        targetJobId: jobId,
        accepted: false,
        reason: 'manual_retry_error',
        requestedJobId: jobId,
        failureDetails: message ?? null,
      })
    } catch {
      // Preserve original feedback even if audit insert fails.
    }

    redirect(buildRedirectUrl({
      returnTo,
      status,
      window,
      scope: 'manual_retry',
      outcome: 'failed',
      message,
      jobId,
    }))
  }
}

export async function runManualRepublishMismatchedJobAction(formData: FormData): Promise<void> {
  const status = (formData.get('status')?.toString() ?? 'all').trim() || 'all'
  const window = (formData.get('window')?.toString() ?? '24h').trim() || '24h'
  const returnTo = normalizeReturnTo(formData.get('return_to')?.toString())
  const sourceJobId = (formData.get('job_id')?.toString() ?? '').trim()
  let actorId: string | null = null

  try {
    const session = await requireAdminSession()
    actorId = session.actorId
  } catch (error) {
    const message = error instanceof AdminAuthError ? error.message : 'Authentication failed.'
    redirect(buildRedirectUrl({ returnTo, status, window, scope: 'manual_republish', outcome: 'failed', message }))
  }

  if (!sourceJobId) {
    redirect(buildRedirectUrl({
      returnTo,
      status,
      window,
      scope: 'manual_republish',
      outcome: 'failed',
      message: 'Publish job ID is required for manual republish.',
    }))
  }

  try {
    const prepare = await prepareManualRepublishByJobId(sourceJobId)

    if (!prepare.accepted || !prepare.targetJobId) {
      await logManualRemediationEvent({
        actorId,
        action: 'manual_republish',
        targetJobId: sourceJobId,
        accepted: false,
        reason: prepare.reason,
        requestedJobId: sourceJobId,
        resultingJobStatus: prepare.sourceJobStatus ?? prepare.targetJobStatus,
      })

      redirect(buildRedirectUrl({
        returnTo,
        status,
        window,
        scope: 'manual_republish',
        outcome: 'rejected',
        message: mapManualReason(prepare.reason),
        jobId: sourceJobId,
        finalStatus: prepare.sourceJobStatus ?? prepare.targetJobStatus,
      }))
    }

    const result = await runSiteAPublishJobById({
      jobId: prepare.targetJobId,
      workerId: MANUAL_PUBLISH_WORKER_ID,
      actorId,
    })

    const snapshot = await loadJobSnapshot(prepare.targetJobId)
    const finalStatus = snapshot?.job_status ?? null
    const publishedUrl = snapshot?.published_url ?? (result.outcome === 'published' ? result.publishedUrl : null)
    const nextRetryAt = snapshot?.next_retry_at ?? (result.outcome === 'retry_scheduled' ? result.nextRetryAt : null)

    await logManualRemediationEvent({
      actorId,
      action: 'manual_republish',
      targetJobId: sourceJobId,
      accepted: true,
      reason: prepare.reason,
      requestedJobId: sourceJobId,
      dispatchedJobId: prepare.targetJobId,
      resultingJobStatus: finalStatus,
      resultingOutcome: result.outcome,
      publishedUrl,
      nextRetryAt,
      failureDetails: result.outcome === 'failed' ? result.reason : null,
    })

    revalidatePublishAdminViews()

    redirect(buildRedirectUrl({
      returnTo,
      status,
      window,
      scope: 'manual_republish',
      outcome: result.outcome,
      message:
        result.outcome === 'not_claimed'
          ? toShort(result.reason) ?? mapManualReason(prepare.reason)
          : result.outcome === 'failed'
            ? toShort(result.reason) ?? 'Republish execution failed.'
            : mapManualReason(prepare.reason),
      jobId: prepare.targetJobId,
      finalStatus,
      publishedUrl,
      nextRetryAt,
    }))
  } catch (error) {
    const message = error instanceof Error ? toShort(error.message) ?? undefined : 'Unexpected manual republish error.'

    try {
      await logManualRemediationEvent({
        actorId,
        action: 'manual_republish',
        targetJobId: sourceJobId,
        accepted: false,
        reason: 'manual_republish_error',
        requestedJobId: sourceJobId,
        failureDetails: message ?? null,
      })
    } catch {
      // Preserve original feedback even if audit insert fails.
    }

    redirect(buildRedirectUrl({
      returnTo,
      status,
      window,
      scope: 'manual_republish',
      outcome: 'failed',
      message,
      jobId: sourceJobId,
    }))
  }
}

export async function runScheduledPublishTickAction(formData: FormData): Promise<void> {
  const status = (formData.get('status')?.toString() ?? 'all').trim() || 'all'
  const window = (formData.get('window')?.toString() ?? '24h').trim() || '24h'
  const returnTo = normalizeReturnTo(formData.get('return_to')?.toString())

  try {
    await requireAdminSession()
  } catch (error) {
    const message = error instanceof AdminAuthError ? error.message : 'Authentication failed.'
    redirect(buildRedirectUrl({ returnTo, status, window, scope: 'scheduled_tick', outcome: 'failed', message }))
  }

  const config = resolveSiteAPublishAutomationConfig()
  const currentEnvironment = process.env.VERCEL_ENV ?? process.env.NODE_ENV ?? 'unknown'

  if (!config.enabled) {
    redirect(buildRedirectUrl({
      returnTo,
      status,
      window,
      scope: 'scheduled_tick',
      outcome: 'rejected',
      message: 'PUBLISH_AUTOMATION_ENABLED=false. Enable automation to validate scheduled execution.',
    }))
  }

  if (
    config.allowEnvironments.length > 0
    && !config.allowEnvironments.includes('*')
    && !config.allowEnvironments.includes(currentEnvironment)
  ) {
    redirect(buildRedirectUrl({
      returnTo,
      status,
      window,
      scope: 'scheduled_tick',
      outcome: 'rejected',
      message: `Environment ${currentEnvironment} is not in PUBLISH_AUTOMATION_ENV_ALLOWLIST.`,
    }))
  }

  try {
    const tick = await runSiteAPublishAutomationTick({ config })
    revalidatePublishAdminViews()

    const outcome = tick.failedCount > 0 ? 'failed' : tick.processedCount > 0 ? 'ok' : 'not_claimed'
    const message = `processed=${tick.processedCount}, published=${tick.publishedCount}, retry_scheduled=${tick.retryScheduledCount}, failed=${tick.failedCount}, stop_reason=${tick.stopReason}`
    const firstJobId = tick.results.find((row) => row.jobId)?.jobId ?? null
    const firstPublishedUrl = tick.results.find((row) => row.publishedUrl)?.publishedUrl ?? null

    redirect(buildRedirectUrl({
      returnTo,
      status,
      window,
      scope: 'scheduled_tick',
      outcome,
      message: tick.error ? `${message}. error=${tick.error}` : message,
      jobId: firstJobId,
      publishedUrl: firstPublishedUrl,
    }))
  } catch (error) {
    const message = error instanceof Error ? toShort(error.message) ?? undefined : 'Unexpected scheduled tick error.'
    redirect(buildRedirectUrl({
      returnTo,
      status,
      window,
      scope: 'scheduled_tick',
      outcome: 'failed',
      message,
    }))
  }
}
