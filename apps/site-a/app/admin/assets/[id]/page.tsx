import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { AdminAuthError, requireAdminSession } from '@/lib/admin/require-admin-session'
import { fetchSelectableSites } from '@/lib/admin/sites'
import { fetchAssetDetail, fetchAssetUsage } from '@/lib/admin/assets'
import { AdminCard } from '@/app/admin/_components/AdminCard'
import { AdminPageHeader } from '@/app/admin/_components/AdminPageHeader'
import { StatusBadge } from '@/app/admin/_components/StatusBadge'
import { AssetMetadataEditorForm } from './AssetMetadataEditorForm'
import { AssetCleanupControls } from './AssetCleanupControls'

export const dynamic = 'force-dynamic'

interface PageProps {
  params: Promise<{ id: string }>
}

function formatDateTime(iso: string): string {
  const parsed = new Date(iso)
  if (Number.isNaN(parsed.getTime())) return iso
  return parsed.toLocaleString()
}

function formatBytes(value: number | null): string {
  if (!value || value <= 0) return 'Unknown'
  if (value < 1024) return `${value} B`
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`
  return `${(value / (1024 * 1024)).toFixed(2)} MB`
}

function formatDimensions(width: number | null, height: number | null): string {
  if (!width || !height) return 'Unknown'
  return `${width}x${height}`
}

function hasText(value: string | null | undefined): boolean {
  return Boolean(value && value.trim().length > 0)
}

export default async function AdminAssetDetailPage({ params }: PageProps) {
  try {
    await requireAdminSession()
  } catch (error) {
    if (error instanceof AdminAuthError) redirect('/admin/sign-in')
    throw error
  }

  const { id } = await params

  // Asset detail data is loaded here for /admin/assets/[id].
  const [assetResult, sitesResult, usageResult] = await Promise.all([
    fetchAssetDetail(id),
    fetchSelectableSites(),
    fetchAssetUsage(id),
  ])

  if (!assetResult.ok && assetResult.reason === 'not-found') {
    notFound()
  }

  return (
    <section className="asset-detail">
      {!assetResult.ok ? (
        <div className="asset-detail__error">
          <AdminPageHeader
            title="Asset Detail"
            description="Asset detail is unavailable."
            breadcrumbs={[
              { label: 'Content Requests', href: '/admin/content-requests' },
              { label: 'Asset Library', href: '/admin/assets' },
              { label: 'Asset Detail' },
            ]}
            primaryAction={{ label: 'Upload New Asset', href: '/admin/assets/upload' }}
            secondaryActions={[{ label: 'Back to Asset Library', href: '/admin/assets', tone: 'ghost' }]}
          />
          <p>{assetResult.error}</p>
        </div>
      ) : (
        <>
          <AdminPageHeader
            title={assetResult.asset.fileName}
            description="Inspect metadata quality, usage references, and cleanup safety for this asset."
            breadcrumbs={[
              { label: 'Content Requests', href: '/admin/content-requests' },
              { label: 'Asset Library', href: '/admin/assets' },
              { label: 'Asset Detail' },
            ]}
            statusChips={[
              { label: `Usage: ${usageResult.ok ? usageResult.usage.length : 'unknown'}`, tone: usageResult.ok && usageResult.usage.length > 0 ? 'info' : 'neutral' },
              { label: `Site: ${assetResult.asset.siteLabel ?? 'none'}`, tone: assetResult.asset.siteLabel ? 'success' : 'warning' },
            ]}
            primaryAction={{ label: 'Upload New Asset', href: '/admin/assets/upload' }}
            secondaryActions={[{ label: 'Back to Asset Library', href: '/admin/assets', tone: 'ghost' }]}
          />

          <div className="asset-detail__grid">
            <AdminCard
              title="Asset Identity"
              description="Core file details, current status, and association context."
              className="asset-detail__panel"
            >
              <div className="asset-detail__status-row">
                <StatusBadge
                  status={assetResult.asset.assetStatus}
                  variant={assetResult.asset.assetStatus === 'active' ? 'ready' : undefined}
                />
                <StatusBadge
                  status={usageResult.ok ? (usageResult.usage.length > 0 ? 'used' : 'unused') : 'unknown'}
                  label={usageResult.ok
                    ? (usageResult.usage.length > 0
                      ? `${usageResult.usage.length} usage reference${usageResult.usage.length === 1 ? '' : 's'}`
                      : 'Unused')
                    : 'Usage check unavailable'}
                  variant={usageResult.ok ? (usageResult.usage.length > 0 ? 'processing' : 'neutral') : 'pending'}
                />
              </div>

              <div className="asset-detail__preview-wrap">
                {assetResult.asset.publicUrl ? (
                  <img
                    src={assetResult.asset.publicUrl}
                    alt={assetResult.asset.altText ?? assetResult.asset.fileName}
                    className="asset-detail__preview"
                  />
                ) : (
                  <div className="asset-detail__preview asset-detail__preview--fallback">No preview available</div>
                )}
              </div>

              <dl className="asset-detail__meta">
                <div><dt>Asset ID</dt><dd>{assetResult.asset.id}</dd></div>
                <div><dt>Title / file name</dt><dd>{assetResult.asset.fileName}</dd></div>
                <div><dt>Type</dt><dd>{assetResult.asset.assetType}</dd></div>
                <div><dt>Status</dt><dd>{assetResult.asset.assetStatus}</dd></div>
                <div><dt>MIME type</dt><dd>{assetResult.asset.mimeType ?? 'Unknown'}</dd></div>
                <div><dt>Size</dt><dd>{formatBytes(assetResult.asset.fileSizeBytes)}</dd></div>
                <div><dt>Dimensions</dt><dd>{formatDimensions(assetResult.asset.widthPx, assetResult.asset.heightPx)}</dd></div>
                <div><dt>Storage</dt><dd>{assetResult.asset.storageBucket}/{assetResult.asset.storagePath}</dd></div>
                <div><dt>Site association</dt><dd>{assetResult.asset.siteLabel ?? '(not set)'}</dd></div>
                <div><dt>Uploaded</dt><dd>{formatDateTime(assetResult.asset.createdAt)}</dd></div>
                <div><dt>Last updated</dt><dd>{formatDateTime(assetResult.asset.updatedAt)}</dd></div>
              </dl>

              {!hasText(assetResult.asset.altText) || !hasText(assetResult.asset.caption) || !assetResult.asset.siteId ? (
                <p className="asset-detail__metadata-prompt" role="status">
                  Metadata prompt:
                  {!hasText(assetResult.asset.altText) ? ' add alt text.' : ''}
                  {!hasText(assetResult.asset.caption) ? ' add caption.' : ''}
                  {!assetResult.asset.siteId ? ' assign a site.' : ''}
                </p>
              ) : null}
            </AdminCard>

            <div className="asset-detail__right-column">
              <AssetMetadataEditorForm
                assetId={assetResult.asset.id}
                initialFileName={assetResult.asset.fileName}
                initialAltText={assetResult.asset.altText}
                initialCaption={assetResult.asset.caption}
                initialSiteId={assetResult.asset.siteId}
                sites={sitesResult.ok
                  ? sitesResult.sites.map((site) => ({
                    id: site.id,
                    slug: site.slug,
                    name: site.name,
                    status: site.status,
                  }))
                  : []}
              />

              <AdminCard
                title="Archive and Delete"
                description="Destructive actions are separated and guarded by current usage checks."
                tone="warning"
              >
              <AssetCleanupControls
                assetId={assetResult.asset.id}
                assetStatus={assetResult.asset.assetStatus}
                usageCount={usageResult.ok ? usageResult.usage.length : null}
                usageError={usageResult.ok ? null : usageResult.error}
              />
              </AdminCard>
            </div>
          </div>

          {!sitesResult.ok && (
            <p className="asset-detail__site-warning" role="status">
              Site selector is unavailable: {sitesResult.error}
            </p>
          )}

          <section className="asset-detail__usage">
            <h2 className="asset-detail__usage-title">Usage</h2>
            <p className="asset-detail__usage-subtitle">
              Current layout-slot assignments using this asset across editorial records.
            </p>

            {!usageResult.ok ? (
              <p className="asset-detail__usage-warning" role="status">
                Unable to load usage right now: {usageResult.error}
              </p>
            ) : usageResult.usage.length === 0 ? (
              <div className="asset-detail__usage-empty">
                <p>This asset is not currently assigned to any layout slot.</p>
                <p>
                  Assign it from{' '}
                  <Link href="/admin/content-requests" className="asset-detail__usage-link">
                    Content Requests
                  </Link>{' '}
                  via Draft Review {'->'} Layout & Assets.
                </p>
              </div>
            ) : (
              <div className="asset-detail__usage-table-wrap">
                <table className="asset-detail__usage-table">
                  <thead>
                    <tr>
                      <th>Content / article</th>
                      <th>Site</th>
                      <th>Layout</th>
                      <th>Slot</th>
                      <th>Status</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {usageResult.usage.map((row) => (
                      <tr key={`${row.versionId}-${row.slotKey}`}>
                        <td>
                          <div className="asset-detail__usage-primary">{row.contentRequestTitle}</div>
                          <div className="asset-detail__usage-secondary">Version {row.versionNumber}</div>
                        </td>
                        <td>{row.siteLabel ?? '(not set)'}</td>
                        <td>
                          {row.layoutName ?? row.layoutKey ?? '(none)'}
                          {row.layoutKey ? (
                            <div className="asset-detail__usage-secondary">{row.layoutKey}</div>
                          ) : null}
                        </td>
                        <td>{row.slotName ?? row.slotKey}</td>
                        <td>
                          <div className="asset-detail__usage-secondary">Request: {row.contentRequestStatus}</div>
                          <div className="asset-detail__usage-secondary">Version: {row.versionStatus}</div>
                          {row.siteTargetStatus ? (
                            <div className="asset-detail__usage-secondary">Target: {row.siteTargetStatus}</div>
                          ) : null}
                        </td>
                        <td>
                          <div className="asset-detail__usage-actions">
                            <Link href={`/admin/content-requests/${row.contentRequestId}`} className="asset-detail__usage-link">
                              Request
                            </Link>
                            <Link href={`/admin/article-versions/${row.versionId}/layout-assets`} className="asset-detail__usage-link">
                              Layout & Assets
                            </Link>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>

              </div>
            )}
          </section>
        </>
      )}

      <style>{styles}</style>
    </section>
  )
}

const styles = `
  .asset-detail {
    display: flex;
    flex-direction: column;
    gap: 0.9rem;
  }

  .asset-detail__grid {
    display: grid;
    grid-template-columns: 1.25fr 1fr;
    gap: 0.9rem;
    align-items: start;
  }

  .asset-detail__right-column {
    display: flex;
    flex-direction: column;
    gap: 0.8rem;
  }

  .asset-detail__panel {
    height: fit-content;
  }

  .asset-detail__status-row {
    display: flex;
    align-items: center;
    gap: 0.4rem;
    flex-wrap: wrap;
  }

  .asset-detail__preview-wrap {
    border: 1px solid #e8e8e8;
    border-radius: 6px;
    overflow: hidden;
    background: #f7f7f7;
  }

  .asset-detail__preview {
    display: block;
    width: 100%;
    max-height: 360px;
    object-fit: contain;
    background: #fafafa;
  }

  .asset-detail__preview--fallback {
    height: 220px;
    display: grid;
    place-items: center;
    font-size: 0.86rem;
    color: #777;
  }

  .asset-detail__meta {
    margin: 0;
    display: grid;
    grid-template-columns: minmax(126px, 180px) minmax(0, 1fr);
    gap: 0.3rem 0.65rem;
    font-size: 0.86rem;
  }

  .asset-detail__meta div {
    display: contents;
  }

  .asset-detail__meta dt {
    color: #666;
  }

  .asset-detail__meta dd {
    margin: 0;
    color: #1f1f1f;
    overflow-wrap: anywhere;
  }

  .asset-detail__metadata-prompt {
    margin: 0;
    border: 1px dashed #e4d0a4;
    background: #fffaf0;
    color: #7a5a1f;
    border-radius: 6px;
    padding: 0.55rem 0.7rem;
    font-size: 0.82rem;
  }

  .asset-detail__future-actions {
    border-top: 1px dashed #dfdfdf;
    padding-top: 0.6rem;
    font-size: 0.8rem;
    color: #666;
  }

  .asset-detail__site-warning {
    margin: 0;
    border: 1px solid #f0d9a6;
    background: #fff9ec;
    color: #7a5a1f;
    border-radius: 6px;
    padding: 0.55rem 0.7rem;
    font-size: 0.84rem;
  }

  .asset-detail__error {
    border: 1px solid #e3c6c6;
    border-radius: 8px;
    background: #fff8f8;
    padding: 1rem;
    display: flex;
    flex-direction: column;
    gap: 0.6rem;
  }

  .asset-detail__error h1 {
    margin: 0;
    font-size: 1.1rem;
    color: #8a1f1f;
  }

  .asset-detail__error p {
    margin: 0;
    font-size: 0.9rem;
    color: #6f2f2f;
  }

  .asset-detail__usage {
    border: 1px solid var(--shelly-color-border, #e0e0e0);
    border-radius: 8px;
    background: #fff;
    padding: 1rem;
    display: flex;
    flex-direction: column;
    gap: 0.7rem;
  }

  .asset-detail__usage-title {
    margin: 0;
    font-size: 1.02rem;
    color: var(--shelly-color-primary, #1a1a2e);
  }

  .asset-detail__usage-subtitle {
    margin: 0;
    color: #666;
    font-size: 0.87rem;
  }

  .asset-detail__usage-warning {
    margin: 0;
    border: 1px solid #f0d9a6;
    background: #fff9ec;
    color: #7a5a1f;
    border-radius: 6px;
    padding: 0.55rem 0.7rem;
    font-size: 0.84rem;
  }

  .asset-detail__usage-empty {
    border: 1px dashed #d9d9d9;
    border-radius: 6px;
    background: #fbfbfb;
    padding: 0.75rem;
    display: flex;
    flex-direction: column;
    gap: 0.35rem;
  }

  .asset-detail__usage-empty p {
    margin: 0;
    font-size: 0.86rem;
    color: #444;
  }

  .asset-detail__usage-table-wrap {
    overflow-x: auto;
  }

  .asset-detail__usage-table {
    width: 100%;
    border-collapse: collapse;
    min-width: 760px;
    font-size: 0.84rem;
  }

  .asset-detail__usage-table th,
  .asset-detail__usage-table td {
    text-align: left;
    border-bottom: 1px solid #ececec;
    vertical-align: top;
    padding: 0.5rem 0.45rem;
  }

  .asset-detail__usage-table th {
    color: #666;
    font-size: 0.78rem;
    text-transform: uppercase;
    letter-spacing: 0.03em;
  }

  .asset-detail__usage-primary {
    font-weight: 600;
    color: #222;
  }

  .asset-detail__usage-secondary {
    color: #666;
    font-size: 0.79rem;
    margin-top: 0.1rem;
  }

  .asset-detail__usage-actions {
    display: flex;
    flex-direction: column;
    gap: 0.2rem;
  }

  .asset-detail__usage-link {
    color: var(--shelly-color-accent, #0066cc);
    text-decoration: none;
    font-weight: 600;
  }

  .asset-detail__usage-link:hover {
    text-decoration: underline;
  }

  @media (max-width: 980px) {
    .asset-detail__grid {
      grid-template-columns: 1fr;
    }
  }
`;
