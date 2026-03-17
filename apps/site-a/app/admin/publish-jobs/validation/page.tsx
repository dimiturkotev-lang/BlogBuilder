import Link from 'next/link'
import { redirect } from 'next/navigation'
import { AdminAuthError, requireAdminSession } from '@/lib/admin/require-admin-session'
import { fetchPublishJobsForAdmin, fetchPublishObservabilityForAdmin } from '@/lib/admin/publish-jobs'
import {
  PHASE8_COMPLETION_CRITERIA,
  PHASE8_OPTIONAL_STRESS_CHECKS,
  PHASE8_REQUIRED_SIGNOFF_CHECKS,
  PHASE8_TEMPORARY_LIMITATIONS,
  buildPublishValidationFixtures,
} from '@/lib/admin/publish-validation'
import {
  runManualRepublishMismatchedJobAction,
  runManualRetryFailedPublishJobAction,
  runNextPublishJobAction,
  runPublishJobByIdAction,
  runReconcilePublishJobByIdAction,
  runReconcileRecentPublishedJobsAction,
  runScheduledPublishTickAction,
} from '../../actions/run-publish-jobs'
import { AdminPageHeader } from '../../_components/AdminPageHeader'
import { AdminContextSubnav } from '../../_components/AdminContextSubnav'

export const dynamic = 'force-dynamic'

type SearchParamValue = string | string[] | undefined

interface PageProps {
  searchParams?: Promise<Record<string, SearchParamValue>>
}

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

function buildJobDisplayLabel(input: {
  id: string
  status: string
  site: string
  createdAt: string
}): string {
  return `${input.status} | ${input.site} | ${formatDateTime(input.createdAt)} | ${input.id}`
}

