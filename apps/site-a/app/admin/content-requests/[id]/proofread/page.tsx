/**
 * app/admin/content-requests/[id]/proofread/page.tsx
 *
 * Phase 6 — Proofreading Editor
 *
 * React Server Component. Authenticated admin-only page.
 *
 * Route: /admin/content-requests/[id]/proofread
 *   [id] = UUID of the content_requests row.
 *
 * WHY THIS ROUTE SHAPE:
 *   The proofread page is scoped to a content request (not directly to a
 *   version ID) because:
 *     1. Editors reach it from the content request detail page.
 *     2. We always want the latest version without requiring the URL to be
 *        updated every time GPT 2 is re-run.
 *     3. The content request is the stable parent — its ID never changes.
 *   When version history navigation is added (Phase 7+), a separate route
 *   /admin/content-requests/[id]/versions/[versionId]/proofread can be added
 *   for reviewing a specific historical version. The current URL stays stable.
 *
 * PAGE SECTIONS (defined in ProofreadForm client component):
 *   § A  Article Metadata — title, slug, excerpt
 *   § B  SEO              — seo_title, seo_description, seo_keywords
 *   § C  Structured Body  — read-only block preview + JSON textarea fallback
 *   § D  Editorial Notes  — version_notes
 *   § E  Save / Status    — save button, feedback, next-step hints
 *
 * EXTENSION POINTS:
 *   - § 6 (Approval): Add an approval panel below the ProofreadForm once
 *     requestApproval server action and approval_logs query are wired.
 *   - § 7 (Layout Assignment): Add a layout picker panel sourced from the
 *     layout_mappings table (see phase3 layout mapping migrations).
 *   - Preview: Add a preview link in § E of ProofreadForm that uses
 *     packages/rendering to assemble a preview payload. Do not duplicate
 *     rendering logic here.
 */

import Link from 'next/link'
import { requireAdminSession, AdminAuthError } from '@/lib/admin/require-admin-session'
import { fetchVersionForProofread } from '@/lib/admin/version-proofread'
import { ProofreadForm } from './ProofreadForm'

// ─── Route config ─────────────────────────────────────────────────────────────

export const dynamic = 'force-dynamic'

// ─── Formatting helpers ───────────────────────────────────────────────────────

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

