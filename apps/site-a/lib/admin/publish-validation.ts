import 'server-only'

import type { PublishJobAdminRow } from '@/lib/admin/publish-jobs'

export interface Phase8ValidationChecklistItem {
  id: string
  title: string
  evidence: string
  howToRun: string
}

export interface PublishValidationRelatedLinks {
  request: string | null
  proofread: string | null
  preview: string | null
  publishJobs: string
}

export interface PublishValidationCandidate {
  jobId: string
  status: string
  site: string
  createdAt: string
  publishedAt: string | null
  publishedUrl: string | null
  lastErrorCode: string | null
  attemptsLabel: string
  relatedLinks: PublishValidationRelatedLinks
}

export interface PublishValidationFixtureSet {
  selectedJobId: string
  selectedJob: PublishValidationCandidate | null
  recentCandidates: PublishValidationCandidate[]
  recentPublishedJobId: string | null
  recentFailedJobId: string | null
  recentRetryScheduledJobId: string | null
  recentQueuedJobId: string | null
}

export const PHASE8_REQUIRED_SIGNOFF_CHECKS: Phase8ValidationChecklistItem[] = [
  {
    id: 'approval_creates_job',
    title: 'Final approval creates a publish job',
    evidence: 'A new publish_jobs row exists with queued status and expected article_version/content target fields.',
    howToRun:
      'Approve a final-ready article in admin, then verify a fresh queued row appears in Publish Jobs with matching request/version links.',
  },
  {
    id: 'manual_execution',
    title: 'Queued job executes manually',
    evidence: 'Run-by-id or run-next changes the job terminal state (published, retry_scheduled, or failed) with audit feedback.',
    howToRun:
      'Pick a queued/retry job and execute via Run specific job or Run next eligible using the existing runner actions.',
  },
  {
    id: 'scheduled_execution',
    title: 'Scheduled execution processes eligible jobs',
    evidence: 'Scheduled tick returns processed_count > 0 or explicit queue-empty result, and records worker source as scheduler.',
    howToRun:
      'Use Run scheduled automation tick helper and confirm results plus observability source labels for scheduler worker.',
  },
  {
    id: 'publish_success_state',
    title: 'Successful publish stores URL and timestamps',
    evidence: 'publish_jobs.published_url and published_at are populated and openable for the published row.',
    howToRun:
      'Run a job to published and verify open URL, published timestamp, and published status in Publish Jobs.',
  },
  {
    id: 'publish_failure_state',
    title: 'Failed publish stores error and retry state',
    evidence: 'Failed/retry rows include last_error_code/message, attempt counters, and next_retry_at when retry is scheduled.',
    howToRun:
      'Inspect a failed/retry job in Publish Jobs and confirm error fields plus retry metadata are persisted.',
  },
  {
    id: 'retry_success_path',
    title: 'Retryable failure can be recovered',
    evidence: 'Manual retry accepts an eligible failed job, reruns it via runner, and reaches published or retry outcome with audit trail.',
    howToRun:
      'Use Manual retry on a failed job and verify resulting status transition and audit feedback details.',
  },
  {
    id: 'reconciliation_matches_state',
    title: 'Reconciliation verifies output and publish state',
    evidence: 'Reconciliation by id/recent logs outcome and reason codes, and ok rows align canonical URL/version/layout expectations.',
    howToRun:
      'Run reconciliation for a tested published job and inspect the reconciliation rows and reason codes.',
  },
  {
    id: 'manual_remediation_auditable',
    title: 'Manual retry/republish works and is auditable',
    evidence: 'Manual actions accept/reject correctly and log outcomes/reasons through existing remediation audit logging.',
    howToRun:
      'Execute Manual retry and Manual republish actions and verify feedback plus remediation/reconciliation traces.',
  },
  {
    id: 'observability_reflects_outcomes',
    title: 'Observability reflects expected outcomes',
    evidence: 'Health summary and recent status lists show recent published/failed/retry counts after validation actions.',
    howToRun:
      'Refresh Publish Jobs health window after each scenario and confirm counts/lists align with action results.',
  },
]

