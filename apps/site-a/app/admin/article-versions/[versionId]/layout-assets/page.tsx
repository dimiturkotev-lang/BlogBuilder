import Link from 'next/link'
import { redirect } from 'next/navigation'
import { AdminAuthError, requireAdminSession } from '@/lib/admin/require-admin-session'
import { fetchLayoutAssetsEditorData } from '@/lib/admin/layout-assets'
import { LayoutAssetsForm } from './LayoutAssetsForm'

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
      <nav className="la-breadcrumb" aria-label="Breadcrumb">
        <Link href="/admin/content-requests" className="la-breadcrumb__link">Content Requests</Link>
        <span className="la-breadcrumb__sep" aria-hidden>&gt;</span>
        <Link href={`/admin/content-requests/${data.contentRequestId}`} className="la-breadcrumb__link">
          {data.contentRequestTitle}
        </Link>
        <span className="la-breadcrumb__sep" aria-hidden>&gt;</span>
        <Link href={`/admin/article-versions/${data.versionId}/proofread`} className="la-breadcrumb__link">
          Draft Review
        </Link>
        <span className="la-breadcrumb__sep" aria-hidden>&gt;</span>
        <span className="la-breadcrumb__current">Layout and Assets</span>
      </nav>

      <header className="la-header">
        <h1 className="la-title">Layout and Asset Assignment</h1>
        <p className="la-meta">
          {data.title} | Version {data.versionNumber} ({data.versionStatus})
        </p>
        <div className="la-header__actions">
          <Link
            href="/admin/assets/upload"
            className="la-header__link"
          >
            Upload New Image
          </Link>
          <Link
            href={`/admin/article-versions/${data.versionId}/preview`}
            prefetch={false}
            className="la-header__link"
          >
            Open Final Preview
          </Link>
        </div>
      </header>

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
