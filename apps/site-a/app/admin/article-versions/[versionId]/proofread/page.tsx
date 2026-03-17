/**
 * app/admin/article-versions/[versionId]/proofread/page.tsx
 *
 * Phase 6 — GPT 2 Draft Review Page (version-ID route)
 *
 * React Server Component. Authenticated admin-only page.
 *
 * Route: /admin/article-versions/[versionId]/proofread
 *   [versionId] = UUID of the article_versions row.
 *
 * WHY THIS ROUTE SHAPE:
 *   Scoped to a specific version UUID so that:
 *     1. Editorial review is tied to the exact version being inspected.
 *     2. Future version history navigation can link directly to any version
 *        without assuming "latest" — e.g. /article-versions/[v1Id]/proofread
 *        vs /article-versions/[v2Id]/proofread.
 *     3. The detail page links to this page using the latest version ID, so
 *        editors always start from the most recent output when clicking "Review draft".
 *   The content-request-scoped /proofread route remains as an alternative
 *   entry point that always resolves to the latest version.
 *
 * WORKFLOW:
 *   queue → request detail → run GPT 2 → [Review draft] → this page → save → back to detail
 *
 * PAGE SECTIONS (in DraftReviewForm):
 *   § A  Article Metadata  — title, slug, excerpt
 *   § B  SEO               — seo_title, seo_description, seo_keywords
 *   § C  Featured Image Plan — read-only JSONB display
 *   § D  Structured Body   — block preview + JSON editor fallback
 *   § E  Editorial Notes   — version_notes
 *   § F  Save / Status     — save action, feedback, back link, next-step hints
 *
 * EXTENSION POINTS:
 *   - Approval: Mount an approval panel below DraftReviewForm (Phase 6 next step).
 *     It will call a `requestApproval({ versionId })` server action and display
 *     the approval_logs history for this version.
 *   - Layout Assignment: Mount a layout picker sourced from layout_mappings
 *     (see supabase/migrations/20260310124610_phase3_layout_mapping_and_slot_assignments.sql).
 *   - Preview: Add a preview link/button that uses packages/rendering to assemble
 *     a render payload. Do NOT duplicate rendering logic here.
 */

import Link from 'next/link'
import { redirect } from 'next/navigation'
import { requireAdminSession, AdminAuthError } from '@/lib/admin/require-admin-session'
import { fetchDraftForReview } from '@/lib/admin/draft-review'
import { DraftReviewForm } from './DraftReviewForm'
import { EditorialWorkflowHeader } from '../../../_components/EditorialWorkflowHeader'
import { AdminPageHeader } from '../../../_components/AdminPageHeader'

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
  params: Promise<{ versionId: string }>
}