export default async function PublishValidationAdminPage({ searchParams }: PageProps) {
  try {
    await requireAdminSession()
  } catch (error) {
    if (error instanceof AdminAuthError) redirect('/admin/sign-in')
    throw error
  }

  const params = (await searchParams) ?? {}
  const selectedJobId = firstParam(params.selected_job_id)
  const feedbackOutcome = firstParam(params.feedback_outcome)
  const feedbackMessage = firstParam(params.feedback_message)
  const feedbackScope = firstParam(params.feedback_scope)
  const feedbackFinalStatus = firstParam(params.feedback_final_status)
  const feedbackJobId = firstParam(params.feedback_job_id)
  const feedbackPublishedUrl = firstParam(params.feedback_published_url)

  const [jobsResult, observabilityResult] = await Promise.all([
    fetchPublishJobsForAdmin({ status: 'all', limit: 120 }),
    fetchPublishObservabilityForAdmin({ window: '24h', recentLimit: 12 }),
  ])

  if (!jobsResult.ok) {
    return (
      <section className="publish-validation publish-validation--error">
        <h1>Phase 8 Validation (Site-A)</h1>
        <p>{jobsResult.error}</p>
      </section>
    )
  }

  if (!observabilityResult.ok) {
    return (
      <section className="publish-validation publish-validation--error">
        <h1>Phase 8 Validation (Site-A)</h1>
        <p>{observabilityResult.error}</p>
      </section>
    )
  }

  const fixtures = buildPublishValidationFixtures({
    rows: jobsResult.rows,
    selectedJobId: selectedJobId || null,
    maxCandidates: 30,
  })

  return (
    <section className="publish-validation">
      <AdminPageHeader
        title="Phase 8 Site-A Publishing Validation"
        description="Internal signoff surface for end-to-end validation using existing publish runner, scheduler tick, reconciliation, and remediation actions."
        breadcrumbs={[
          { label: 'Admin', href: '/admin' },
          { label: 'Publish Jobs', href: '/admin/publish-jobs' },
          { label: 'Validation' },
        ]}
        primaryAction={{ label: 'Open Publish Operations', href: '/admin/publish-jobs' }}
        statusChips={[
          { label: `Selected job: ${selectedJobId || 'none'}`, tone: selectedJobId ? 'info' : 'warning' },
          { label: 'Window: 24h', tone: 'neutral' },
        ]}
      />

      <AdminContextSubnav
        ariaLabel="Publishing navigation"
        items={[
          { label: 'Publish Operations', href: '/admin/publish-jobs', match: 'exact' },
          { label: 'Validation', href: '/admin/publish-jobs/validation', match: 'prefix' },
        ]}
      />

      {feedbackOutcome ? (
        <div className={`publish-validation__feedback publish-validation__feedback--${feedbackOutcome}`}>
          <p><strong>Scope:</strong> {feedbackScope || '-'}</p>
          <p><strong>Outcome:</strong> {feedbackOutcome}</p>
          {feedbackMessage ? <p><strong>Message:</strong> {feedbackMessage}</p> : null}
          {feedbackJobId ? <p><strong>Job ID:</strong> <code>{feedbackJobId}</code></p> : null}
          {feedbackFinalStatus ? <p><strong>Final status:</strong> {feedbackFinalStatus}</p> : null}
          {feedbackPublishedUrl ? (
            <p>
              <strong>Published URL:</strong>{' '}
              <a href={feedbackPublishedUrl} target="_blank" rel="noreferrer">{feedbackPublishedUrl}</a>
            </p>
          ) : null}
        </div>
      ) : null}

      <section className="publish-validation__card publish-validation__card--fixture">
        <h2>Validation Fixture Helper</h2>
        <p>Pick a recent publish job once, then reuse it in the actions below.</p>
        <form method="get" action="/admin/publish-jobs/validation" className="publish-validation__row">
          <label htmlFor="selected-job-id">Recent job</label>
          <div className="publish-validation__row-controls">
            <select id="selected-job-id" name="selected_job_id" defaultValue={fixtures.selectedJobId || ''}>
              {fixtures.recentCandidates.length === 0 ? (
                <option value="">No recent jobs available</option>
              ) : fixtures.recentCandidates.map((job) => (
                <option key={job.jobId} value={job.jobId}>{buildJobDisplayLabel({ id: job.jobId, status: job.status, site: job.site, createdAt: job.createdAt })}</option>
              ))}
            </select>
            <button type="submit">Use selected job</button>
          </div>
        </form>

        {fixtures.selectedJob ? (
          <div className="publish-validation__job-meta">
            <p><strong>Selected:</strong> <code>{fixtures.selectedJob.jobId}</code> ({fixtures.selectedJob.status})</p>
            <p><strong>Attempts:</strong> {fixtures.selectedJob.attemptsLabel}</p>
            <p><strong>Created:</strong> {formatDateTime(fixtures.selectedJob.createdAt)}</p>
            <p><strong>Published:</strong> {formatDateTime(fixtures.selectedJob.publishedAt)}</p>
            <p><strong>Last error code:</strong> {fixtures.selectedJob.lastErrorCode ?? '-'}</p>
            <p>
              <strong>Links:</strong>{' '}
              {fixtures.selectedJob.publishedUrl ? (
                <a href={fixtures.selectedJob.publishedUrl} target="_blank" rel="noreferrer">published URL</a>
              ) : (
                <span>published URL unavailable</span>
              )}
              {' | '}
              {fixtures.selectedJob.relatedLinks.request ? <Link href={fixtures.selectedJob.relatedLinks.request}>request</Link> : <span>request n/a</span>}
              {' | '}
              {fixtures.selectedJob.relatedLinks.proofread ? <Link href={fixtures.selectedJob.relatedLinks.proofread}>proofread</Link> : <span>proofread n/a</span>}
              {' | '}
              {fixtures.selectedJob.relatedLinks.preview ? <Link href={fixtures.selectedJob.relatedLinks.preview}>preview</Link> : <span>preview n/a</span>}
            </p>
          </div>
        ) : null}
      </section>

      <section className="publish-validation__card">
        <h2>Required Signoff Checks</h2>
        <ol>
          {PHASE8_REQUIRED_SIGNOFF_CHECKS.map((item) => (
            <li key={item.id}>
              <strong>{item.title}</strong>
              <p><strong>How:</strong> {item.howToRun}</p>
              <p><strong>Pass evidence:</strong> {item.evidence}</p>
            </li>
          ))}
        </ol>
      </section>

      <section className="publish-validation__card">
        <h2>Validation Actions</h2>
        <div className="publish-validation__action-grid">
          <form action={runPublishJobByIdAction}>
            <h3>Run Selected Job</h3>
            <input type="hidden" name="job_id" value={fixtures.selectedJobId} />
            <input type="hidden" name="status" value="all" />
            <input type="hidden" name="window" value="24h" />
            <input type="hidden" name="return_to" value="/admin/publish-jobs/validation" />
            <button type="submit" disabled={!fixtures.selectedJobId}>Run by id</button>
          </form>

          <form action={runNextPublishJobAction}>
            <h3>Run Next Eligible</h3>
            <input type="hidden" name="status" value="all" />
            <input type="hidden" name="window" value="24h" />
            <input type="hidden" name="return_to" value="/admin/publish-jobs/validation" />
            <button type="submit">Run next</button>
          </form>

          <form action={runScheduledPublishTickAction}>
            <h3>Run Scheduled Tick</h3>
            <p>Uses automation config and worker identity.</p>
            <input type="hidden" name="status" value="all" />
            <input type="hidden" name="window" value="24h" />
            <input type="hidden" name="return_to" value="/admin/publish-jobs/validation" />
            <button type="submit">Run scheduler tick</button>
          </form>

          <form action={runReconcilePublishJobByIdAction}>
            <h3>Reconcile Selected Job</h3>
            <input type="hidden" name="job_id" value={fixtures.selectedJobId || fixtures.recentPublishedJobId || ''} />
            <input type="hidden" name="status" value="all" />
            <input type="hidden" name="window" value="24h" />
            <input type="hidden" name="return_to" value="/admin/publish-jobs/validation" />
            <button type="submit" disabled={!fixtures.selectedJobId && !fixtures.recentPublishedJobId}>Reconcile by id</button>
          </form>

          <form action={runReconcileRecentPublishedJobsAction}>
            <h3>Reconcile Recent Published Jobs</h3>
            <input type="hidden" name="limit" value="20" />
            <input type="hidden" name="status" value="all" />
            <input type="hidden" name="window" value="24h" />
            <input type="hidden" name="return_to" value="/admin/publish-jobs/validation" />
            <button type="submit">Run batch reconciliation</button>
          </form>

          <form action={runManualRetryFailedPublishJobAction}>
            <h3>Manual Retry Failed Job</h3>
            <input type="hidden" name="job_id" value={fixtures.recentFailedJobId || fixtures.selectedJobId || ''} />
            <input type="hidden" name="status" value="all" />
            <input type="hidden" name="window" value="24h" />
            <input type="hidden" name="return_to" value="/admin/publish-jobs/validation" />
            <button type="submit" disabled={!fixtures.recentFailedJobId && !fixtures.selectedJobId}>Retry failed</button>
          </form>

          <form action={runManualRepublishMismatchedJobAction}>
            <h3>Manual Republish Mismatched</h3>
            <p>Requires latest reconciliation outcome mismatch/missing.</p>
            <input type="hidden" name="job_id" value={fixtures.selectedJobId || fixtures.recentPublishedJobId || ''} />
            <input type="hidden" name="status" value="all" />
            <input type="hidden" name="window" value="24h" />
            <input type="hidden" name="return_to" value="/admin/publish-jobs/validation" />
            <button type="submit" disabled={!fixtures.selectedJobId && !fixtures.recentPublishedJobId}>Republish</button>
          </form>
        </div>
      </section>

      <section className="publish-validation__card">
        <h2>Optional Stress / Manual Checks</h2>
        <ul>
          {PHASE8_OPTIONAL_STRESS_CHECKS.map((item) => (
            <li key={item.id}>
              <strong>{item.title}</strong>
              <p><strong>How:</strong> {item.howToRun}</p>
              <p><strong>Pass evidence:</strong> {item.evidence}</p>
            </li>
          ))}
        </ul>
      </section>

      <section className="publish-validation__card">
        <h2>Temporary Phase 8 Limitations</h2>
        <ul>
          {PHASE8_TEMPORARY_LIMITATIONS.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      </section>

      <section className="publish-validation__card">
        <h2>Phase 8 Completion Criteria (Site-A)</h2>
        <ol>
          {PHASE8_COMPLETION_CRITERIA.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ol>
      </section>

      <section className="publish-validation__card">
        <h2>Current 24h Observability Snapshot</h2>
        <p>
          <strong>Published:</strong> {observabilityResult.summary.recent_published_count} | <strong>Failed:</strong>{' '}
          {observabilityResult.summary.recent_failed_count} | <strong>Retry scheduled:</strong>{' '}
          {observabilityResult.summary.recent_retry_scheduled_count}
        </p>
        <p>
          <strong>Recent success rate:</strong>{' '}
          {observabilityResult.summary.recent_success_rate == null
            ? '-'
            : `${observabilityResult.summary.recent_success_rate.toFixed(2)}%`}
        </p>
        <p>
          <Link href="/admin/publish-jobs?window=24h&status=all">Open observability tables</Link>
        </p>
      </section>

      <style>{`
        .publish-validation {
          display: flex;
          flex-direction: column;
          gap: 0.9rem;
        }

        .publish-validation__header h1 {
          margin: 0;
          font-size: 1.4rem;
          color: var(--shelly-color-primary, #1a1a2e);
        }

        .publish-validation__header p {
          margin: 0.35rem 0 0;
          color: #555;
          font-size: 0.92rem;
        }

        .publish-validation__feedback,
        .publish-validation__card {
          border: 1px solid #dfdfdf;
          border-radius: 8px;
          background: #fff;
          padding: 0.8rem;
        }

        .publish-validation__feedback p,
        .publish-validation__card p {
          margin: 0.3rem 0;
          font-size: 0.9rem;
        }

        .publish-validation__card--fixture {
          border-color: #d4dce7;
          background: #fbfdff;
        }

        .publish-validation__feedback--published,
        .publish-validation__feedback--ok {
          border-color: #9fd3af;
          background: #edf9f0;
        }

        .publish-validation__feedback--retry_scheduled,
        .publish-validation__feedback--warning {
          border-color: #f2d39f;
          background: #fff8ea;
        }

        .publish-validation__feedback--failed,
        .publish-validation__feedback--mismatch,
        .publish-validation__feedback--missing,
        .publish-validation__feedback--rejected {
          border-color: #f2b8b8;
          background: #fff3f3;
        }

        .publish-validation__row {
          display: grid;
          grid-template-columns: minmax(160px, 220px) minmax(0, 1fr);
          gap: 0.5rem;
          align-items: center;
          margin-top: 0.5rem;
        }

        .publish-validation__row label {
          font-weight: 600;
          color: #2f3a4d;
        }

        .publish-validation__row-controls {
          display: flex;
          align-items: center;
          gap: 0.55rem;
          min-width: 0;
          padding: 0.35rem;
          border: 1px solid #d8e0eb;
          border-radius: 8px;
          background: #f4f8fd;
        }

        .publish-validation__row select,
        .publish-validation__row button {
          font: inherit;
          border-radius: 6px;
          padding: 0.5rem 0.62rem;
        }

        .publish-validation__row select {
          border: 1px solid #cfcfcf;
          flex: 1 1 auto;
          min-width: 0;
          background: #fff;
        }

        .publish-validation__row button,
        .publish-validation__action-grid button {
          border: 1px solid var(--shelly-color-accent, #0066cc);
          background: var(--shelly-color-accent, #0066cc);
          color: #fff;
          cursor: pointer;
          font-weight: 600;
        }

        .publish-validation__row button {
          white-space: nowrap;
          border-color: #3d6ea8;
          background: #3d6ea8;
          padding-inline: 0.85rem;
        }

        .publish-validation__row button:hover {
          background: #2f5d92;
          border-color: #2f5d92;
        }

        .publish-validation__action-grid button:disabled {
          opacity: 0.55;
          cursor: not-allowed;
        }

        .publish-validation__job-meta {
          margin-top: 0.65rem;
        }

        .publish-validation__action-grid {
          margin-top: 0.5rem;
          display: grid;
          gap: 0.6rem;
          grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
        }

        .publish-validation__action-grid form {
          border: 1px solid #e5e5e5;
          border-radius: 8px;
          padding: 0.65rem;
          display: flex;
          flex-direction: column;
          gap: 0.45rem;
          background: #fcfcfc;
        }

        .publish-validation__action-grid h3 {
          margin: 0;
          font-size: 0.95rem;
        }

        .publish-validation__action-grid p {
          color: #666;
          font-size: 0.82rem;
        }

        .publish-validation__card li + li {
          margin-top: 0.6rem;
        }

        @media (max-width: 760px) {
          .publish-validation__row {
            grid-template-columns: 1fr;
          }

          .publish-validation__row-controls {
            flex-direction: column;
            align-items: stretch;
          }
        }
      `}</style>
    </section>
  )
}
