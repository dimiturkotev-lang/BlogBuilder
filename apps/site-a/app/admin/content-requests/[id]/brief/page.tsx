/**
 * app/admin/content-requests/[id]/brief/page.tsx
 *
 * Phase 6 — GPT 1 Brief Review Page
 *
 * React Server Component. Authenticated admin-only page.
 *
 * Route: /admin/content-requests/[id]/brief
 *   [id] = UUID of the content_requests row.
 *
 * WHY THIS ROUTE SHAPE:
 *   Scoped to the content request (not directly to a brief ID) because:
 *     1. Editors reach it from the content request detail page.
 *     2. We always load the latest brief without requiring a URL update
 *        after each GPT 1 re-run.
 *     3. The content request is the stable parent — its ID never changes.
 *
 * WORKFLOW:
 *   queue → request detail → [Review GPT 1 brief] → this page → save → back to detail → run GPT 2
 *
 *   GPT 2 should only be run after the editor has reviewed and saved their
 *   corrections on this page. See the reminder in BriefReviewForm § E.
 *
 * PAGE SECTIONS (in BriefReviewForm):
 *   § A  Brief Core Fields — brief_summary, angle, audience, search_intent, seo_direction
 *   § B  Writer Handoff    — handoff_summary, writing_instructions, image_direction
 *   § C  Sources           — readable verification list
 *   § D  Claims            — readable verification list
 *   § E  Save / Status     — save action, feedback, back link
 *
 * EXTENSION POINTS:
 *   - When claim verification workflow is built, mount an interactive claim
 *     UI below BriefReviewForm and wire it to its own server action.
 *   - When brief version history is added (Phase 7+), show a version selector
 *     above the form so editors can compare GPT 1 re-run outputs.
 */

import Link from 'next/link'
import { redirect } from 'next/navigation'
import { requireAdminSession, AdminAuthError } from '@/lib/admin/require-admin-session'
import { fetchBriefForReview } from '@/lib/admin/brief-review'
import { BriefReviewForm } from './BriefReviewForm'

// ─── Route config ─────────────────────────────────────────────────────────────

export const dynamic = 'force-dynamic'

// ─── Helpers ──────────────────────────────────────────────────────────────────

function formatDateTime(iso: string): string {
  try {
    return new Date(iso).toLocaleString('en-GB', {
      day: '2-digit', month: 'short', year: 'numeric',
      hour: '2-digit', minute: '2-digit',
    })
  } catch { return iso }
}

// ─── Page ─────────────────────────────────────────────────────────────────────

interface PageProps {
  params: Promise<{ id: string }>
}

export default async function BriefReviewPage({ params }: PageProps) {
  const { id } = await params

  // ── 1. Auth ────────────────────────────────────────────────────────────────
  try {
    await requireAdminSession()
  } catch (err) {
    if (err instanceof AdminAuthError) redirect('/admin/sign-in')
    throw err
  }

  // ── 2. Data ────────────────────────────────────────────────────────────────
  const result = await fetchBriefForReview(id)

  if (!result.ok) {
    return (
      <BriefReviewError
        title={result.notFound === false ? 'Not Ready' : 'Not Found'}
        message={result.error}
        backHref={`/admin/content-requests/${id}`}
      />
    )
  }

  const { data } = result

  // ── 3. Render ──────────────────────────────────────────────────────────────
  return (
    <>
      {/* ── Breadcrumb ───────────────────────────────────────────────────── */}
      <nav className="br-breadcrumb" aria-label="Breadcrumb">
        <Link href="/admin/content-requests" className="br-breadcrumb__link">
          Content Requests
        </Link>
        <span className="br-breadcrumb__sep" aria-hidden>›</span>
        <Link href={`/admin/content-requests/${id}`} className="br-breadcrumb__link">
          {data.contentRequestTitle}
        </Link>
        <span className="br-breadcrumb__sep" aria-hidden>›</span>
        <span className="br-breadcrumb__current">Review GPT 1 Brief</span>
      </nav>

      {/* ── Page header ──────────────────────────────────────────────────── */}
      <div className="br-header">
        <div className="br-header__main">
          <h1 className="br-title">GPT 1 Brief Review</h1>
          <p className="br-header__subtitle">{data.contentRequestTitle}</p>
        </div>

        {/* Brief status + timestamps */}
        <div className="br-header__meta">
          <span className={`br-badge br-badge--${data.briefStatus}`}>
            Brief: {data.briefStatus}
          </span>
          {data.handoff && (
            <span className={`br-badge br-badge--${data.handoff.handoffStatus}`}>
              Handoff: {data.handoff.handoffStatus}
            </span>
          )}
          <span className="br-header__date">
            Generated {formatDateTime(data.createdAt)}
            {data.updatedAt !== data.createdAt && (
              <> · Updated {formatDateTime(data.updatedAt)}</>
            )}
          </span>
        </div>

        {/* Internal IDs — visible for ops reference */}
        <details className="br-header__ids">
          <summary className="br-header__ids-toggle">Internal IDs</summary>
          <dl className="br-ids-dl">
            <div className="br-ids-dl__row">
              <dt>Brief ID</dt>
              <dd><code>{data.briefId}</code></dd>
            </div>
            {data.handoff && (
              <div className="br-ids-dl__row">
                <dt>Handoff ID</dt>
                <dd><code>{data.handoff.id}</code></dd>
              </div>
            )}
            <div className="br-ids-dl__row">
              <dt>Content Request ID</dt>
              <dd><code>{data.contentRequestId}</code></dd>
            </div>
          </dl>
        </details>

        {/* Workflow reminder:
            GPT 2 should only be run after this review is complete and saved. */}
        <div className="br-workflow-hint" role="note">
          <strong>Before running GPT 2:</strong> review and save your edits below.
          Then return to the{' '}
          <Link href={`/admin/content-requests/${id}`} className="br-workflow-hint__link">
            request detail page
          </Link>{' '}
          to trigger GPT 2.
        </div>
      </div>

      {/* ── Brief review form (client component) ─────────────────────────── */}
      <BriefReviewForm data={data} />

      {/*
       * CLAIM VERIFICATION ATTACHMENT POINT (Phase 7+):
       * Add a <ClaimVerificationPanel briefId={data.briefId} claims={data.claims} />
       * component here when interactive claim verification is built.
       * It will use its own server action separate from saveBriefReview.
       *
       * SOURCE CURATION ATTACHMENT POINT (Phase 7+):
       * Add a <SourceCurationPanel briefId={data.briefId} sources={data.sources} />
       * to let editors flag/remove sources before GPT 2 runs.
       */}

      {/* ── Scoped page-level styles ──────────────────────────────────────── */}
      <style>{PAGE_STYLES}</style>
    </>
  )
}