export default async function DraftReviewPage({ params }: PageProps) {
  const { versionId } = await params

  // ── 1. Auth ────────────────────────────────────────────────────────────────
  try {
    await requireAdminSession()
  } catch (err) {
    if (err instanceof AdminAuthError) redirect('/admin/sign-in')
    throw err
  }

  // ── 2. Data ────────────────────────────────────────────────────────────────
  const result = await fetchDraftForReview(versionId)

  if (!result.ok) {
    return (
      <DraftReviewError
        title={result.notFound === false ? 'Not Ready' : 'Not Found'}
        message={result.error}
        backHref="/admin/content-requests"
      />
    )
  }

  const { data } = result
  const gpt2Complete = data.draftStatus === 'approved' || data.draftStatus === 'published'
  const completionByStep = {
    Request: true,
    'GPT1 Brief': true,
    'GPT2 Draft': gpt2Complete,
    'Layout & Assets': Boolean(data.layoutKeySnap),
  } as const
  const nextAction = data.layoutKeySnap
    ? {
        label: 'Open final preview',
        href: `/admin/article-versions/${data.versionId}/preview`,
      }
    : {
        label: 'Assign layout and assets',
        href: `/admin/article-versions/${data.versionId}/layout-assets`,
      }

  // ── 3. Render ──────────────────────────────────────────────────────────────
  return (
    <>
      <AdminPageHeader
        title="Draft Review"
        description={data.title}
        breadcrumbs={[
          { label: 'Admin', href: '/admin' },
          { label: 'Content Requests', href: '/admin/content-requests' },
          { label: data.contentRequestTitle, href: `/admin/content-requests/${data.contentRequestId}` },
          { label: `GPT2 Draft v${data.versionNumber}` },
        ]}
        primaryAction={{
          label: 'Layout & Assets',
          href: `/admin/article-versions/${data.versionId}/layout-assets`,
        }}
        secondaryActions={[
          {
            label: 'Final Preview',
            href: `/admin/article-versions/${data.versionId}/preview`,
          },
        ]}
        statusChips={[
          { label: `Version ${data.versionNumber}: ${data.versionStatus}`, tone: 'info' },
          {
            label: `Draft: ${data.draftStatus.replace('_', ' ')}`,
            tone: gpt2Complete ? 'success' : 'warning',
          },
          data.layoutKeySnap
            ? { label: `Layout: ${data.layoutKeySnap}`, tone: 'success' }
            : { label: 'Layout: unassigned', tone: 'warning' },
        ]}
      />

      {/* ── Additional context metadata ──────────────────────────────────── */}
      <div className="dr-header">
        <div className="dr-header__meta">
          <span className="dr-header__date">Version created {formatDateTime(data.createdAt)}</span>
        </div>

        {/* Internal IDs — visible for ops reference */}
        <details className="dr-header__ids">
          <summary className="dr-header__ids-toggle">Internal IDs</summary>
          <dl className="dr-ids-dl">
            <div className="dr-ids-dl__row">
              <dt>Version ID</dt>
              <dd><code>{data.versionId}</code></dd>
            </div>
            <div className="dr-ids-dl__row">
              <dt>Draft ID</dt>
              <dd><code>{data.draftId}</code></dd>
            </div>
            <div className="dr-ids-dl__row">
              <dt>Content Request ID</dt>
              <dd><code>{data.contentRequestId}</code></dd>
            </div>
          </dl>
        </details>

      </div>

      <EditorialWorkflowHeader
        currentStep="GPT2 Draft"
        completionByStep={completionByStep}
        nextAction={nextAction}
        metaChips={[
          { label: `Version: ${data.versionStatus}`, tone: 'info' },
          {
            label: `Draft: ${data.draftStatus.replace('_', ' ')}`,
            tone: gpt2Complete ? 'success' : 'warning',
          },
          data.layoutKeySnap
            ? { label: `Layout: ${data.layoutKeySnap}`, tone: 'success' }
            : { label: 'Layout: unassigned', tone: 'warning' },
        ]}
      />

      {/* ── Draft review form (client component) ─────────────────────────── */}
      <DraftReviewForm data={data} />

      {/*
       * APPROVAL PANEL ATTACHMENT POINT (Phase 6 next step):
       * Add an <ApprovalPanel versionId={data.versionId} ... /> component here.
       * It will call requestApproval({ versionId }) server action and display
       * the approval_logs history for this version.
       * Gate visibility on data.versionStatus === 'draft'.
       *
       * LAYOUT ASSIGNMENT ATTACHMENT POINT (Phase 6 / Phase 7):
       * Add a <LayoutPicker versionId={data.versionId} draftId={data.draftId} />
       * that reads from layout_mappings and lets the editor assign a template.
       * Reference: supabase/migrations/20260310124610_phase3_layout_mapping_and_slot_assignments.sql
       *
      * FINAL PREVIEW NOTE (Phase 6):
      * The final read-only preview route now lives at:
      * /admin/article-versions/[versionId]/preview
      * It invokes @shelly/rendering as the rendering source of truth.
       */}

      {/* ── Scoped page-level styles ──────────────────────────────────────── */}
      <style>{PAGE_STYLES}</style>
    </>
  )
}

// ─── Error screen ─────────────────────────────────────────────────────────────

function DraftReviewError({
  title,
  message,
  backHref,
}: {
  title: string
  message: string
  backHref: string
}) {
  return (
    <div className="dr-error">
      <h2 className="dr-error__title">{title}</h2>
      <p className="dr-error__message">{message}</p>
      <Link href={backHref} className="dr-error__back">
        ← Back to content requests
      </Link>
      <style>{PAGE_STYLES}</style>
    </div>
  )
}

// ─── Styles ───────────────────────────────────────────────────────────────────