export const PHASE8_OPTIONAL_STRESS_CHECKS: Phase8ValidationChecklistItem[] = [
  {
    id: 'batch_scheduler_limit',
    title: 'Scheduler batch cap behavior',
    evidence: 'Scheduled tick stops at max-jobs or time-budget boundaries without orphaned processing state.',
    howToRun:
      'Queue multiple jobs, run scheduled tick repeatedly, and confirm stop_reason transitions (max_jobs_reached/time_budget_exhausted/queue_empty).',
  },
  {
    id: 'reconcile_recent_batch',
    title: 'Recent reconciliation batch signal quality',
    evidence: 'Recent reconciliation summarizes totals and highlights mismatch/missing rows for manual republish follow-up.',
    howToRun:
      'Run recent reconciliation with higher batch size and confirm attention rows remain actionable.',
  },
  {
    id: 'manual_action_rejection_guardrails',
    title: 'Manual action guardrails reject invalid states',
    evidence: 'Retry rejects non-failed jobs and republish rejects non-mismatch/non-missing reconciliation state.',
    howToRun:
      'Intentionally submit ineligible job IDs and confirm rejected outcomes with clear reasons.',
  },
]

export const PHASE8_TEMPORARY_LIMITATIONS: string[] = [
  'Validation tools are internal admin surfaces for site-a only; no public/operator dashboard is included in Phase 8.',
  'Scheduled tick helper runs in-process from admin and is intended for validation, while production scheduling still uses the protected automation endpoint/cron wiring.',
  'Reconciliation currently targets site-a sink assumptions (site_a_published_pages and site-a URL/domain shape).',
]

export const PHASE8_COMPLETION_CRITERIA: string[] = [
  'All required signoff checks pass at least once in a controlled run and evidence is captured in admin records/logs.',
  'At least one full happy path exists from final approval to published URL with matching reconciliation outcome ok.',
  'At least one failure path and one retry path are exercised with persisted error and retry metadata.',
  'Manual remediation actions (retry and republish) are confirmed functional and auditable.',
  'Observability and reconciliation views reflect the executed validation scenarios without manual data patching.',
]

function toCandidate(row: PublishJobAdminRow): PublishValidationCandidate {
  return {
    jobId: row.id,
    status: row.job_status,
    site: row.site_domain ?? row.site_slug ?? '-',
    createdAt: row.created_at,
    publishedAt: row.published_at,
    publishedUrl: row.published_url,
    lastErrorCode: row.last_error_code,
    attemptsLabel: `${row.attempt_count}/${row.max_attempts}`,
    relatedLinks: {
      request: row.content_request_id ? `/admin/content-requests/${row.content_request_id}` : null,
      proofread: row.article_version_id ? `/admin/article-versions/${row.article_version_id}/proofread` : null,
      preview: row.article_version_id ? `/admin/article-versions/${row.article_version_id}/preview` : null,
      publishJobs: `/admin/publish-jobs?status=all&window=24h#job-${row.id}`,
    },
  }
}

function pickRecentByStatus(candidates: PublishValidationCandidate[], status: string): string | null {
  const found = candidates.find((row) => row.status === status)
  return found?.jobId ?? null
}

export function buildPublishValidationFixtures(params: {
  rows: PublishJobAdminRow[]
  selectedJobId?: string | null
  maxCandidates?: number
}): PublishValidationFixtureSet {
  const maxCandidates = Math.min(Math.max(params.maxCandidates ?? 25, 5), 100)
  const recentCandidates = params.rows.slice(0, maxCandidates).map(toCandidate)

  const selectedJobId =
    params.selectedJobId && recentCandidates.some((row) => row.jobId === params.selectedJobId)
      ? params.selectedJobId
      : recentCandidates[0]?.jobId ?? ''

  return {
    selectedJobId,
    selectedJob: recentCandidates.find((row) => row.jobId === selectedJobId) ?? null,
    recentCandidates,
    recentPublishedJobId: pickRecentByStatus(recentCandidates, 'published'),
    recentFailedJobId: pickRecentByStatus(recentCandidates, 'failed'),
    recentRetryScheduledJobId: pickRecentByStatus(recentCandidates, 'retry_scheduled'),
    recentQueuedJobId: pickRecentByStatus(recentCandidates, 'queued'),
  }
}
