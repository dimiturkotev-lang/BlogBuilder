import Link from 'next/link'
import { redirect } from 'next/navigation'
import { AdminAuthError, requireAdminSession } from '@/lib/admin/require-admin-session'
import { fetchPublishJobsForAdmin } from '@/lib/admin/publish-jobs'
import { runNextPublishJobAction, runPublishJobByIdAction } from '../actions/run-publish-jobs'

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

function normalizeStatus(value: string): string {
  return STATUS_OPTIONS.some((item) => item.value === value) ? value : 'all'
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

  const feedbackScope = firstParam(params.feedback_scope)
  const feedbackOutcome = firstParam(params.feedback_outcome)
  const feedbackMessage = firstParam(params.feedback_message)
  const feedbackJobId = firstParam(params.feedback_job_id)
  const feedbackFinalStatus = firstParam(params.feedback_final_status)
  const feedbackPublishedUrl = firstParam(params.feedback_published_url)
  const feedbackNextRetryAt = firstParam(params.feedback_next_retry_at)

  const jobsResult = await fetchPublishJobsForAdmin({
    status: selectedStatus,
    limit: 80,
  })

  if (!jobsResult.ok) {
    return (
      <section className="publish-admin publish-admin--error">
        <h1>Publish Jobs (Internal Debug)</h1>
        <p>{jobsResult.error}</p>
      </section>
    )
  }

  return (
    <section className="publish-admin">
      <header className="publish-admin__header">
        <h1>Publish Jobs (Internal Debug)</h1>
        <p>
          Internal Phase 8 operations surface for test execution and inspection.
          This is not the long-term publishing dashboard.
        </p>
      </header>

      {feedbackOutcome ? (
        <div className={`publish-admin__feedback publish-admin__feedback--${feedbackOutcome}`}>
          <p>
            <strong>Result:</strong> {feedbackScope === 'run_next' ? 'run next eligible job' : 'run by job id'}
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

      <div className="publish-admin__controls">
        <form method="get" action="/admin/publish-jobs" className="publish-admin__control-card">
          <h2>Filter</h2>
          <label htmlFor="publish-status">Status</label>
          <select id="publish-status" name="status" defaultValue={selectedStatus}>
            {STATUS_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>{option.label}</option>
            ))}
          </select>
          <button type="submit">Apply filter</button>
        </form>

        <form action={runPublishJobByIdAction} className="publish-admin__control-card">
          <h2>Run Specific Job</h2>
          <label htmlFor="job-id">Publish job ID</label>
          <input id="job-id" name="job_id" type="text" placeholder="UUID" required />
          <input type="hidden" name="status" value={selectedStatus} />
          <button type="submit">Run job by id</button>
        </form>

        <form action={runNextPublishJobAction} className="publish-admin__control-card">
          <h2>Run Next Eligible</h2>
          <p>Claims and executes the next site-a eligible queued/retry job.</p>
          <input type="hidden" name="status" value={selectedStatus} />
          <button type="submit">Run next eligible job</button>
        </form>
      </div>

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
                <td>{row.job_status}</td>
                <td>{row.attempt_count} / {row.max_attempts}</td>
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
                  <form action={runPublishJobByIdAction} className="publish-admin__run-now">
                    <input type="hidden" name="job_id" value={row.id} />
                    <input type="hidden" name="status" value={selectedStatus} />
                    <button type="submit">Run now</button>
                  </form>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <style>{`
        .publish-admin {
          display: flex;
          flex-direction: column;
          gap: 1rem;
        }

        .publish-admin__header h1 {
          margin: 0;
          color: var(--shelly-color-primary, #1a1a2e);
          font-size: 1.4rem;
        }

        .publish-admin__header p {
          margin: 0.35rem 0 0;
          color: #555;
          font-size: 0.9rem;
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

        .publish-admin__control-card h2 {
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
        }

        .publish-admin__table {
          width: 100%;
          border-collapse: collapse;
          min-width: 1180px;
          font-size: 0.82rem;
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
