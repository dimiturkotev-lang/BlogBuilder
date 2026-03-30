import Link from 'next/link'
import { redirect } from 'next/navigation'
import { ArticleRenderer } from '@shelly/rendering'
import { AdminAuthError, requireAdminSession } from '@/lib/admin/require-admin-session'
import { fetchFinalPreviewData } from '@/lib/admin/final-preview'
import { FinalApprovalPanel } from './FinalApprovalPanel'
import { AdminPageHeader } from '../../../_components/AdminPageHeader'
import { AdminCard } from '../../../_components/AdminCard'
import { PageActionBar, PageActionLink } from '../../../_components/PageActionBar'
import { AdminContextSubnav } from '../../../_components/AdminContextSubnav'

export const dynamic = 'force-dynamic'

interface PageProps {
  params: Promise<{ versionId: string }>
}

/**
 * Final editorial preview page.
 * Uses @shelly/rendering ArticleRenderer so this page mirrors production
 * rendering behavior (layout, slots, blocks, and asset fallbacks) exactly.
 */
export default async function FinalPreviewPage({ params }: PageProps) {
  const { versionId } = await params

  try {
    await requireAdminSession()
  } catch (error) {
    if (error instanceof AdminAuthError) redirect('/admin/sign-in')
    throw error
  }

  const result = await fetchFinalPreviewData(versionId)
  if (!result.ok) {
    return (
      <div className="fp-error">
        <h1>{result.notFound ? 'Version not found' : 'Unable to load preview'}</h1>
        <p>{result.error}</p>
        <Link href="/admin/content-requests" className="fp-link">Back to content requests</Link>
        <style>{PAGE_STYLES}</style>
      </div>
    )
  }

  const { context, payload, issues } = result

  return (
    <>
      <AdminPageHeader
        title="Final Read-Only Preview"
        description={
          'This page renders the selected layout and assigned slot assets via shared rendering, while GPT2 draft review focuses on editable block content.'
        }
        breadcrumbs={[
          { label: 'Admin', href: '/admin' },
          { label: 'Content Requests', href: '/admin/content-requests' },
          { label: context.contentRequestTitle, href: `/admin/content-requests/${context.contentRequestId}` },
          { label: 'GPT2 Draft', href: `/admin/article-versions/${context.versionId}/proofread` },
          { label: 'Layout & Assets', href: `/admin/article-versions/${context.versionId}/layout-assets` },
          { label: 'Preview' },
        ]}
        primaryAction={{
          label: 'Open Layout & Assets',
          href: `/admin/article-versions/${context.versionId}/layout-assets`,
        }}
        secondaryActions={[
          {
            label: 'Back to Draft Review',
            href: `/admin/article-versions/${context.versionId}/proofread`,
          },
        ]}
        statusChips={[
          { label: `Version ${context.versionNumber}: ${context.versionStatus}`, tone: 'info' },
          { label: `Draft: ${context.draftStatus.replace('_', ' ')}`, tone: 'info' },
          context.finalApprovalStatus
            ? { label: `Approval: ${context.finalApprovalStatus.replace('_', ' ')}`, tone: 'success' }
            : { label: 'Approval: pending', tone: 'warning' },
        ]}
      />

      <AdminContextSubnav
        ariaLabel="Editorial workflow navigation"
        items={[
          { label: 'Queue', href: '/admin/content-requests', match: 'exact' },
          { label: 'Request Overview', href: `/admin/content-requests/${context.contentRequestId}`, match: 'exact' },
          { label: 'GPT1 Brief', href: `/admin/content-requests/${context.contentRequestId}/brief`, match: 'prefix' },
          { label: 'GPT2 Draft', href: `/admin/article-versions/${context.versionId}/proofread`, match: 'prefix' },
          { label: 'Layout & Assets', href: `/admin/article-versions/${context.versionId}/layout-assets`, match: 'prefix' },
          { label: 'Translations', href: `/admin/article-versions/${context.versionId}/translate`, match: 'prefix' },
          { label: 'Preview', href: `/admin/article-versions/${context.versionId}/preview`, match: 'prefix' },
        ]}
      />

      {issues.length > 0 && (
        <AdminCard title="Preview inputs are incomplete" tone="warning">
          <h2>Preview inputs are incomplete</h2>
          <p>
            Review these warnings while validating the live layout output below.
            The preview remains read-only.
          </p>
          <ul>
            {issues.map((issue, idx) => (
              <li key={`${issue.issueType}-${issue.slotKey ?? 'none'}-${idx}`}>
                <strong>{issue.issueType}</strong>: {issue.issueMessage}
              </li>
            ))}
          </ul>

          <PageActionBar
            primary={<PageActionLink href={`/admin/article-versions/${context.versionId}/layout-assets`} label="Open Layout & Assets" tone="primary" />}
            secondary={[
              <PageActionLink
                key="draft"
                href={`/admin/article-versions/${context.versionId}/proofread`}
                label="Back to Draft Review"
                tone="ghost"
              />,
            ]}
          />
        </AdminCard>
      )}

      {payload ? (
        <section className="fp-rendered">
          {/* @shelly/rendering consumes payload.slots assignments (including slot assets) here. */}
          <ArticleRenderer payload={payload} />
        </section>
      ) : (
        <AdminCard title="Preview unavailable" tone="warning">
          <p>The draft exists, but preview inputs are incomplete.</p>
        </AdminCard>
      )}

      <FinalApprovalPanel
        versionId={context.versionId}
        draftStatus={context.draftStatus}
        finalApprovalStatus={context.finalApprovalStatus}
        finalApprovalAt={context.finalApprovalAt}
        finalApprovalNotes={context.finalApprovalNotes}
        publishJobId={context.publishJobId}
        publishJobStatus={context.publishJobStatus}
        publishJobCreatedAt={context.publishJobCreatedAt}
      />

      <style>{PAGE_STYLES}</style>
    </>
  )
}