// ─── Error screen ─────────────────────────────────────────────────────────────

function BriefReviewError({
  title,
  message,
  backHref,
}: {
  title: string
  message: string
  backHref: string
}) {
  return (
    <div className="br-error">
      <h2 className="br-error__title">{title}</h2>
      <p className="br-error__message">{message}</p>
      <Link href={backHref} className="br-error__back">
        ← Back to content request
      </Link>
      <style>{PAGE_STYLES}</style>
    </div>
  )
}

// ─── Styles ───────────────────────────────────────────────────────────────────

const PAGE_STYLES = `
  /* ── Breadcrumb ─────────────────────────────────────────────────────────── */
  .br-breadcrumb {
    display: flex;
    align-items: center;
    gap: 0.4rem;
    font-size: 0.78rem;
    color: #aaa;
    margin-bottom: 1.25rem;
    flex-wrap: wrap;
  }
  .br-breadcrumb__link {
    color: var(--shelly-color-accent, #0066cc);
    text-decoration: none;
  }
  .br-breadcrumb__link:hover { text-decoration: underline; }
  .br-breadcrumb__sep { color: #ccc; }
  .br-breadcrumb__current { color: #888; }

  /* ── Page header ─────────────────────────────────────────────────────────── */
  .br-header {
    margin-bottom: 1.75rem;
    display: flex;
    flex-direction: column;
    gap: 0.6rem;
  }
  .br-header__main { display: flex; flex-direction: column; gap: 0.2rem; }
  .br-title {
    margin: 0;
    font-size: 1.4rem;
    font-weight: 700;
    color: var(--shelly-color-primary, #1a1a2e);
  }
  .br-header__subtitle {
    margin: 0;
    font-size: 0.95rem;
    color: #555;
    font-style: italic;
  }
  .br-header__meta {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    flex-wrap: wrap;
    margin-top: 0.1rem;
  }
  .br-header__date {
    font-size: 0.72rem;
    color: #aaa;
    margin-left: auto;
  }

  /* ── Badges ──────────────────────────────────────────────────────────────── */
  .br-badge {
    display: inline-block;
    padding: 0.2rem 0.55rem;
    border-radius: 4px;
    font-size: 0.72rem;
    font-weight: 600;
    letter-spacing: 0.02em;
    border: 1px solid transparent;
    background: var(--shelly-color-surface, #eee);
    color: #555;
  }
  .br-badge--ready       { background: #e8f5e9; color: #2e7d32; }
  .br-badge--draft       { background: #fff3cd; color: #856404; }
  .br-badge--processing  { background: #e3f2fd; color: #1565c0; }

  /* ── Internal IDs ────────────────────────────────────────────────────────── */
  .br-header__ids { margin-top: 0.1rem; }
  .br-header__ids-toggle {
    font-size: 0.72rem;
    color: #aaa;
    cursor: pointer;
    user-select: none;
  }
  .br-ids-dl {
    display: flex;
    flex-direction: column;
    gap: 0.2rem;
    margin-top: 0.4rem;
    padding: 0.6rem 0.85rem;
    background: var(--shelly-color-surface, #f5f5f5);
    border-radius: 5px;
  }
  .br-ids-dl__row { display: flex; gap: 0.75rem; align-items: baseline; }
  .br-ids-dl__row dt {
    font-size: 0.7rem;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    color: #aaa;
    min-width: 120px;
    flex-shrink: 0;
  }
  .br-ids-dl__row dd {
    margin: 0;
    font-size: 0.72rem;
    color: #555;
    font-family: var(--shelly-font-mono, monospace);
    word-break: break-all;
  }

  /* ── Workflow hint ───────────────────────────────────────────────────────── */
  .br-workflow-hint {
    padding: 0.65rem 0.9rem;
    border-radius: 6px;
    background: #fff8e1;
    border: 1px solid #ffe082;
    font-size: 0.82rem;
    color: #5d4037;
    line-height: 1.5;
  }
  .br-workflow-hint__link {
    color: var(--shelly-color-accent, #0066cc);
    text-decoration: underline;
  }

  /* ── Error screen ────────────────────────────────────────────────────────── */
  .br-error {
    padding: 2rem;
    text-align: center;
    border-radius: 8px;
    background: var(--shelly-color-surface, #f5f5f5);
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.75rem;
  }
  .br-error__title { margin: 0; font-size: 1.1rem; }
  .br-error__message { margin: 0; font-size: 0.875rem; color: #666; }
  .br-error__back {
    font-size: 0.85rem;
    color: var(--shelly-color-accent, #0066cc);
    text-decoration: none;
  }
  .br-error__back:hover { text-decoration: underline; }
`
