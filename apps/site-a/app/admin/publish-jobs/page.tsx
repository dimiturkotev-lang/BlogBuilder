import Link from 'next/link'
import { redirect } from 'next/navigation'
import { AdminAuthError, requireAdminSession } from '@/lib/admin/require-admin-session'
import {
  PUBLISH_METRIC_WINDOWS,
  type PublishMetricWindow,
  type PublishJobAdminRow,
  fetchPublishJobsForAdmin,
  fetchPublishObservabilityForAdmin,
} from '@/lib/admin/publish-jobs'
import {
  type PublishReconciliationLogRow,
  fetchRecentPublishReconciliationLogs,
} from '@/lib/admin/publish-reconciliation'
import {
  runManualRepublishMismatchedJobAction,
  runManualRetryFailedPublishJobAction,
  runNextPublishJobAction,
  runPublishJobByIdAction,
  runReconcilePublishJobByIdAction,
  runReconcileRecentPublishedJobsAction,
} from '../actions/run-publish-jobs'
import { AdminPageHeader } from '../_components/AdminPageHeader'
import { AdminCard } from '../_components/AdminCard'
import { StatusBadge } from '../_components/StatusBadge'
import { PageActionBar, PageActionLink } from '../_components/PageActionBar'
import { AdminContextSubnav } from '../_components/AdminContextSubnav'

export const dynamic = 'force-dynamic'

type SearchParamValue = string | string[] | undefined

interface PageProps {
  searchParams?: Promise<Record<string, SearchParamValue>>
}

const STATUS_OPTIONS = [
  { value: 'all', label: 'All statuses' },
  { value: 'queued', label: 'queued' },
  { value: 'processing', label: 'processing' },
  { value: 'retry_scheduled', label: 'retry_scheduled' },
  { value: 'published', label: 'published' },
  { value: 'failed', label: 'failed' },
  { value: 'canceled', label: 'canceled' },
]

function firstParam(value: SearchParamValue): string {
  if (Array.isArray(value)) return value[0] ?? ''
  return value ?? ''
}

function formatDateTime(value: string | null): string {
  if (!value) return '-'
  const parsed = new Date(value)
  if (Number.isNaN(parsed.getTime())) return value
  return parsed.toLocaleString()
}

function formatNumber(value: number | null): string {
  if (value == null) return '-'
  return new Intl.NumberFormat().format(value)
}

function formatDecimal(value: number | null): string {
  if (value == null) return '-'
  return value.toFixed(2)
}

function formatPercent(value: number | null): string {
  if (value == null) return '-'
  return `${value.toFixed(2)}%`
}

function normalizeStatus(value: string): string {
  return STATUS_OPTIONS.some((item) => item.value === value) ? value : 'all'
}

function normalizeWindow(value: string): PublishMetricWindow {
  return PUBLISH_METRIC_WINDOWS.some((item) => item.value === value)
    ? (value as PublishMetricWindow)
    : PUBLISH_METRIC_WINDOWS[0].value
}

function renderRecentRows(rows: PublishJobAdminRow[]): React.ReactNode {
  if (rows.length === 0) {
    return (
      <tr>
        <td colSpan={8}>No rows in this window.</td>
      </tr>
    )
  }

  return rows.map((row) => (
    <tr key={row.id}>
      <td><code>{row.id}</code></td>
      <td>{row.site_domain ?? row.site_slug ?? '-'}</td>
      <td><StatusBadge status={row.job_status} /></td>
      <td>{row.attempt_count} / {row.max_attempts}</td>
      <td>{row.execution_source_label}</td>
      <td>{row.execution_worker_id ?? '-'}</td>
      <td>{formatDateTime(row.published_at ?? row.last_attempted_at ?? row.created_at)}</td>
      <td>{row.last_error_code ?? '-'}</td>
    </tr>
  ))
}

function renderReconciliationRows(rows: PublishReconciliationLogRow[], emptyMessage = 'No reconciliation runs recorded yet.'): React.ReactNode {
  if (rows.length === 0) {
    return (
      <tr>
        <td colSpan={7}>{emptyMessage}</td>
      </tr>
    )
  }

  return rows.map((row) => (
    <tr key={row.log_id}>
      <td><code>{row.publish_job_id}</code></td>
      <td><StatusBadge status={row.outcome} label={row.outcome} /></td>
      <td>{row.reason_codes.length > 0 ? row.reason_codes.join(', ') : '-'}</td>
      <td>{formatDateTime(row.created_at)}</td>
      <td>
        {row.canonical_url ? (
          <a href={row.canonical_url} target="_blank" rel="noreferrer">open</a>
        ) : '-'}
      </td>
      <td>{row.expected_published_url ?? '-'}</td>
      <td>{row.site_output_id ?? '-'}</td>
    </tr>
  ))
}