export default async function ProofreadPage({ params }: PageProps) {
  const { id } = await params

  // ── 1. Auth ────────────────────────────────────────────────────────────────
  try {
    await requireAdminSession()
  } catch (err) {
    const message = err instanceof AdminAuthError ? err.message : 'Authentication failed.'
    return <ProofreadError title="Access Denied" message={message} backHref={`/admin/content-requests/${id}`} />
  }

  // ── 2. Data ────────────────────────────────────────────────────────────────
  const result = await fetchVersionForProofread(id)

  if (!result.ok) {
    return (
      <ProofreadError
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
      <nav className="pe-breadcrumb" aria-label="Breadcrumb">
        <Link href="/admin/content-requests" className="pe-breadcrumb__link">
          Content Requests
        </Link>
        <span className="pe-breadcrumb__sep" aria-hidden>›</span>
        <Link href={`/admin/content-requests/${id}`} className="pe-breadcrumb__link">
          {data.contentRequestTitle}
        </Link>
        <span className="pe-breadcrumb__sep" aria-hidden>›</span>
        <span className="pe-breadcrumb__current">Proofread</span>
      </nav>

      {/* ── Page header ──────────────────────────────────────────────────── */}
      <div className="pe-header">
        <div className="pe-header__main">
          <h1 className="pe-title">Proofreading Editor</h1>
          <p className="pe-header__subtitle">{data.title}</p>
        </div>

        {/* Version & status badges */}
        <div className="pe-header__meta">
          <span className={`pe-badge pe-badge--version-${data.versionStatus}`}>
            Version {data.versionNumber} · {data.versionStatus}
          </span>
          <span className={`pe-badge pe-badge--draft-${data.draftStatus}`}>
            Draft: {data.draftStatus}
          </span>
          <span className="pe-header__date">
            Version created {formatDateTime(data.createdAt)}
          </span>
        </div>

        {/* Internal IDs — visible for ops reference */}
        <details className="pe-header__ids">
          <summary className="pe-header__ids-toggle">Internal IDs</summary>
          <dl className="pe-ids-dl">
            <div className="pe-ids-dl__row">
              <dt>Version ID</dt>
              <dd><code>{data.versionId}</code></dd>
            </div>
            <div className="pe-ids-dl__row">
              <dt>Draft ID</dt>
              <dd><code>{data.draftId}</code></dd>
            </div>
            <div className="pe-ids-dl__row">
              <dt>Content Request ID</dt>
              <dd><code>{data.contentRequestId}</code></dd>
            </div>
          </dl>
        </details>
      </div>

      {/* ── Proofreading form (client component) ─────────────────────────── */}
      <ProofreadForm data={data} />

      {/*
       * APPROVAL PANEL ATTACHMENT POINT (Phase 6 next step):
       * Add an <ApprovalPanel versionId={data.versionId} ... /> server component
       * or client component here. It will call the requestApproval action and
       * display the approval_logs history for this version.
       *
       * LAYOUT ASSIGNMENT ATTACHMENT POINT (Phase 6 / Phase 7):
       * Add a <LayoutPicker versionId={data.versionId} ... /> component here
       * that reads layout_mappings and lets the editor assign a template.
       * Reference: supabase/migrations/20260310124610_phase3_layout_mapping_and_slot_assignments.sql
       */}

      {/* ── Scoped page-level styles ──────────────────────────────────────── */}
      <style>{PAGE_STYLES}</style>
    </>
  )
}

// ─── Error screen ─────────────────────────────────────────────────────────────

function ProofreadError({
  title,
  message,
  backHref,
}: {
  title: string
  message: string
  backHref: string
}) {
  return (
    <div className="pe-error">
      <h2 className="pe-error__title">{title}</h2>
      <p className="pe-error__message">{message}</p>
      <Link href={backHref} className="pe-error__back">
        ← Back to content request
      </Link>
      <style>{PAGE_STYLES}</style>
    </div>
  )
}

// ─── Styles ───────────────────────────────────────────────────────────────────

const PAGE_STYLES = `
  /* ── Breadcrumb ─────────────────────────────────────────────────────── */
  .pe-breadcrumb {
    display: flex;
    align-items: center;
    gap: 0.4rem;
    font-size: 0.78rem;
    color: #aaa;
    margin-bottom: 1.25rem;
    flex-wrap: wrap;
  }
  .pe-breadcrumb__link {
    color: var(--shelly-color-accent, #0066cc);
    text-decoration: none;
  }
  .pe-breadcrumb__link:hover { text-decoration: underline; }
  .pe-breadcrumb__sep { color: #ccc; }
  .pe-breadcrumb__current { color: #888; }

  /* ── Page header ─────────────────────────────────────────────────────── */
  .pe-header {
    margin-bottom: 1.75rem;
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }
  .pe-header__main { display: flex; flex-direction: column; gap: 0.2rem; }
  .pe-title {
    margin: 0;
    font-size: 1.4rem;
    font-weight: 700;
    color: var(--shelly-color-primary, #1a1a2e);
  }
  .pe-header__subtitle {
    margin: 0;
    font-size: 0.95rem;
    color: #555;
    font-style: italic;
  }
  .pe-header__meta {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    flex-wrap: wrap;
    margin-top: 0.25rem;
  }
  .pe-header__date {
    font-size: 0.72rem;
    color: #aaa;
    margin-left: auto;
  }

  /* ── Badges ──────────────────────────────────────────────────────────── */
  .pe-badge {
    display: inline-block;
    padding: 0.2rem 0.55rem;
    border-radius: 4px;
    font-size: 0.72rem;
    font-weight: 600;
    letter-spacing: 0.02em;
    border: 1px solid transparent;
  }
  .pe-badge--version-draft    { background: #fafafa; color: #555; border-color: #ddd; }
  .pe-badge--version-current  { background: #e8f5e9; color: #2e7d32; }
  .pe-badge--version-archived { background: #f5f5f5; color: #888; }
  .pe-badge--draft-ai_draft   { background: #e3f2fd; color: #1565c0; }
  .pe-badge--draft-in_review  { background: #fff3e0; color: #e65100; }
  .pe-badge--draft-approved   { background: #e8f5e9; color: #2e7d32; }
  .pe-badge--draft-rejected   { background: #fce4ec; color: #880e4f; }
  .pe-badge--draft-published  { background: #e0f7fa; color: #006064; }

  /* ── Internal IDs collapsible ────────────────────────────────────────── */
  .pe-header__ids {
    margin-top: 0.25rem;
  }
  .pe-header__ids-toggle {
    font-size: 0.72rem;
    color: #aaa;
    cursor: pointer;
    user-select: none;
  }
  .pe-ids-dl {
    display: flex;
    flex-direction: column;
    gap: 0.2rem;
    margin-top: 0.5rem;
    padding: 0.6rem 0.85rem;
    background: var(--shelly-color-surface, #f5f5f5);
    border-radius: 5px;
  }
  .pe-ids-dl__row { display: flex; gap: 0.75rem; align-items: baseline; }
  .pe-ids-dl__row dt {
    font-size: 0.7rem;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    color: #aaa;
    min-width: 120px;
    flex-shrink: 0;
  }
  .pe-ids-dl__row dd {
    margin: 0;
    font-size: 0.72rem;
    color: #555;
    font-family: var(--shelly-font-mono, monospace);
    word-break: break-all;
  }

  /* ── Error screen ────────────────────────────────────────────────────── */
  .pe-error {
    padding: 2rem;
    text-align: center;
    border-radius: 8px;
    background: var(--shelly-color-surface, #f5f5f5);
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.75rem;
  }
  .pe-error__title { margin: 0; font-size: 1.1rem; }
  .pe-error__message { margin: 0; font-size: 0.875rem; color: #666; }
  .pe-error__back {
    font-size: 0.85rem;
    color: var(--shelly-color-accent, #0066cc);
    text-decoration: none;
  }
  .pe-error__back:hover { text-decoration: underline; }
`