const PAGE_STYLES = `
  /* ── Breadcrumb ─────────────────────────────────────────────────────────── */
  .dr-breadcrumb {
    display: flex;
    align-items: center;
    gap: 0.4rem;
    font-size: 0.78rem;
    color: #aaa;
    margin-bottom: 1.25rem;
    flex-wrap: wrap;
  }
  .dr-breadcrumb__link {
    color: var(--shelly-color-accent, #0066cc);
    text-decoration: none;
  }
  .dr-breadcrumb__link:hover { text-decoration: underline; }
  .dr-breadcrumb__sep { color: #ccc; }
  .dr-breadcrumb__current { color: #888; }

  /* ── Page header ─────────────────────────────────────────────────────────── */
  .dr-header {
    margin-bottom: 1.75rem;
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }
  .dr-header__main { display: flex; flex-direction: column; gap: 0.2rem; }
  .dr-title {
    margin: 0;
    font-size: 1.4rem;
    font-weight: 700;
    color: var(--shelly-color-primary, #1a1a2e);
  }
  .dr-header__subtitle {
    margin: 0;
    font-size: 0.95rem;
    color: #555;
    font-style: italic;
  }
  .dr-header__meta {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    flex-wrap: wrap;
    margin-top: 0.25rem;
  }
  .dr-header__date {
    font-size: 0.72rem;
    color: #aaa;
    margin-left: auto;
  }

  /* ── Badges ──────────────────────────────────────────────────────────────── */
  .dr-badge {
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
  .dr-badge--version-draft    { background: #fafafa; color: #555; border-color: #ddd; }
  .dr-badge--version-current  { background: #e8f5e9; color: #2e7d32; }
  .dr-badge--version-archived { background: #f5f5f5; color: #888; }
  .dr-badge--draft-ai_draft   { background: #e3f2fd; color: #1565c0; }
  .dr-badge--draft-in_review  { background: #fff3e0; color: #e65100; }
  .dr-badge--draft-approved   { background: #e8f5e9; color: #2e7d32; }
  .dr-badge--draft-rejected   { background: #fce4ec; color: #880e4f; }
  .dr-badge--draft-published  { background: #e0f7fa; color: #006064; }
  .dr-badge--layout           { background: #f3e5f5; color: #6a1b9a; }

  /* ── Internal IDs ────────────────────────────────────────────────────────── */
  .dr-header__ids { margin-top: 0.1rem; }
  .dr-header__ids-toggle {
    font-size: 0.72rem;
    color: #aaa;
    cursor: pointer;
    user-select: none;
  }
  .dr-ids-dl {
    display: flex;
    flex-direction: column;
    gap: 0.2rem;
    margin-top: 0.4rem;
    padding: 0.6rem 0.85rem;
    background: var(--shelly-color-surface, #f5f5f5);
    border-radius: 5px;
  }
  .dr-ids-dl__row { display: flex; gap: 0.75rem; align-items: baseline; }
  .dr-ids-dl__row dt {
    font-size: 0.7rem;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    color: #aaa;
    min-width: 120px;
    flex-shrink: 0;
  }
  .dr-ids-dl__row dd {
    margin: 0;
    font-size: 0.72rem;
    color: #555;
    font-family: var(--shelly-font-mono, monospace);
    word-break: break-all;
  }

  .dr-header__actions {
    margin-top: 0.4rem;
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
  }

  .dr-header__layout-link {
    display: inline-flex;
    align-items: center;
    padding: 0.35rem 0.7rem;
    border-radius: 5px;
    text-decoration: none;
    font-size: 0.8rem;
    font-weight: 600;
    border: 1px solid var(--shelly-color-accent, #0066cc);
    color: var(--shelly-color-accent, #0066cc);
    background: #fff;
  }

  .dr-header__layout-link:hover {
    background: rgba(0, 102, 204, 0.06);
  }

  /* ── Error screen ────────────────────────────────────────────────────────── */
  .dr-error {
    padding: 2rem;
    text-align: center;
    border-radius: 8px;
    background: var(--shelly-color-surface, #f5f5f5);
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.75rem;
  }
  .dr-error__title { margin: 0; font-size: 1.1rem; }
  .dr-error__message { margin: 0; font-size: 0.875rem; color: #666; }
  .dr-error__back {
    font-size: 0.85rem;
    color: var(--shelly-color-accent, #0066cc);
    text-decoration: none;
  }
  .dr-error__back:hover { text-decoration: underline; }
`
