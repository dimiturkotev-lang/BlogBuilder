/**
 * app/admin/content-requests/page.tsx
 *
 * Admin queue — Content Requests
 *
 * React Server Component. Requires an active admin session.
 * Fetches the content request queue server-side from Supabase and renders
 * the enriched queue table with per-row GPT 1 trigger actions.
 *
 * STRUCTURE:
 *   - Session check at the top (throws AdminAuthError → shows access-denied)
 *   - Data fetch via fetchContentRequestQueue() (server-only helper)
 *   - Table render with per-row pipeline status + RunGpt1Button (client component)
 *
 * PHASE 6 EXTENSION POINTS:
 *   - Filters bar: add <form> with status/priority/site_id selectors above the table;
 *     pass searchParams to the data helper as QueueFilters.
 *   - Pagination: read searchParams.page and pass to the data helper;
 *     render a <Pagination> component beneath the table.
 *   - Multi-site column: join content_request_targets in the data helper and
 *     surface site slug(s) in a "Target sites" column.
 *   - GPT 2 trigger: add RunGpt2Button for rows where pipeline_stage === 'brief_ready'.
 *   - Row detail link: wrap title in a <Link> to /admin/content-requests/[id].
 *   - Session redirect: replace the access-denied block with redirect('/admin/login')
 *     once an admin sign-in page exists.
 */

import Link from 'next/link'
import { redirect } from 'next/navigation'
import { requireAdminSession, AdminAuthError } from '@/lib/admin/require-admin-session'
import { fetchContentRequestQueue } from '@/lib/admin/queue'
import type { QueueRow } from '@/lib/admin/queue'
import { RunGpt1Button } from './_components/RunGpt1Button'
import { AdminContextSubnav } from '../_components/AdminContextSubnav'

// ─── Formatting helpers ───────────────────────────────────────────────────────

function formatDate(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString('en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    })
  } catch {
    return iso
  }
}

const PRIORITY_LABELS: Record<QueueRow['priority'], string> = {
  low: 'Low',
  normal: 'Normal',
  high: 'High',
  urgent: 'Urgent',
}

const STATUS_LABELS: Record<QueueRow['status'], string> = {
  draft: 'Draft',
  submitted: 'Submitted',
  in_review: 'In Review',
  approved: 'Approved',
  rejected: 'Rejected',
  cancelled: 'Cancelled',
}

const PIPELINE_LABELS: Record<QueueRow['pipeline_stage'], string> = {
  no_brief: '— Not started',
  brief_draft: 'Brief (draft)',
  brief_ready: '✓ Brief ready',
  draft_ready: '✓ Draft ready',
  unknown: 'Unknown',
}

// ─── Page ─────────────────────────────────────────────────────────────────────

export const dynamic = 'force-dynamic' // always fetch fresh queue data

