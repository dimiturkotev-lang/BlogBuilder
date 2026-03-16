import Link from 'next/link'
import { redirect } from 'next/navigation'
import { AdminAuthError, requireAdminSession } from '@/lib/admin/require-admin-session'
import { fetchSelectableSites } from '@/lib/admin/sites'
import { UploadImageAssetForm } from './UploadImageAssetForm'

export const dynamic = 'force-dynamic'

export default async function AdminAssetUploadPage() {
  try {
    await requireAdminSession()
  } catch (error) {
    if (error instanceof AdminAuthError) redirect('/admin/sign-in')
    throw error
  }

  const sitesResult = await fetchSelectableSites()

  return (
    <>
      <nav className="au-breadcrumb" aria-label="Breadcrumb">
        <Link href="/admin/content-requests" className="au-breadcrumb__link">Content Requests</Link>
        <span className="au-breadcrumb__sep" aria-hidden>&gt;</span>
        <span className="au-breadcrumb__current">Asset Upload</span>
      </nav>

      <header className="au-header">
        <h1 className="au-title">Upload Editorial Image Assets</h1>
        <p className="au-meta">
          Phase 7 MVP: bulk upload image files into storage and create matching `assets` records for faster editorial ingestion.
        </p>
      </header>

      {sitesResult.ok ? (
        <UploadImageAssetForm
          sites={sitesResult.sites.map((site) => ({
            id: site.id,
            slug: site.slug,
            name: site.name,
            status: site.status,
          }))}
        />
      ) : (
        <div className="au-error">
          <h2>Unable to load upload form</h2>
          <p>{sitesResult.error}</p>
        </div>
      )}

      <style>{`
        .au-breadcrumb {
          display: flex;
          flex-wrap: wrap;
          align-items: center;
          gap: 0.35rem;
          margin-bottom: 1rem;
          font-size: 0.8rem;
          color: #8a8a8a;
        }

        .au-breadcrumb__link {
          color: var(--shelly-color-accent, #0066cc);
          text-decoration: none;
        }

        .au-breadcrumb__link:hover {
          text-decoration: underline;
        }

        .au-breadcrumb__current {
          color: #666;
        }

        .au-header {
          margin-bottom: 1rem;
          display: flex;
          flex-direction: column;
          gap: 0.3rem;
        }

        .au-title {
          margin: 0;
          font-size: 1.35rem;
          font-weight: 700;
          color: var(--shelly-color-primary, #1a1a2e);
        }

        .au-meta {
          margin: 0;
          color: #666;
          font-size: 0.92rem;
        }

        .au-error {
          border: 1px solid #e3c6c6;
          border-radius: 8px;
          background: #fff8f8;
          padding: 1rem;
          display: flex;
          flex-direction: column;
          gap: 0.5rem;
        }

        .au-error h2 {
          margin: 0;
          font-size: 1rem;
          color: #8a1f1f;
        }

        .au-error p {
          margin: 0;
          color: #6f2f2f;
          font-size: 0.9rem;
        }
      `}</style>
    </>
  )
}
