'use server'

import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import { createClient } from '@supabase/supabase-js'
import { AdminAuthError, requireAdminSession } from '@/lib/admin/require-admin-session'
import { runNextSiteAPublishJob, runSiteAPublishJobById } from '@/lib/publishing'

type FeedbackScope = 'run_by_id' | 'run_next'

const MANUAL_PUBLISH_WORKER_ID = 'site-a-admin-manual-worker'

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

function buildRedirectUrl(params: {
  status: string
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

  qp.set('feedback_scope', params.scope)
  if (params.outcome) qp.set('feedback_outcome', params.outcome)
  if (params.message) qp.set('feedback_message', params.message)
  if (params.jobId) qp.set('feedback_job_id', params.jobId)
  if (params.finalStatus) qp.set('feedback_final_status', params.finalStatus)
  if (params.publishedUrl) qp.set('feedback_published_url', params.publishedUrl)
  if (params.nextRetryAt) qp.set('feedback_next_retry_at', params.nextRetryAt)

  const query = qp.toString()
  return query ? `/admin/publish-jobs?${query}` : '/admin/publish-jobs'
}

export async function runPublishJobByIdAction(formData: FormData): Promise<void> {
  const status = (formData.get('status')?.toString() ?? 'all').trim() || 'all'
  const jobId = (formData.get('job_id')?.toString() ?? '').trim()

  try {
    await requireAdminSession()
  } catch (error) {
    const message = error instanceof AdminAuthError ? error.message : 'Authentication failed.'
    redirect(buildRedirectUrl({ status, scope: 'run_by_id', outcome: 'failed', message }))
  }

  if (!jobId) {
    redirect(buildRedirectUrl({
      status,
      scope: 'run_by_id',
      outcome: 'failed',
      message: 'Job ID is required.',
    }))
  }

  try {
    const result = await runSiteAPublishJobById({
      jobId,
      workerId: MANUAL_PUBLISH_WORKER_ID,
    })
    const snapshot = result.jobId ? await loadJobSnapshot(result.jobId) : null

    revalidatePath('/admin/publish-jobs')

    if (result.outcome === 'published') {
      redirect(buildRedirectUrl({
        status,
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
        status,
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
        status,
        scope: 'run_by_id',
        outcome: 'failed',
        message: toShort(result.reason) ?? 'Job failed.',
        jobId: result.jobId,
        finalStatus: snapshot?.job_status ?? 'failed',
      }))
    }

    redirect(buildRedirectUrl({
      status,
      scope: 'run_by_id',
      outcome: 'not_claimed',
      message: toShort(result.reason) ?? 'Job was not claimable.',
      jobId: result.jobId,
      finalStatus: snapshot?.job_status ?? null,
    }))
  } catch (error) {
    const message = error instanceof Error ? toShort(error.message) ?? undefined : 'Unexpected run error.'
    redirect(buildRedirectUrl({
      status,
      scope: 'run_by_id',
      outcome: 'failed',
      message,
      jobId,
    }))
  }
}

export async function runNextPublishJobAction(formData: FormData): Promise<void> {
  const status = (formData.get('status')?.toString() ?? 'all').trim() || 'all'

  try {
    await requireAdminSession()
  } catch (error) {
    const message = error instanceof AdminAuthError ? error.message : 'Authentication failed.'
    redirect(buildRedirectUrl({ status, scope: 'run_next', outcome: 'failed', message }))
  }

  try {
    const result = await runNextSiteAPublishJob({
      workerId: MANUAL_PUBLISH_WORKER_ID,
    })
    const snapshot = result.jobId ? await loadJobSnapshot(result.jobId) : null

    revalidatePath('/admin/publish-jobs')

    if (result.outcome === 'published') {
      redirect(buildRedirectUrl({
        status,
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
        status,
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
        status,
        scope: 'run_next',
        outcome: 'failed',
        message: toShort(result.reason) ?? 'Job failed.',
        jobId: result.jobId,
        finalStatus: snapshot?.job_status ?? 'failed',
      }))
    }

    redirect(buildRedirectUrl({
      status,
      scope: 'run_next',
      outcome: 'not_claimed',
      message: toShort(result.reason) ?? 'No eligible jobs to claim.',
      jobId: result.jobId,
      finalStatus: snapshot?.job_status ?? null,
    }))
  } catch (error) {
    const message = error instanceof Error ? toShort(error.message) ?? undefined : 'Unexpected run error.'
    redirect(buildRedirectUrl({
      status,
      scope: 'run_next',
      outcome: 'failed',
      message,
    }))
  }
}