export default async function ContentRequestQueuePage() {
  // ── 1. Session check ─────────────────────────────────────────────────────
  // Phase 6: replace the access-denied block with redirect('/admin/login')
  // once the admin sign-in page exists.
  let actorEmail: string | null = null
  try {
    const session = await requireAdminSession()
    actorEmail = session.email
  } catch (err) {
    if (err instanceof AdminAuthError) redirect('/admin/sign-in')
    throw err
  }

  // ── 2. Fetch queue data ───────────────────────────────────────────────────
  const queueResult = await fetchContentRequestQueue()

  if (!queueResult.ok) {
    return <QueueError message={queueResult.error} />
  }

  const { rows, total } = queueResult

  // ── 3. Render ─────────────────────────────────────────────────────────────
  return (
    <>
      <div className="admin-queue-header">
        <div className="admin-queue-header__title">
          <h1 className="admin-queue-title">Content Requests</h1>
          <p className="admin-queue-subtitle">
            {total} request{total !== 1 ? 's' : ''} · Signed in as {actorEmail ?? 'admin'}
          </p>
        </div>

        <Link
          href="/admin/content-requests/new"
          className="admin-queue-new-btn"
        >
          + New Writing Request
        </Link>
      </div>

      <AdminContextSubnav
        ariaLabel="Content requests navigation"
        items={[
          { label: 'Queue', href: '/admin/content-requests', match: 'exact' },
          { label: 'New Request', href: '/admin/content-requests/new', match: 'prefix' },
        ]}
      />

      {rows.length === 0 ? (
        <div className="admin-queue-empty">
          <p>No content requests found.</p>
          <p className="admin-queue-empty__hint">
            Use the{' '}
            <Link href="/admin/content-requests/new" className="admin-queue-empty__link">
              New Writing Request
            </Link>{' '}
            button above to create your first request and start the editorial pipeline.
          </p>
        </div>
      ) : (
        <div className="admin-queue-table-wrap">
          {/* Phase 6: add filters bar above this table */}
          <table className="admin-queue-table">
            <thead>
              <tr>
                <th scope="col">Request</th>
                <th scope="col">Priority</th>
                <th scope="col">Status</th>
                <th scope="col">Pipeline</th>
                <th scope="col">Created</th>
                <th scope="col">GPT 1</th>
                {/* Phase 6: add GPT 2 column */}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <ContentRequestRow key={row.id} row={row} />
              ))}
            </tbody>
          </table>
          {/* Phase 6: add <Pagination> component here */}
        </div>
      )}

      <style>{`
        /* ── Admin queue page styles ───────────────────────────────────────── */

        .admin-queue-header {
          display: flex;
          align-items: flex-start;
          justify-content: space-between;
          gap: 1rem;
          margin-bottom: 1.5rem;
        }

        .admin-queue-title {
          margin: 0;
          font-size: 1.5rem;
          font-weight: 700;
          color: var(--shelly-color-primary, #1a1a2e);
        }

        .admin-queue-subtitle {
          margin: 0.25rem 0 0;
          font-size: 0.85rem;
          color: #666;
        }

        .admin-queue-empty {
          padding: 2rem;
          text-align: center;
          background: var(--shelly-color-surface, #f5f5f5);
          border-radius: 8px;
          color: #555;
        }

        .admin-queue-empty__hint {
          font-size: 0.85rem;
          margin-top: 0.5rem;
          color: #888;
        }

        .admin-queue-empty__link {
          color: var(--shelly-color-accent, #0066cc);
          text-decoration: underline;
        }

        .admin-queue-new-btn {
          display: inline-flex;
          align-items: center;
          padding: 0.5rem 1rem;
          background: var(--shelly-color-primary, #1a1a2e);
          color: #fff;
          border-radius: 6px;
          font-size: 0.875rem;
          font-weight: 600;
          text-decoration: none;
          white-space: nowrap;
          transition: opacity 0.15s;
          flex-shrink: 0;
        }

        .admin-queue-new-btn:hover {
          opacity: 0.85;
        }

        .admin-queue-table-wrap {
          overflow-x: auto;
          border-radius: 8px;
          border: 1px solid var(--shelly-color-border, #e0e0e0);
        }

        .admin-queue-table {
          width: 100%;
          border-collapse: collapse;
          font-size: 0.875rem;
          background: #fff;
        }

        .admin-queue-table thead {
          background: var(--shelly-color-surface, #f5f5f5);
        }

        .admin-queue-table th,
        .admin-queue-table td {
          padding: 0.6rem 0.9rem;
          text-align: left;
          border-bottom: 1px solid var(--shelly-color-border, #e0e0e0);
          vertical-align: top;
        }

        .admin-queue-table th {
          font-weight: 600;
          font-size: 0.8rem;
          text-transform: uppercase;
          letter-spacing: 0.04em;
          color: #555;
          white-space: nowrap;
        }

        .admin-queue-table tbody tr:last-child td {
          border-bottom: none;
        }

        .admin-queue-table tbody tr:hover {
          background: #fafafa;
        }

        /* ── Cell content ─────────────────────────────────────────────────── */

        .qrow-title {
          font-weight: 600;
          color: var(--shelly-color-primary, #1a1a2e);
          margin: 0 0 0.2rem;
          font-size: 0.875rem;
        }

        .qrow-title-link {
          text-decoration: none;
          color: inherit;
        }
        .qrow-title-link:hover .qrow-title {
          color: var(--shelly-color-accent, #0066cc);
          text-decoration: underline;
        }

        .qrow-actions {
          display: flex;
          align-items: center;
          gap: 0.4rem;
          flex-wrap: wrap;
        }

        .qrow-view-btn {
          display: inline-block;
          padding: 0.22rem 0.6rem;
          font-size: 0.72rem;
          font-weight: 600;
          color: var(--shelly-color-accent, #0066cc);
          border: 1px solid var(--shelly-color-accent, #0066cc);
          border-radius: 4px;
          text-decoration: none;
          white-space: nowrap;
          transition: background 0.12s;
        }
        .qrow-view-btn:hover {
          background: rgba(0,102,204,0.06);
        }

        .qrow-topic {
          font-size: 0.78rem;
          color: #666;
          margin: 0;
          max-width: 300px;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }

        .qrow-badge {
          display: inline-block;
          padding: 0.15rem 0.45rem;
          border-radius: 3px;
          font-size: 0.75rem;
          font-weight: 600;
          white-space: nowrap;
        }

        .qrow-badge--priority-low     { background: #e8f5e9; color: #2e7d32; }
        .qrow-badge--priority-normal  { background: #e3f2fd; color: #1565c0; }
        .qrow-badge--priority-high    { background: #fff3e0; color: #e65100; }
        .qrow-badge--priority-urgent  { background: #fce4ec; color: #880e4f; }

        .qrow-badge--status-draft     { background: #fafafa; color: #555; border: 1px solid #ddd; }
        .qrow-badge--status-submitted { background: #e3f2fd; color: #1565c0; }
        .qrow-badge--status-in_review { background: #fff3e0; color: #e65100; }
        .qrow-badge--status-approved  { background: #e8f5e9; color: #2e7d32; }
        .qrow-badge--status-rejected  { background: #fce4ec; color: #880e4f; }
        .qrow-badge--status-cancelled { background: #f3e5f5; color: #6a1b9a; }

        .qrow-pipeline {
          font-size: 0.78rem;
          color: #555;
          white-space: nowrap;
        }

        .qrow-pipeline--ready { color: #2e7d32; font-weight: 600; }
        .qrow-pipeline--pending { color: #888; }

        .qrow-date {
          font-size: 0.78rem;
          color: #888;
          white-space: nowrap;
        }

        /* ── Error / access-denied screens ───────────────────────────────── */

        .admin-screen-error {
          padding: 2rem;
          text-align: center;
          color: #7c1818;
          background: #fde8e8;
          border-radius: 8px;
        }

        .admin-screen-error h2 { margin: 0 0 0.5rem; }
        .admin-screen-error p  { margin: 0; font-size: 0.9rem; }

        .admin-screen-denied {
          padding: 2rem;
          text-align: center;
          color: #1a1a2e;
          background: var(--shelly-color-surface, #f5f5f5);
          border-radius: 8px;
        }

        .admin-screen-denied h2 { margin: 0 0 0.5rem; }
        .admin-screen-denied p  { margin: 0; font-size: 0.9rem; color: #666; }
      `}</style>
    </>
  )
}

