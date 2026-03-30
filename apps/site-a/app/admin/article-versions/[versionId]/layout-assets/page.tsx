import Link from 'next/link'
import { redirect } from 'next/navigation'
import { AdminAuthError, requireAdminSession } from '@/lib/admin/require-admin-session'
import { fetchLayoutAssetsEditorData } from '@/lib/admin/layout-assets'
import { LayoutAssetsForm } from './LayoutAssetsForm'
import { AdminPageHeader } from '../../../_components/AdminPageHeader'
import { AdminContextSubnav } from '../../../_components/AdminContextSubnav'

export const dynamic = 'force-dynamic'

interface PageProps {
  params: Promise<{ versionId: string }>
}

export default async function LayoutAssetsPage({ params }: PageProps) {
  const { versionId } = await params

  try {
    await requireAdminSession()
  } catch (error) {
    if (error instanceof AdminAuthError) redirect('/admin/sign-in')
    throw error
  }

  const result = await fetchLayoutAssetsEditorData(versionId)
  if (!result.ok) {
    return (
      <div className="la-page-error">
        <h1>{result.notFound ? 'Version not found' : 'Unable to load layout editor'}</h1>
        <p>{result.error}</p>
        <Link href="/admin/content-requests">Back to content requests</Link>
      </div>
    )
  }

  const { data } = result

  return (
    <>
      <AdminPageHeader
        title="Layout and Asset Assignment"
        description={`${data.title} | Version ${data.versionNumber} (${data.versionStatus})`}
        breadcrumbs={[
          { label: 'Admin', href: '/admin' },
          { label: 'Content Requests', href: '/admin/content-requests' },
          { label: data.contentRequestTitle, href: `/admin/content-requests/${data.contentRequestId}` },
          { label: 'GPT2 Draft', href: `/admin/article-versions/${data.versionId}/proofread` },
          { label: 'Layout & Assets' },
        ]}
        primaryAction={{
          label: 'Open Final Preview',
          href: `/admin/article-versions/${data.versionId}/preview`,
        }}
        secondaryActions={[
          { label: 'Upload New Image', href: '/admin/assets/upload' },
        ]}
        statusChips={[
          { label: `Version ${data.versionNumber}: ${data.versionStatus}`, tone: 'info' },
          data.currentLayoutKey
            ? { label: `Layout: ${data.currentLayoutKey}`, tone: 'success' }
            : { label: 'Layout: unassigned', tone: 'warning' },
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

      {/*
       * Preview integration attachment point:
       * The next phase connects this saved configuration to the shared
       * packages/rendering preview payload assembler.
       */}
      <LayoutAssetsForm data={data} />

      <style>{`
        .la-breadcrumb {
          display: flex;
          flex-wrap: wrap;
          align-items: center;
          gap: 0.35rem;
          margin-bottom: 1rem;
          font-size: 0.8rem;
          color: #8a8a8a;
        }

        .la-breadcrumb__link {
          color: var(--shelly-color-accent, #0066cc);
          text-decoration: none;
        }

        .la-breadcrumb__link:hover {
          text-decoration: underline;
        }

        .la-breadcrumb__current {
          color: #666;
        }

        .la-header {
          margin-bottom: 1rem;
          display: flex;
          flex-direction: column;
          gap: 0.25rem;
        }

        .la-title {
          margin: 0;
          font-size: 1.35rem;
          font-weight: 700;
          color: var(--shelly-color-primary, #1a1a2e);
        }

        .la-meta {
          margin: 0;
          color: #666;
          font-size: 0.9rem;
        }

        .la-header__actions {
          margin-top: 0.35rem;
          display: flex;
          flex-wrap: wrap;
          gap: 0.5rem;
        }

        .la-header__link {
          display: inline-flex;
          align-items: center;
          text-decoration: none;
          border-radius: 6px;
          border: 1px solid var(--shelly-color-accent, #0066cc);
          color: var(--shelly-color-accent, #0066cc);
          background: #fff;
          font-size: 0.8rem;
          font-weight: 600;
          padding: 0.35rem 0.7rem;
        }

        .la-header__link:hover {
          background: rgba(0, 102, 204, 0.06);
        }

        .la-page-error {
          border: 1px solid #e3c6c6;
          border-radius: 8px;
          background: #fff8f8;
          padding: 1rem;
          display: flex;
          flex-direction: column;
          gap: 0.5rem;
        }

        .la-page-error h1 {
          margin: 0;
          font-size: 1.05rem;
          color: #8a1f1f;
        }

        .la-page-error p {
          margin: 0;
          color: #6f2f2f;
          font-size: 0.9rem;
        }

        .la-page-error a {
          color: var(--shelly-color-accent, #0066cc);
          text-decoration: none;
          font-size: 0.88rem;
        }

        .la-page-error a:hover {
          text-decoration: underline;
        }
      `}</style>
    </>
  )
}
