/**
 * app/admin/article-versions/[versionId]/translate/page.tsx
 *
 * Phase 10 — Translation Editor Page
 *
 * React Server Component. Authenticated admin-only page.
 *
 * Route: /admin/article-versions/[versionId]/translate
 *
 * Loads the source article version and any existing translation for the
 * target locale, then renders a plain-text translation form.
 */

import Link from 'next/link'
import { redirect } from 'next/navigation'
import { requireAdminSession, AdminAuthError } from '@/lib/admin/require-admin-session'
import { fetchTranslationPageData } from '@/lib/admin/translation'
import { TranslationForm } from './TranslationForm'
import { AdminPageHeader } from '../../../_components/AdminPageHeader'
import { AdminCard } from '../../../_components/AdminCard'
import { StatusBadge } from '../../../_components/StatusBadge'
import { AdminContextSubnav } from '../../../_components/AdminContextSubnav'
import { EditorialWorkflowHeader } from '../../../_components/EditorialWorkflowHeader'

// ─── Route config ─────────────────────────────────────────────────────────────

export const dynamic = 'force-dynamic'

// ─── Page ─────────────────────────────────────────────────────────────────────

interface PageProps {
  params: Promise<{ versionId: string }>
}

export default async function TranslationPage({ params }: PageProps) {
  const { versionId } = await params

  // ── 1. Auth ────────────────────────────────────────────────────────────────
  try {
    await requireAdminSession()
  } catch (err) {
    if (err instanceof AdminAuthError) redirect('/admin/sign-in')
    throw err
  }

  // ── 2. Data ────────────────────────────────────────────────────────────────
  const result = await fetchTranslationPageData(versionId)

  if (!result.ok) {
    return (
      <div className="tr-error">
        <h2 className="tr-error__title">{result.notFound ? 'Not Found' : 'Unable to Load'}</h2>
        <p className="tr-error__message">{result.error}</p>
        <Link href="/admin/content-requests" className="tr-error__back">
          Back to content requests
        </Link>
        <style>{PAGE_STYLES}</style>
      </div>
    )
  }

  const { data } = result

  // ── 3. Render ──────────────────────────────────────────────────────────────
  return (
    <>
      <AdminPageHeader
        title={`Translate to ${data.targetLocale.toUpperCase()}`}
        description={data.source.title}
        breadcrumbs={[
          { label: 'Admin', href: '/admin' },
          { label: 'Content Requests', href: '/admin/content-requests' },
          { label: data.contentRequestTitle, href: `/admin/content-requests/${data.contentRequestId}` },
          { label: `v${data.versionNumber}`, href: `/admin/article-versions/${data.versionId}/proofread` },
          { label: `Translate (${data.targetLocale})` },
        ]}
        primaryAction={{
          label: 'Back to Draft Review',
          href: `/admin/article-versions/${data.versionId}/proofread`,
        }}
        statusChips={[
          { label: `Version ${data.versionNumber}: ${data.versionStatus}`, tone: 'info' },
          { label: `Draft: ${data.draftStatus.replace('_', ' ')}`, tone: 'info' },
          data.translation
            ? { label: `Translation: ${data.translation.translationStatus}`, tone: data.translation.translationStatus === 'approved' ? 'success' : 'warning' }
            : { label: 'Translation: not started', tone: 'warning' },
        ]}
      />

      <AdminContextSubnav
        ariaLabel="Editorial workflow navigation"
        items={[
          { label: 'Queue', href: '/admin/content-requests', match: 'exact' },
          { label: 'Request Overview', href: `/admin/content-requests/${data.contentRequestId}`, match: 'exact' },
          { label: 'GPT1 Brief', href: `/admin/content-requests/${data.contentRequestId}/brief`, match: 'prefix' },
          { label: 'GPT2 Draft', href: `/admin/article-versions/${data.versionId}/proofread`, match: 'prefix' },
          { label: 'Layout & Assets', href: `/admin/article-versions/${data.versionId}/layout-assets`, match: 'prefix' },
          { label: 'Translations', href: `/admin/article-versions/${data.versionId}/translate`, match: 'prefix' },
          { label: 'Preview', href: `/admin/article-versions/${data.versionId}/preview`, match: 'prefix' },
        ]}
      />

      <EditorialWorkflowHeader
        currentStep="Translation"
        completionByStep={{
          Request: true,
          'GPT1 Brief': true,
          'GPT2 Draft': true,
          Translation: Boolean(data.translation),
        }}
        nextAction={data.translation
          ? {
              label: 'Assign layout and assets',
              href: `/admin/article-versions/${data.versionId}/layout-assets`,
            }
          : {
              label: 'Translate the article',
              actionTarget: 'Use the form below or the AI Translate button.',
            }
        }
        metaChips={[
          { label: `Version: ${data.versionStatus}`, tone: 'info' },
          data.translation
            ? { label: `Translation: ${data.translation.translationStatus}`, tone: data.translation.translationStatus === 'approved' ? 'success' : 'warning' }
            : { label: 'Translation: not started', tone: 'warning' },
        ]}
      />

      <AdminCard title="Translation Context">
        <div className="tr-context">
          <StatusBadge status={data.versionStatus} label={`Source version: ${data.versionStatus}`} />
          <StatusBadge
            status={data.translation?.translationStatus ?? 'pending'}
            label={`Translation: ${data.translation?.translationStatus ?? 'not started'}`}
          />
          <span className="tr-context__locale">Target locale: <strong>{data.targetLocale}</strong></span>
        </div>
      </AdminCard>

      <TranslationForm data={data} />

      <style>{PAGE_STYLES}</style>
    </>
  )
}

// ─── Styles ───────────────────────────────────────────────────────────────────

const PAGE_STYLES = `
  .tr-error {
    padding: 2rem;
    text-align: center;
    border-radius: 8px;
    background: var(--shelly-color-surface, #f5f5f5);
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.75rem;
  }
  .tr-error__title { margin: 0; font-size: 1.1rem; }
  .tr-error__message { margin: 0; font-size: 0.875rem; color: #666; }
  .tr-error__back {
    font-size: 0.85rem;
    color: var(--shelly-color-accent, #0066cc);
    text-decoration: none;
  }
  .tr-error__back:hover { text-decoration: underline; }

  .tr-context {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    flex-wrap: wrap;
  }
  .tr-context__locale {
    font-size: 0.8rem;
    color: #555;
    margin-left: auto;
  }
`