// ─── Row component ────────────────────────────────────────────────────────────

function ContentRequestRow({ row }: { row: QueueRow }) {
  const isPipelineComplete = row.pipeline_stage === 'brief_ready' || row.pipeline_stage === 'draft_ready'
  const pipelineLabel = PIPELINE_LABELS[row.pipeline_stage]

  return (
    <tr>
      {/* Title + topic */}
      <td>
        <Link href={`/admin/content-requests/${row.id}`} className="qrow-title-link">
          <p className="qrow-title">{row.title}</p>
        </Link>
        <p className="qrow-topic" title={row.topic}>{row.topic}</p>
      </td>

      {/* Priority badge */}
      <td>
        <span className={`qrow-badge qrow-badge--priority-${row.priority}`}>
          {PRIORITY_LABELS[row.priority]}
        </span>
      </td>

      {/* Request status badge */}
      <td>
        <span className={`qrow-badge qrow-badge--status-${row.status}`}>
          {STATUS_LABELS[row.status]}
        </span>
      </td>

      {/* Pipeline stage */}
      <td>
        <span className={`qrow-pipeline${isPipelineComplete ? ' qrow-pipeline--ready' : ' qrow-pipeline--pending'}`}>
          {pipelineLabel}
        </span>
      </td>

      {/* Created date */}
      <td>
        <span className="qrow-date">{formatDate(row.created_at)}</span>
      </td>

      {/* GPT 1 trigger — client component */}
      <td>
        <div className="qrow-actions">
          <Link href={`/admin/content-requests/${row.id}`} className="qrow-view-btn">
            View
          </Link>
          <RunGpt1Button
            contentRequestId={row.id}
            pipelineStage={row.pipeline_stage}
          />
        </div>
      </td>
    </tr>
  )
}

// ─── Error / access-denied screens ───────────────────────────────────────────

function AccessDenied({ message }: { message: string }) {
  return (
    <div className="admin-screen-denied">
      <h2>Access Denied</h2>
      <p>{message}</p>
      {/* Phase 6: add <Link href="/admin/login">Sign in</Link> */}
    </div>
  )
}

function QueueError({ message }: { message: string }) {
  return (
    <div className="admin-screen-error">
      <h2>Failed to load queue</h2>
      <p>There was a problem loading content requests. Please try refreshing the page.</p>
      {/* Internal message logged to server but not shown to the user in production.
          Phase 6: pipe this through a server-side logger instead. */}
    </div>
  )
}
