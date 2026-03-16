/**
 * app/admin/content-requests/new/page.tsx
 *
 * Admin — New Writing Request
 *
 * React Server Component. Entry point for creating a new content request.
 * This is the canonical beginning of the Shelly editorial pipeline:
 *
 *   [New Request form] → content_requests + content_request_targets rows
 *     → redirect to /admin/content-requests/[id]
 *       → Run GPT 1 → Run GPT 2 → Review & Approve
 *
 * STRUCTURE:
 *   - Session check (redirect to /admin/sign-in if unauthenticated)
 *   - Site list fetch (for target site selector)
 *   - Page header + breadcrumb
 *   - <NewRequestForm> client component (handles form state + action call)
 *
 * PHASE 6 EXTENSION POINTS:
 *   - Add a "templates" panel for common request presets (e.g. evergreen guide,
 *     product review, news recap) that pre-populate the form fields.
 *   - Add a "duplicate from existing" mode: pass ?copyFrom=[id] to pre-fill
 *     fields from another content_requests row.
 *   - Add site-specific locale selector once multi-locale support is active.
 */

import Link from 'next/link'
import { redirect } from 'next/navigation'
import { requireAdminSession, AdminAuthError } from '@/lib/admin/require-admin-session'
import { fetchSelectableSites } from '@/lib/admin/sites'
import { NewRequestForm } from './_components/NewRequestForm'

export const dynamic = 'force-dynamic'

export default async function NewContentRequestPage() {
  // ── 1. Auth ────────────────────────────────────────────────────────────────
  try {
    await requireAdminSession()
  } catch (err) {
    if (err instanceof AdminAuthError) redirect('/admin/sign-in')
    throw err
  }

  // ── 2. Load selectable sites ───────────────────────────────────────────────
  const sitesResult = await fetchSelectableSites()

  // ── 3. Render ──────────────────────────────────────────────────────────────
  return (
    <>
      {/* Breadcrumb */}
      <nav className="new-req-breadcrumb" aria-label="Breadcrumb">
        <Link href="/admin/content-requests" className="new-req-breadcrumb__link">
          ← Content Requests
        </Link>
        <span className="new-req-breadcrumb__sep" aria-hidden="true">/</span>
        <span className="new-req-breadcrumb__current">New Writing Request</span>
      </nav>

      {/* Page header */}
      <div className="new-req-header">
        <h1 className="new-req-title">New Writing Request</h1>
        <p className="new-req-subtitle">
          Fill in the details below to create a new content request. After saving, you will be
          taken to the request detail page where you can run GPT 1 to generate the research brief.
        </p>
      </div>

      {/* Pipeline context callout */}
      <div className="new-req-pipeline-hint" role="note">
        <strong>Pipeline step 1 of 4:</strong> Create request →{' '}
        <span className="new-req-pipeline-hint__step">Run GPT 1</span> → Review brief →{' '}
        <span className="new-req-pipeline-hint__step">Run GPT 2</span> → Review draft
      </div>

      {/* Site load error — non-fatal: form still renders but shows no site options */}
      {!sitesResult.ok && (
        <div className="new-req-sites-warning" role="alert">
          <strong>Warning:</strong> Could not load target sites ({sitesResult.error}).
          You can still submit the form, but target site selection will be unavailable.
          Reload the page to try again.
        </div>
      )}

      {/* Form */}
      <NewRequestForm sites={sitesResult.ok ? sitesResult.sites : []} />

      <style>{`
        /* ── New request page styles ────────────────────────────────────── */

        .new-req-breadcrumb {
          display: flex;
          align-items: center;
          gap: 0.5rem;
          font-size: 0.85rem;
          margin-bottom: 1.25rem;
          color: #666;
        }

        .new-req-breadcrumb__link {
          color: var(--shelly-color-primary, #1a1a2e);
          text-decoration: none;
        }

        .new-req-breadcrumb__link:hover {
          text-decoration: underline;
        }

        .new-req-breadcrumb__sep {
          color: #bbb;
        }

        .new-req-header {
          margin-bottom: 1.25rem;
        }

        .new-req-title {
          margin: 0 0 0.4rem;
          font-size: 1.5rem;
          font-weight: 700;
          color: var(--shelly-color-primary, #1a1a2e);
        }

        .new-req-subtitle {
          margin: 0;
          font-size: 0.9rem;
          color: #555;
          line-height: 1.5;
          max-width: 680px;
        }

        .new-req-pipeline-hint {
          display: inline-flex;
          gap: 0.25rem;
          flex-wrap: wrap;
          align-items: center;
          padding: 0.5rem 0.875rem;
          background: #eef4ff;
          border: 1px solid #bcd;
          border-radius: 6px;
          font-size: 0.8rem;
          color: #334;
          margin-bottom: 1.75rem;
        }

        .new-req-pipeline-hint__step {
          color: #888;
          font-style: italic;
        }

        .new-req-sites-warning {
          padding: 0.75rem 1rem;
          background: #fffbe6;
          border: 1px solid #f0c040;
          border-radius: 6px;
          font-size: 0.875rem;
          color: #7a5a00;
          margin-bottom: 1.5rem;
          max-width: 680px;
        }
      `}</style>
    </>
  )
}