const PAGE_STYLES = `
  .fp-breadcrumb {
    display: flex;
    flex-wrap: wrap;
    gap: 0.35rem;
    align-items: center;
    margin-bottom: 1rem;
    font-size: 0.8rem;
    color: #8a8a8a;
  }

  .fp-link {
    color: var(--shelly-color-accent, #0066cc);
    text-decoration: none;
  }

  .fp-link:hover { text-decoration: underline; }

  .fp-sep { color: #b5b5b5; }
  .fp-current { color: #666; }

  .fp-header {
    margin-bottom: 1rem;
    display: flex;
    flex-direction: column;
    gap: 0.35rem;
  }

  .fp-title {
    margin: 0;
    font-size: 1.45rem;
    color: var(--shelly-color-primary, #1a1a2e);
  }

  .fp-meta {
    margin: 0;
    color: #555;
    font-size: 0.9rem;
  }

  .fp-note {
    margin: 0;
    color: #6b6b6b;
    font-size: 0.84rem;
    font-style: italic;
  }

  .fp-issues {
    border: 1px solid #efcfb6;
    background: #fff9f2;
    border-radius: 8px;
    padding: 1rem;
    display: flex;
    flex-direction: column;
    gap: 0.6rem;
  }

  .fp-issues h2 {
    margin: 0;
    font-size: 1rem;
    color: #7a3f04;
  }

  .fp-issues p {
    margin: 0;
    color: #7a4a1f;
    font-size: 0.9rem;
  }

  .fp-issues ul {
    margin: 0;
    padding-left: 1.2rem;
    display: flex;
    flex-direction: column;
    gap: 0.3rem;
    color: #623f1e;
    font-size: 0.88rem;
  }

  .fp-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.55rem;
  }

  .fp-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    border-radius: 6px;
    padding: 0.5rem 0.85rem;
    font-size: 0.85rem;
    font-weight: 600;
    text-decoration: none;
    border: 1px solid transparent;
  }

  .fp-btn--primary {
    background: #1f5d78;
    border-color: #1f5d78;
    color: #fff;
  }

  .fp-btn--ghost {
    background: #fff;
    border-color: #1f5d78;
    color: #1f5d78;
  }

  .fp-rendered {
    border: 1px solid var(--shelly-color-border, #e0e0e0);
    border-radius: 8px;
    background: #fff;
    padding: 1rem;
    margin-bottom: 1rem;
  }

  .fp-approval {
    border: 1px solid #c8d2df;
    background: #f7fafc;
    border-radius: 8px;
    padding: 1rem;
    display: flex;
    flex-direction: column;
    gap: 0.65rem;
  }

  .fp-approval h2 {
    margin: 0;
    font-size: 1rem;
    color: #1b2f41;
  }

  .fp-approval p {
    margin: 0;
    color: #365062;
    font-size: 0.88rem;
  }

  .fp-approval__status-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(190px, 1fr));
    gap: 0.65rem;
  }

  .fp-approval__status-grid > div {
    background: #fff;
    border: 1px solid #dde5ec;
    border-radius: 6px;
    padding: 0.45rem 0.6rem;
    display: flex;
    flex-direction: column;
    gap: 0.2rem;
  }

  .fp-approval__label {
    font-size: 0.73rem;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    font-weight: 700;
    color: #6c7f8e;
  }

  .fp-approval__value {
    font-size: 0.85rem;
    color: #1f3342;
  }

  .fp-approval__value > .admin-status-badge {
    font-size: 0.68rem;
  }

  .fp-approval__code {
    font-size: 0.75rem;
    color: #2f4f62;
    background: #eef3f8;
    border-radius: 4px;
    padding: 0.1rem 0.3rem;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .fp-approval__previous-note {
    background: #fff;
    border: 1px solid #dde5ec;
    border-radius: 6px;
    padding: 0.5rem;
  }

  .fp-approval__notes {
    min-height: 90px;
    border: 1px solid #bdd0df;
    border-radius: 6px;
    padding: 0.55rem 0.65rem;
    font: inherit;
    color: #1f3342;
    resize: vertical;
    background: #fff;
  }

  .fp-approval__actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.55rem;
  }

  .fp-btn--approve {
    background: #1e6a5c;
    border-color: #1e6a5c;
    color: #fff;
  }

  .fp-btn--revise {
    background: #fff;
    border-color: #a26407;
    color: #a26407;
  }

  .fp-btn--reject {
    background: #fff;
    border-color: #a12f2f;
    color: #a12f2f;
  }

  .fp-approval__message {
    margin: 0;
    border-radius: 6px;
    padding: 0.55rem 0.65rem;
    font-size: 0.84rem;
  }

  .fp-approval__message--ok {
    background: #e8f5ee;
    border: 1px solid #b5dbc5;
    color: #22593f;
  }

  .fp-approval__message--error {
    background: #fdeeee;
    border: 1px solid #f0caca;
    color: #7d2f2f;
  }

  .fp-error {
    border: 1px solid #e3c6c6;
    border-radius: 8px;
    background: #fff8f8;
    padding: 1rem;
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }

  .fp-error h1 {
    margin: 0;
    font-size: 1.05rem;
    color: #8a1f1f;
  }

  .fp-error p {
    margin: 0;
    color: #6f2f2f;
    font-size: 0.9rem;
  }
`