export default async function PublishJobsAdminPage({ searchParams }: PageProps) {
  try {
    await requireAdminSession()
  } catch (error) {
    if (error instanceof AdminAuthError) redirect('/admin/sign-in')
    throw error
  }

  const params = (await searchParams) ?? {}
  const selectedStatus = normalizeStatus(firstParam(params.status) || 'all')
  const selectedWindow = normalizeWindow(firstParam(params.window) || PUBLISH_METRIC_WINDOWS[0].value)

  const feedbackScope = firstParam(params.feedback_scope)
  const feedbackOutcome = firstParam(params.feedback_outcome)
  const feedbackMessage = firstParam(params.feedback_message)
  const feedbackJobId = firstParam(params.feedback_job_id)
  const feedbackFinalStatus = firstParam(params.feedback_final_status)
  const feedbackPublishedUrl = firstParam(params.feedback_published_url)
  const feedbackNextRetryAt = firstParam(params.feedback_next_retry_at)

  const [jobsResult, observabilityResult, reconciliationResult] = await Promise.all([
    fetchPublishJobsForAdmin({ status: selectedStatus, limit: 80 }),
    fetchPublishObservabilityForAdmin({ window: selectedWindow, recentLimit: 12 }),
    fetchRecentPublishReconciliationLogs({ limit: 40 }),
  ])

  if (!jobsResult.ok) {
    return (
      <section className="publish-admin publish-admin--error">
        <h1>Publish Jobs (Internal Debug)</h1>
        <p>{jobsResult.error}</p>
      </section>
    )
  }

  if (!observabilityResult.ok) {
    return (
      <section className="publish-admin publish-admin--error">
        <h1>Publish Jobs (Internal Debug)</h1>
        <p>{observabilityResult.error}</p>
      </section>
    )
  }

  if (!reconciliationResult.ok) {
    return (
      <section className="publish-admin publish-admin--error">
        <h1>Publish Jobs (Internal Debug)</h1>
        <p>{reconciliationResult.error}</p>
      </section>
    )
  }

  const reconciliationAttentionRows = reconciliationResult.rows.filter(
    (row) => row.outcome === 'mismatch' || row.outcome === 'missing',
  )
  const recentFailedCount = observabilityResult.summary.recent_failed_count
  const recentRetryScheduledCount = observabilityResult.summary.recent_retry_scheduled_count
  const queuedOrRetryCount = jobsResult.rows.filter(
    (row) => row.job_status === 'queued' || row.job_status === 'retry_scheduled',
  ).length

  return (
    <section className="publish-admin">
      <AdminPageHeader
        title="Publish Jobs Operations"
        description="Segmented Phase 8 operations surface: run/remediate jobs, check health, reconcile output state, and inspect recent jobs."
        breadcrumbs={[
          { label: 'Admin', href: '/admin' },
          { label: 'Publish Jobs' },
        ]}
        primaryAction={{ label: 'Open Phase 8 Validation', href: '/admin/publish-jobs/validation' }}
        statusChips={[
          { label: `Status filter: ${selectedStatus}`, tone: 'info' },
          { label: `Window: ${selectedWindow}`, tone: 'neutral' },
        ]}
      />

      <AdminContextSubnav
        ariaLabel="Publishing navigation"
        items={[
          { label: 'Publish Operations', href: '/admin/publish-jobs', match: 'exact' },
          { label: 'Validation', href: '/admin/publish-jobs/validation', match: 'prefix' },
        ]}
      />

      <nav className="publish-admin__segment-nav" aria-label="Publish jobs page sections">
        <a className="publish-admin__segment-link" href="#operations">
          <span>Operations</span>
          <span className="publish-admin__segment-count">{queuedOrRetryCount} queued/retry</span>
        </a>
        <a className="publish-admin__segment-link" href="#health">
          <span>Health</span>
          <span className="publish-admin__segment-count">{recentFailedCount} failed</span>
        </a>
        <a className="publish-admin__segment-link" href="#reconciliation">
          <span>Reconciliation</span>
          <span className="publish-admin__segment-count">{reconciliationAttentionRows.length} attention</span>
        </a>
        <a className="publish-admin__segment-link" href="#recent-jobs">
          <span>Recent Jobs</span>
          <span className="publish-admin__segment-count">{jobsResult.total} rows</span>
        </a>
      </nav>

      {feedbackOutcome ? (
        <div className={`publish-admin__feedback publish-admin__feedback--${feedbackOutcome}`}>
          <p>
            <strong>Result:</strong>{' '}
            {
              feedbackScope === 'run_next'
                ? 'run next eligible job'
                : feedbackScope === 'manual_retry'
                  ? 'manual retry failed job'
                  : feedbackScope === 'manual_republish'
                    ? 'manual republish mismatched job'
                : feedbackScope === 'reconcile_by_id'
                  ? 'reconcile by job id'
                  : feedbackScope === 'reconcile_recent'
                    ? 'reconcile recent published jobs'
                    : 'run by job id'
            }
          </p>
          <p>
            <strong>Outcome:</strong> {feedbackOutcome}
          </p>
          {feedbackMessage ? (
            <p>
              <strong>Message:</strong> {feedbackMessage}
            </p>
          ) : null}
          {feedbackJobId ? (
            <p>
              <strong>Job:</strong> <code>{feedbackJobId}</code>
            </p>
          ) : null}
          {feedbackFinalStatus ? (
            <p>
              <strong>Final status:</strong> {feedbackFinalStatus}
            </p>
          ) : null}
          {feedbackPublishedUrl ? (
            <p>
              <strong>Published URL:</strong>{' '}
              <a href={feedbackPublishedUrl} target="_blank" rel="noreferrer">{feedbackPublishedUrl}</a>
            </p>
          ) : null}
          {feedbackNextRetryAt ? (
            <p>
              <strong>Next retry at:</strong> {formatDateTime(feedbackNextRetryAt)}
            </p>
          ) : null}
        </div>
      ) : null}

      <section id="operations" className="publish-admin__segment publish-admin__segment--operations">
        <AdminCard
          className="publish-admin__segment-card publish-admin__segment-card--operations"
          tone="warning"
          title="Operations"
          description="Manual controls and debug actions. Use these when scheduled publishing or automated retries need intervention."
        >
          <div className="publish-admin__controls">
            <form method="get" action="/admin/publish-jobs" className="publish-admin__control-card">
              <h3>Filters</h3>
              <label htmlFor="publish-status">Status</label>
              <select id="publish-status" name="status" defaultValue={selectedStatus}>
                {STATUS_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>{option.label}</option>
                ))}
              </select>
              <label htmlFor="publish-window">Health window</label>
              <select id="publish-window" name="window" defaultValue={selectedWindow}>
                {PUBLISH_METRIC_WINDOWS.map((option) => (
                  <option key={option.value} value={option.value}>{option.label}</option>
                ))}
              </select>
              <button type="submit">Apply filters</button>
            </form>

            <form action={runPublishJobByIdAction} className="publish-admin__control-card">
              <h3>Run Specific Job</h3>
              <p>Debug execution for claimable queued/retry jobs. Use remediation actions below for failed/mismatched cases.</p>
              <label htmlFor="job-id">Publish job ID</label>
              <input id="job-id" name="job_id" type="text" placeholder="UUID" required />
              <input type="hidden" name="status" value={selectedStatus} />
              <input type="hidden" name="window" value={selectedWindow} />
              <button type="submit">Run job by id</button>
            </form>

            <form action={runManualRetryFailedPublishJobAction} className="publish-admin__control-card">
              <h3>Manual Retry (Failed)</h3>
              <p>Eligibility: only <code>failed</code> jobs. Prepares retry then executes through the existing publish runner.</p>
              <label htmlFor="manual-retry-job-id">Failed publish job ID</label>
              <input id="manual-retry-job-id" name="job_id" type="text" placeholder="UUID" required />
              <input type="hidden" name="status" value={selectedStatus} />
              <input type="hidden" name="window" value={selectedWindow} />
              <button type="submit">Retry failed job</button>
            </form>

            <form action={runManualRepublishMismatchedJobAction} className="publish-admin__control-card">
              <h3>Manual Republish (Mismatch)</h3>
              <p>Eligibility: published jobs with latest reconciliation outcome <code>mismatch</code>/<code>missing</code>.</p>
              <label htmlFor="manual-republish-job-id">Published job ID</label>
              <input id="manual-republish-job-id" name="job_id" type="text" placeholder="UUID" required />
              <input type="hidden" name="status" value={selectedStatus} />
              <input type="hidden" name="window" value={selectedWindow} />
              <button type="submit">Republish mismatched job</button>
            </form>

            <form action={runNextPublishJobAction} className="publish-admin__control-card">
              <h3>Run Next Eligible</h3>
              <p>Claims and executes the next site-a eligible queued/retry job.</p>
              <input type="hidden" name="status" value={selectedStatus} />
              <input type="hidden" name="window" value={selectedWindow} />
              <button type="submit">Run next eligible job</button>
            </form>

            <form action={runReconcilePublishJobByIdAction} className="publish-admin__control-card">
              <h3>Reconcile One Published Job</h3>
              <label htmlFor="reconcile-job-id">Publish job ID</label>
              <input id="reconcile-job-id" name="job_id" type="text" placeholder="UUID" required />
              <input type="hidden" name="status" value={selectedStatus} />
              <input type="hidden" name="window" value={selectedWindow} />
              <button type="submit">Run reconciliation by id</button>
            </form>

            <form action={runReconcileRecentPublishedJobsAction} className="publish-admin__control-card">
              <h3>Reconcile Recent Published Jobs</h3>
              <label htmlFor="reconcile-limit">Batch size</label>
              <input id="reconcile-limit" name="limit" type="number" min={1} max={100} defaultValue={20} />
              <input type="hidden" name="status" value={selectedStatus} />
              <input type="hidden" name="window" value={selectedWindow} />
              <button type="submit">Run recent reconciliation</button>
            </form>
          </div>

          <PageActionBar
            hint="Operations intentionally sit first to support triage and remediation before deeper diagnostics."
            secondary={[
              <PageActionLink
                key="open-validation"
                href="/admin/publish-jobs/validation"
                label="Open Phase 8 Validation"
                tone="secondary"
              />,
            ]}
          />
        </AdminCard>
      </section>

      <section id="health" className="publish-admin__segment">
        <AdminCard
          className="publish-admin__segment-card"
          title={`Health (${observabilityResult.windowLabel})`}
          description="Pipeline health summary and observability slices from publish job/source-of-truth data."
        >
          <div className="publish-admin__status-row">
            <StatusBadge
              status={recentFailedCount > 0 ? 'failed' : 'ready'}
              label={`Recent failed: ${formatNumber(recentFailedCount)}`}
            />
            <StatusBadge
              status={recentRetryScheduledCount > 0 ? 'queued' : 'ready'}
              label={`Recent retry scheduled: ${formatNumber(recentRetryScheduledCount)}`}
            />
            <StatusBadge
              status={observabilityResult.summary.recent_published_count > 0 ? 'published' : 'neutral'}
              label={`Recent published: ${formatNumber(observabilityResult.summary.recent_published_count)}`}
            />
          </div>

          <div className="publish-admin__metric-grid">
            <article className="publish-admin__metric"><h3>Total jobs created</h3><p>{formatNumber(observabilityResult.summary.total_jobs_created)}</p></article>
            <article className="publish-admin__metric"><h3>Total published</h3><p>{formatNumber(observabilityResult.summary.total_published)}</p></article>
            <article className="publish-admin__metric"><h3>Total failed</h3><p>{formatNumber(observabilityResult.summary.total_failed)}</p></article>
            <article className="publish-admin__metric"><h3>Total retry scheduled</h3><p>{formatNumber(observabilityResult.summary.total_retry_scheduled)}</p></article>
            <article className="publish-admin__metric"><h3>Total canceled</h3><p>{formatNumber(observabilityResult.summary.total_canceled)}</p></article>
            <article className="publish-admin__metric"><h3>Avg attempts / published</h3><p>{formatDecimal(observabilityResult.summary.avg_attempts_per_published_job)}</p></article>
            <article className="publish-admin__metric"><h3>Recent publish success rate</h3><p>{formatPercent(observabilityResult.summary.recent_success_rate)}</p></article>
            <article className="publish-admin__metric"><h3>Recent failures</h3><p>{formatNumber(observabilityResult.summary.recent_failed_count)}</p></article>
            <article className="publish-admin__metric"><h3>Recent retry scheduled</h3><p>{formatNumber(observabilityResult.summary.recent_retry_scheduled_count)}</p></article>
            <article className="publish-admin__metric"><h3>Recent published</h3><p>{formatNumber(observabilityResult.summary.recent_published_count)}</p></article>
          </div>

          <p className="publish-admin__note">{observabilityResult.note}</p>
          <p className="publish-admin__note">
            Execution source labeling uses worker IDs from publish logs when available: manual runs are
            <code>site-a-admin-manual-worker</code>; automation uses <code>PUBLISH_AUTOMATION_WORKER_ID</code>
            (default <code>site-a-scheduled-publisher</code>).
          </p>

          <details className="publish-admin__details">
            <summary>Recent failed jobs</summary>
            <div className="publish-admin__table-wrap">
              <table className="publish-admin__table publish-admin__table--compact">
                <thead>
                  <tr>
                    <th>Job ID</th>
                    <th>Site</th>
                    <th>Status</th>
                    <th>Attempts</th>
                    <th>Source</th>
                    <th>Worker ID</th>
                    <th>Time</th>
                    <th>Error code</th>
                  </tr>
                </thead>
                <tbody>{renderRecentRows(observabilityResult.recentFailedJobs)}</tbody>
              </table>
            </div>
          </details>

          <details className="publish-admin__details">
            <summary>Recent retry-scheduled jobs</summary>
            <div className="publish-admin__table-wrap">
              <table className="publish-admin__table publish-admin__table--compact">
                <thead>
                  <tr>
                    <th>Job ID</th>
                    <th>Site</th>
                    <th>Status</th>
                    <th>Attempts</th>
                    <th>Source</th>
                    <th>Worker ID</th>
                    <th>Time</th>
                    <th>Error code</th>
                  </tr>
                </thead>
                <tbody>{renderRecentRows(observabilityResult.recentRetryScheduledJobs)}</tbody>
              </table>
            </div>
          </details>

          <details className="publish-admin__details">
            <summary>Recent successful publishes</summary>
            <div className="publish-admin__table-wrap">
              <table className="publish-admin__table publish-admin__table--compact">
                <thead>
                  <tr>
                    <th>Job ID</th>
                    <th>Site</th>
                    <th>Status</th>
                    <th>Attempts</th>
                    <th>Source</th>
                    <th>Worker ID</th>
                    <th>Time</th>
                    <th>Error code</th>
                  </tr>
                </thead>
                <tbody>{renderRecentRows(observabilityResult.recentPublishedJobs)}</tbody>
              </table>
            </div>
          </details>

          <details className="publish-admin__details">
            <summary>Per-site status counts (all time)</summary>
            <div className="publish-admin__table-wrap">
              <table className="publish-admin__table publish-admin__table--compact">
                <thead>
                  <tr>
                    <th>Site</th>
                    <th>Total</th>
                    <th>Published</th>
                    <th>Failed</th>
                    <th>Retry scheduled</th>
                    <th>Queued</th>
                    <th>Processing</th>
                    <th>Canceled</th>
                  </tr>
                </thead>
                <tbody>
                  {observabilityResult.summary.per_site_status_counts.length === 0 ? (
                    <tr>
                      <td colSpan={8}>No site rows found.</td>
                    </tr>
                  ) : observabilityResult.summary.per_site_status_counts.map((row) => (
                    <tr key={row.site_id}>
                      <td>{row.site_domain || row.site_slug}</td>
                      <td>{row.total_jobs}</td>
                      <td>{row.published}</td>
                      <td>{row.failed}</td>
                      <td>{row.retry_scheduled}</td>
                      <td>{row.queued}</td>
                      <td>{row.processing}</td>
                      <td>{row.canceled}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        </AdminCard>
      </section>

      <section id="reconciliation" className="publish-admin__segment">
        <AdminCard
          className="publish-admin__segment-card"
          title="Reconciliation"
          description="Compare expected publish state to observed site output and route mismatches into remediation."
        >
          <p className="publish-admin__note">
            Boundary: reconciliation checks only compare expected vs observed publish state. They do not publish content.
          </p>

          <section>
            <h3 className="publish-admin__subheading">Needs manual attention</h3>
            <p className="publish-admin__note">
              Showing only <code>mismatch</code> and <code>missing</code> outcomes ({reconciliationAttentionRows.length} rows).
              Use <strong>Republish</strong> to create/reuse a queued republish job and execute through the standard runner.
            </p>
            <div className="publish-admin__table-wrap">
              <table className="publish-admin__table publish-admin__table--compact">
                <thead>
                  <tr>
                    <th>Job ID</th>
                    <th>Outcome</th>
                    <th>Reason codes</th>
                    <th>Checked at</th>
                    <th>Observed URL</th>
                    <th>Expected URL</th>
                    <th>Site output id</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {reconciliationAttentionRows.length === 0 ? (
                    <tr>
                      <td colSpan={8}>No mismatch/missing rows in the recent reconciliation window.</td>
                    </tr>
                  ) : reconciliationAttentionRows.map((row) => (
                    <tr key={`${row.log_id}-attention`}>
                      <td><code>{row.publish_job_id}</code></td>
                      <td><StatusBadge status={row.outcome} label={row.outcome} /></td>
                      <td>{row.reason_codes.length > 0 ? row.reason_codes.join(', ') : '-'}</td>
                      <td>{formatDateTime(row.created_at)}</td>
                      <td>
                        {row.canonical_url ? (
                          <a href={row.canonical_url} target="_blank" rel="noreferrer">open</a>
                        ) : '-'}
                      </td>
                      <td>{row.expected_published_url ?? '-'}</td>
                      <td>{row.site_output_id ?? '-'}</td>
                      <td>
                        <div className="publish-admin__row-actions">
                          <form action={runManualRepublishMismatchedJobAction}>
                            <input type="hidden" name="job_id" value={row.publish_job_id} />
                            <input type="hidden" name="status" value={selectedStatus} />
                            <input type="hidden" name="window" value={selectedWindow} />
                            <button type="submit">Republish</button>
                          </form>
                          <form action={runReconcilePublishJobByIdAction}>
                            <input type="hidden" name="job_id" value={row.publish_job_id} />
                            <input type="hidden" name="status" value={selectedStatus} />
                            <input type="hidden" name="window" value={selectedWindow} />
                            <button type="submit">Reconcile again</button>
                          </form>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section>
            <h3 className="publish-admin__subheading">Recent reconciliation results</h3>
            <div className="publish-admin__table-wrap">
              <table className="publish-admin__table publish-admin__table--compact">
                <thead>
                  <tr>
                    <th>Job ID</th>
                    <th>Outcome</th>
                    <th>Reason codes</th>
                    <th>Checked at</th>
                    <th>Observed URL</th>
                    <th>Expected URL</th>
                    <th>Site output id</th>
                  </tr>
                </thead>
                <tbody>{renderReconciliationRows(reconciliationResult.rows)}</tbody>
              </table>
            </div>
          </section>
        </AdminCard>
      </section>

      <section id="recent-jobs" className="publish-admin__segment">
        <AdminCard
          className="publish-admin__segment-card"
          title="Recent Jobs"
          description="Detailed job rows remain available for deep debugging, but are intentionally lower than action and health sections."
        >
          <p className="publish-admin__count">
            Showing {jobsResult.total} recent jobs{selectedStatus !== 'all' ? ` with status ${selectedStatus}` : ''}.
          </p>

          <div className="publish-admin__table-wrap">
            <table className="publish-admin__table">
              <thead>
                <tr>
                  <th>Job ID</th>
                  <th>Site</th>
                  <th>Status</th>
                  <th>Attempts</th>
                  <th>Source</th>
                  <th>Last attempted</th>
                  <th>Next retry</th>
                  <th>Published URL</th>
                  <th>Published at</th>
                  <th>Last error code</th>
                  <th>Last error message</th>
                  <th>Links</th>
                </tr>
              </thead>
              <tbody>
                {jobsResult.rows.map((row) => (
                  <tr key={row.id}>
                    <td><code>{row.id}</code></td>
                    <td>{row.site_domain ?? row.site_slug ?? '-'}</td>
                    <td><StatusBadge status={row.job_status} /></td>
                    <td>{row.attempt_count} / {row.max_attempts}</td>
                    <td title={row.execution_worker_id ?? undefined}>{row.execution_source_label}</td>
                    <td>{formatDateTime(row.last_attempted_at)}</td>
                    <td>{formatDateTime(row.next_retry_at)}</td>
                    <td>
                      {row.published_url ? (
                        <a href={row.published_url} target="_blank" rel="noreferrer">open</a>
                      ) : '-'}
                    </td>
                    <td>{formatDateTime(row.published_at)}</td>
                    <td>{row.last_error_code ?? '-'}</td>
                    <td title={row.last_error_message ?? undefined}>{row.last_error_message ?? '-'}</td>
                    <td>
                      <div className="publish-admin__links">
                        {row.content_request_id ? (
                          <Link href={`/admin/content-requests/${row.content_request_id}`}>request</Link>
                        ) : null}
                        {row.article_version_id ? (
                          <Link href={`/admin/article-versions/${row.article_version_id}/proofread`}>proofread</Link>
                        ) : null}
                        {row.article_version_id ? (
                          <Link href={`/admin/article-versions/${row.article_version_id}/preview`}>preview</Link>
                        ) : null}
                      </div>
                      {row.job_status === 'failed' ? (
                        <form action={runManualRetryFailedPublishJobAction} className="publish-admin__run-now">
                          <input type="hidden" name="job_id" value={row.id} />
                          <input type="hidden" name="status" value={selectedStatus} />
                          <input type="hidden" name="window" value={selectedWindow} />
                          <button type="submit">Retry failed</button>
                        </form>
                      ) : null}
                      <form action={runPublishJobByIdAction} className="publish-admin__run-now">
                        <input type="hidden" name="job_id" value={row.id} />
                        <input type="hidden" name="status" value={selectedStatus} />
                        <input type="hidden" name="window" value={selectedWindow} />
                        <button type="submit">Run now (debug)</button>
                      </form>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </AdminCard>
      </section>

      <style>{`
        .publish-admin {
          display: flex;
          flex-direction: column;
          gap: 1rem;
        }

        .publish-admin__segment-nav {
          display: grid;
          grid-template-columns: repeat(auto-fit, minmax(170px, 1fr));
          gap: 0.55rem;
        }

        .publish-admin__segment-link {
          display: inline-flex;
          justify-content: space-between;
          align-items: center;
          gap: 0.5rem;
          text-decoration: none;
          color: #2d3d55;
          border: 1px solid #d4dce7;
          border-radius: 8px;
          background: #fff;
          padding: 0.5rem 0.65rem;
          font-size: 0.82rem;
          font-weight: 600;
        }

        .publish-admin__segment-link:hover {
          background: #f6f9fd;
          border-color: #b7c6d9;
        }

        .publish-admin__segment-count {
          font-size: 0.73rem;
          color: #57667f;
          background: #eef3f9;
          border-radius: 999px;
          padding: 0.12rem 0.45rem;
          white-space: nowrap;
        }

        .publish-admin__segment {
          scroll-margin-top: 1rem;
        }

        .publish-admin__segment-card--operations {
          border-color: #e2c28f;
          background: #fffaf2;
        }

        .publish-admin__feedback {
          border: 1px solid #d6d6d6;
          border-radius: 8px;
          background: #fafafa;
          padding: 0.75rem;
          font-size: 0.88rem;
        }

        .publish-admin__feedback p {
          margin: 0.2rem 0;
        }

        .publish-admin__feedback--published {
          border-color: #9fd3af;
          background: #edf9f0;
        }

        .publish-admin__feedback--failed {
          border-color: #f2b8b8;
          background: #fff3f3;
        }

        .publish-admin__feedback--retry_scheduled {
          border-color: #edd39c;
          background: #fff8ea;
        }

        .publish-admin__feedback--ok {
          border-color: #9fd3af;
          background: #edf9f0;
        }

        .publish-admin__feedback--warning {
          border-color: #f2d39f;
          background: #fff8ea;
        }

        .publish-admin__feedback--mismatch,
        .publish-admin__feedback--missing {
          border-color: #f2b8b8;
          background: #fff3f3;
        }

        .publish-admin__controls {
          display: grid;
          gap: 0.8rem;
          grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
        }

        .publish-admin__control-card {
          border: 1px solid #e2e2e2;
          border-radius: 8px;
          background: #fff;
          padding: 0.75rem;
          display: flex;
          flex-direction: column;
          gap: 0.5rem;
        }

        .publish-admin__control-card h3 {
          margin: 0;
          font-size: 0.95rem;
        }

        .publish-admin__control-card p {
          margin: 0;
          font-size: 0.82rem;
          color: #666;
        }

        .publish-admin__control-card input,
        .publish-admin__control-card select,
        .publish-admin__control-card button {
          font: inherit;
        }

        .publish-admin__control-card input,
        .publish-admin__control-card select {
          border: 1px solid #ccc;
          border-radius: 6px;
          padding: 0.45rem 0.55rem;
        }

        .publish-admin__control-card button {
          border: 1px solid var(--shelly-color-accent, #0066cc);
          background: var(--shelly-color-accent, #0066cc);
          color: #fff;
          border-radius: 6px;
          padding: 0.45rem 0.7rem;
          font-weight: 600;
          cursor: pointer;
        }

        .publish-admin__status-row {
          display: flex;
          flex-wrap: wrap;
          gap: 0.45rem;
        }

        .publish-admin__subheading {
          margin: 0;
          font-size: 0.9rem;
          text-transform: uppercase;
          letter-spacing: 0.03em;
          color: #5f6574;
        }

        .publish-admin__metric-grid {
          display: grid;
          gap: 0.55rem;
          grid-template-columns: repeat(auto-fit, minmax(170px, 1fr));
        }

        .publish-admin__metric {
          border: 1px solid #e4e4e4;
          border-radius: 8px;
          background: #fff;
          padding: 0.65rem;
        }

        .publish-admin__metric h3 {
          margin: 0;
          font-size: 0.78rem;
          color: #5b5b5b;
          text-transform: uppercase;
          letter-spacing: 0.02em;
        }

        .publish-admin__metric p {
          margin: 0.35rem 0 0;
          font-size: 1.05rem;
          font-weight: 700;
        }

        .publish-admin__note {
          margin: 0;
          color: #555;
          font-size: 0.83rem;
        }

        .publish-admin__details {
          border: 1px solid #e2e6ed;
          border-radius: 8px;
          background: #fff;
          overflow: hidden;
        }

        .publish-admin__details summary {
          cursor: pointer;
          user-select: none;
          font-weight: 600;
          font-size: 0.82rem;
          color: #465671;
          padding: 0.55rem 0.7rem;
          background: #f8fafd;
        }

        .publish-admin__count {
          margin: 0;
          color: #666;
          font-size: 0.84rem;
        }

        .publish-admin__table-wrap {
          overflow: auto;
          border: 1px solid #e1e1e1;
          border-radius: 8px;
          background: #fff;
          margin-top: 0.45rem;
        }

        .publish-admin__table {
          width: 100%;
          border-collapse: collapse;
          min-width: 1180px;
          font-size: 0.82rem;
        }

        .publish-admin__table--compact {
          min-width: 900px;
        }

        .publish-admin__table th,
        .publish-admin__table td {
          text-align: left;
          vertical-align: top;
          border-bottom: 1px solid #eee;
          padding: 0.45rem 0.55rem;
        }

        .publish-admin__table thead th {
          background: #f8f8f8;
          white-space: nowrap;
          text-transform: uppercase;
          letter-spacing: 0.02em;
          font-size: 0.72rem;
          color: #555;
        }

        .publish-admin__table code {
          font-size: 0.74rem;
        }

        .publish-admin__links {
          display: flex;
          gap: 0.4rem;
          flex-wrap: wrap;
        }

        .publish-admin__row-actions {
          display: flex;
          flex-wrap: wrap;
          gap: 0.35rem;
        }

        .publish-admin__row-actions form {
          margin: 0;
        }

        .publish-admin__row-actions button {
          border: 1px solid #777;
          background: #fff;
          color: #222;
          border-radius: 5px;
          padding: 0.2rem 0.45rem;
          font-size: 0.75rem;
          cursor: pointer;
        }

        .publish-admin__row-actions button:hover {
          background: #f3f3f3;
        }

        .publish-admin__run-now {
          margin-top: 0.45rem;
        }

        .publish-admin__run-now button {
          border: 1px solid #777;
          background: #fff;
          color: #222;
          border-radius: 5px;
          padding: 0.2rem 0.45rem;
          font-size: 0.75rem;
          cursor: pointer;
        }

        .publish-admin__run-now button:hover {
          background: #f3f3f3;
        }

        .publish-admin--error h1 {
          margin: 0;
        }
      `}</style>
    </section>
  )
}
