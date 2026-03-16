import Link from 'next/link'
import { redirect } from 'next/navigation'
import { AdminAuthError, requireAdminSession } from '@/lib/admin/require-admin-session'
import { fetchSelectableSites } from '@/lib/admin/sites'
import { fetchAssetsForBatchEdit } from '@/lib/admin/assets'
import { BatchAssetMetadataEditor } from './BatchAssetMetadataEditor'

export const dynamic = 'force-dynamic'

type SearchParamValue = string | string[] | undefined

interface PageProps {
  searchParams?: Promise<Record<string, SearchParamValue>>
}

function normalizeSelectedIds(value: SearchParamValue): string[] {
  if (Array.isArray(value)) {
    return value.flatMap((entry) => entry.split(',').map((part) => part.trim()).filter((part) => part.length > 0))
  }

  if (typeof value === 'string') {
    return value.split(',').map((part) => part.trim()).filter((part) => part.length > 0)
  }

  return []
}

export default async function AdminAssetsBatchEditPage({ searchParams }: PageProps) {
  try {
    await requireAdminSession()
  } catch (error) {
    if (error instanceof AdminAuthError) redirect('/admin/sign-in')
    throw error
  }

  const params = (await searchParams) ?? {}
  const selectedIds = normalizeSelectedIds(params.ids)

  // Selected assets are loaded for batch editing from ids query params provided by upload and library flows.
  const [assetsResult, sitesResult] = await Promise.all([
    fetchAssetsForBatchEdit(selectedIds),
    fetchSelectableSites(),
  ])

  return (
    <section className="ab-page">
      <nav className="ab-page__breadcrumb" aria-label="Breadcrumb">
        <Link href="/admin/content-requests" className="ab-page__crumb-link">Content Requests</Link>
        <span className="ab-page__crumb-sep" aria-hidden>&gt;</span>
        <Link href="/admin/assets" className="ab-page__crumb-link">Asset Library</Link>
        <span className="ab-page__crumb-sep" aria-hidden>&gt;</span>
        <span className="ab-page__crumb-current">Batch Metadata Edit</span>
      </nav>

      <header className="ab-page__header">
        <h1 className="ab-page__title">Batch Edit Asset Metadata</h1>
        <p className="ab-page__subtitle">
          Prepare recently uploaded assets for layout assignment and reuse without opening each asset one-by-one.
        </p>
      </header>

      {!assetsResult.ok ? (
        <div className="ab-page__error">
          <h2>Unable to load selected assets</h2>
          <p>{assetsResult.error}</p>
        </div>
      ) : assetsResult.assets.length === 0 ? (
        <div className="ab-page__empty">
          <h2>No assets selected</h2>
          <p>Select one or more assets from Asset Library or upload images first, then open batch metadata edit.</p>
        </div>
      ) : (
        <>
          {assetsResult.missingAssetIds.length > 0 ? (
            <p className="ab-page__warning" role="status">
              {assetsResult.missingAssetIds.length} selected asset ID{assetsResult.missingAssetIds.length === 1 ? '' : 's'} no longer exist and were skipped.
            </p>
          ) : null}

          {!sitesResult.ok ? (
            <p className="ab-page__warning" role="status">
              Site options are unavailable right now: {sitesResult.error}
            </p>
          ) : null}

          <BatchAssetMetadataEditor
            assets={assetsResult.assets.map((asset) => ({
              id: asset.id,
              fileName: asset.fileName,
              altText: asset.altText,
              caption: asset.caption,
              siteId: asset.siteId,
              publicUrl: asset.publicUrl,
            }))}
            sites={sitesResult.ok
              ? sitesResult.sites.map((site) => ({
                id: site.id,
                slug: site.slug,
                name: site.name,
                status: site.status,
              }))
              : []}
          />
        </>
      )}

      <style>{`
        .ab-page {
          display: flex;
          flex-direction: column;
          gap: 1rem;
        }

        .ab-page__breadcrumb {
          display: flex;
          align-items: center;
          flex-wrap: wrap;
          gap: 0.35rem;
          font-size: 0.81rem;
          color: #8a8a8a;
        }

        .ab-page__crumb-link {
          color: var(--shelly-color-accent, #0066cc);
          text-decoration: none;
        }

        .ab-page__crumb-link:hover {
          text-decoration: underline;
        }

        .ab-page__header {
          display: flex;
          flex-direction: column;
          gap: 0.35rem;
        }

        .ab-page__title {
          margin: 0;
          font-size: 1.4rem;
          color: var(--shelly-color-primary, #1a1a2e);
        }

        .ab-page__subtitle {
          margin: 0;
          color: #666;
          font-size: 0.9rem;
        }

        .ab-page__warning,
        .ab-page__error,
        .ab-page__empty {
          border: 1px solid var(--shelly-color-border, #e0e0e0);
          border-radius: 8px;
          background: #fff;
          padding: 0.85rem;
          margin: 0;
        }

        .ab-page__warning {
          border-color: #e4d3a8;
          background: #fffaf0;
          color: #71510c;
          font-size: 0.85rem;
        }

        .ab-page__error h2,
        .ab-page__empty h2 {
          margin: 0;
          font-size: 1rem;
          color: #1f1f1f;
        }

        .ab-page__error p,
        .ab-page__empty p {
          margin: 0.45rem 0 0;
          color: #5f5f5f;
          font-size: 0.88rem;
        }
      `}</style>
    </section>
  )
}
