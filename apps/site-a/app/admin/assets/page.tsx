import Link from 'next/link'
import { redirect } from 'next/navigation'
import { AdminAuthError, requireAdminSession } from '@/lib/admin/require-admin-session'
import { fetchAssetLibrary } from '@/lib/admin/assets'
import { AdminCard } from '@/app/admin/_components/AdminCard'
import { AdminPageHeader } from '@/app/admin/_components/AdminPageHeader'
import { StatusBadge } from '@/app/admin/_components/StatusBadge'
import { AssetLibraryDeleteButton } from './AssetLibraryDeleteButton'

export const dynamic = 'force-dynamic'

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

type SearchParamValue = string | string[] | undefined

interface PageProps {
  searchParams?: Promise<Record<string, SearchParamValue>>
}

type AssetStatusFilter = 'all' | 'active' | 'inactive' | 'archived'

function firstParam(value: SearchParamValue): string {
  if (Array.isArray(value)) return value[0] ?? ''
  return value ?? ''
}

function normalizeStatusFilter(raw: string): AssetStatusFilter {
  if (raw === 'active') return 'active'
  if (raw === 'inactive') return 'inactive'
  if (raw === 'archived') return 'archived'
  return 'all'
}

function includesText(haystack: string | null | undefined): boolean {
  return Boolean(haystack && haystack.trim().length > 0)
}

export default async function AdminAssetsPage({ searchParams }: PageProps) {
  try {
    await requireAdminSession()
  } catch (error) {
    if (error instanceof AdminAuthError) redirect('/admin/sign-in')
    throw error
  }

  const params = (await searchParams) ?? {}
  const statusFilter = normalizeStatusFilter(firstParam(params.status))
  const libraryResult = await fetchAssetLibrary({
    search: firstParam(params.q),
    site: firstParam(params.site),
    mime: firstParam(params.mime),
    usage: firstParam(params.usage),
    sort: firstParam(params.sort),
  })

  if (!libraryResult.ok) {
    return (
      <section className="asset-library asset-library--error">
        <AdminPageHeader
          title="Asset Library"
          description="Unable to load assets right now."
          breadcrumbs={[
            { label: 'Content Requests', href: '/admin/content-requests' },
            { label: 'Asset Library' },
          ]}
          primaryAction={{ label: 'Upload New Asset', href: '/admin/assets/upload' }}
          secondaryActions={[{ label: 'Back to Content Requests', href: '/admin/content-requests', tone: 'ghost' }]}
        />

        <p className="asset-library__error-text">{libraryResult.error}</p>

        <style>{styles}</style>
      </section>
    )
  }

  const { assets, appliedQuery, siteOptions } = libraryResult
  const visibleAssets = assets.filter((asset) => {
    if (statusFilter === 'all') return true
    return (asset.assetStatus ?? '').toLowerCase() === statusFilter
  })

  const counts = {
    total: assets.length,
    active: assets.filter((asset) => asset.assetStatus === 'active').length,
    archived: assets.filter((asset) => asset.assetStatus === 'archived').length,
    used: assets.filter((asset) => asset.isUsed === true).length,
  }

  const hasActiveFilters =
    appliedQuery.search.length > 0 ||
    appliedQuery.site.length > 0 ||
    appliedQuery.mime !== 'all' ||
    appliedQuery.usage !== 'all' ||
    appliedQuery.sort !== 'newest' ||
    statusFilter !== 'all'

  return (
    <section className="asset-library">
      <AdminPageHeader
        title="Asset Library"
        description="Browse uploaded assets, verify metadata quality, and jump quickly into detail or batch edits."
        breadcrumbs={[
          { label: 'Content Requests', href: '/admin/content-requests' },
          { label: 'Asset Library' },
        ]}
        statusChips={[
          { label: `${counts.total} total`, tone: 'neutral' },
          { label: `${counts.used} in use`, tone: 'info' },
          { label: `${counts.archived} archived`, tone: counts.archived > 0 ? 'warning' : 'neutral' },
        ]}
        primaryAction={{ label: 'Upload New Asset', href: '/admin/assets/upload' }}
        secondaryActions={[{ label: 'Back to Content Requests', href: '/admin/content-requests', tone: 'ghost' }]}
      />

      <AdminCard
        title="Search and Filters"
        description="Narrow by metadata, status, site, and usage before selecting assets for batch edits."
      >
        <form method="get" action="/admin/assets" className="asset-library__filters">
          <div className="asset-library__filter-field asset-library__filter-field--search">
            <label htmlFor="asset-search" className="asset-library__filter-label">Search</label>
            <input
              id="asset-search"
              name="q"
              type="search"
              defaultValue={appliedQuery.search}
              placeholder="Filename, alt text, caption, or attribution"
              className="asset-library__filter-input"
            />
          </div>

          <div className="asset-library__filter-field">
            <label htmlFor="asset-status" className="asset-library__filter-label">Status</label>
            <select id="asset-status" name="status" defaultValue={statusFilter} className="asset-library__filter-select">
              <option value="all">All statuses</option>
              <option value="active">Active</option>
              <option value="inactive">Inactive</option>
              <option value="archived">Archived</option>
            </select>
          </div>

          <div className="asset-library__filter-field">
            <label htmlFor="asset-site" className="asset-library__filter-label">Site</label>
            <select id="asset-site" name="site" defaultValue={appliedQuery.site} className="asset-library__filter-select">
              <option value="">All sites</option>
              {siteOptions.map((site) => (
                <option key={site.id} value={site.slug}>
                  {site.label}
                </option>
              ))}
            </select>
          </div>

          <div className="asset-library__filter-field">
            <label htmlFor="asset-mime" className="asset-library__filter-label">Media type</label>
            <select id="asset-mime" name="mime" defaultValue={appliedQuery.mime} className="asset-library__filter-select">
              <option value="all">All MIME types</option>
              <option value="images">Images only</option>
            </select>
          </div>

          <div className="asset-library__filter-field">
            <label htmlFor="asset-usage" className="asset-library__filter-label">Usage</label>
            <select id="asset-usage" name="usage" defaultValue={appliedQuery.usage} className="asset-library__filter-select">
              <option value="all">All assets</option>
              <option value="used">Used in layout slots</option>
              <option value="unused">Unused</option>
            </select>
          </div>

          <div className="asset-library__filter-field">
            <label htmlFor="asset-sort" className="asset-library__filter-label">Sort</label>
            <select id="asset-sort" name="sort" defaultValue={appliedQuery.sort} className="asset-library__filter-select">
              <option value="newest">Newest first</option>
              <option value="oldest">Oldest first</option>
              <option value="file_name">Filename / title (A-Z)</option>
            </select>
          </div>

          <div className="asset-library__filter-actions">
            <button type="submit" className="asset-library__btn asset-library__btn--primary">Apply filters</button>
            {hasActiveFilters ? (
              <Link href="/admin/assets" className="asset-library__btn asset-library__btn--ghost">Clear filters</Link>
            ) : null}
          </div>
        </form>
      </AdminCard>

      {visibleAssets.length === 0 ? (
        <div className="asset-library__empty">
          {hasActiveFilters ? (
            <>
              <p>No assets match your current search and filters.</p>
              <p>
                Adjust the filters above or <Link href="/admin/assets" className="asset-library__inline-link">clear filters</Link> to browse the full library.
              </p>
            </>
          ) : (
            <>
              <p>No assets found.</p>
              <p>
                Start with <Link href="/admin/assets/upload" className="asset-library__inline-link">Asset Upload</Link>, then return here to verify and reuse assets.
              </p>
            </>
          )}
        </div>
      ) : (
        <>
          <p className="asset-library__count">
            Showing {visibleAssets.length} of {assets.length} asset{assets.length === 1 ? '' : 's'}
            {appliedQuery.search ? ` for "${appliedQuery.search}"` : ''}
          </p>

          <form method="get" action="/admin/assets/batch-edit" className="asset-library__batch-form">
            <div className="asset-library__batch-actions">
              <button type="submit" className="asset-library__btn asset-library__btn--primary">
                Batch Edit Selected Assets
              </button>
              <p className="asset-library__batch-help">
                Use checkboxes to select assets and edit alt text, captions, titles, and site associations in one workflow.
              </p>
            </div>

            <div className="asset-library__grid">
              {visibleAssets.map((asset) => (
                <article
                  key={asset.id}
                  className={`asset-card ${(asset.assetStatus ?? '').toLowerCase() === 'archived' ? 'asset-card--archived' : ''}`}
                >
                  <label className="asset-card__select">
                    <input type="checkbox" name="ids" value={asset.id} className="asset-card__checkbox" />
                    <span>Select for batch edit</span>
                  </label>

                  <div className="asset-card__header-row">
                    <p className="asset-card__title" title={asset.fileName}>{asset.fileName}</p>
                    <div className="asset-card__badges">
                      <StatusBadge
                        status={asset.assetStatus}
                        variant={asset.assetStatus === 'active' ? 'ready' : undefined}
                      />
                      <StatusBadge
                        status={asset.isUsed === true ? 'used' : asset.isUsed === false ? 'unused' : 'unknown'}
                        label={asset.isUsed === true ? 'Used' : asset.isUsed === false ? 'Unused' : 'Usage unknown'}
                        variant={asset.isUsed === true ? 'processing' : asset.isUsed === false ? 'neutral' : 'pending'}
                      />
                    </div>
                  </div>

                  <div className="asset-card__preview-wrap">
                    {asset.publicUrl ? (
                      <img
                        src={asset.publicUrl}
                        alt={asset.altText ?? asset.fileName}
                        className="asset-card__preview"
                      />
                    ) : (
                      <div className="asset-card__preview asset-card__preview--fallback">No preview</div>
                    )}
                  </div>

                  <dl className="asset-card__meta-compact">
                    <div><dt>Dimensions</dt><dd>{formatDimensions(asset.widthPx, asset.heightPx)}</dd></div>
                    <div><dt>Size</dt><dd>{formatBytes(asset.fileSizeBytes)}</dd></div>
                    <div><dt>Type</dt><dd>{asset.mimeType ?? 'Unknown'}</dd></div>
                    <div><dt>Site</dt><dd>{asset.siteLabel ?? '(not set)'}</dd></div>
                    <div><dt>Uploaded</dt><dd>{formatDateTime(asset.createdAt)}</dd></div>
                  </dl>

                  {!includesText(asset.altText) || !includesText(asset.caption) || !asset.siteLabel ? (
                    <p className="asset-card__prompt" role="status">
                      Metadata prompt:
                      {!includesText(asset.altText) ? ' add alt text.' : ''}
                      {!includesText(asset.caption) ? ' add caption.' : ''}
                      {!asset.siteLabel ? ' assign site.' : ''}
                    </p>
                  ) : null}

                  <div className="asset-card__actions">
                    <Link href={`/admin/assets/${asset.id}`} className="asset-card__action-link">
                      Open detail
                    </Link>
                    <span className="asset-card__action-meta">{asset.id}</span>
                  </div>

                  <div className="asset-card__danger-row">
                    <AssetLibraryDeleteButton assetId={asset.id} disabled={asset.isUsed !== false} />
                    <span className="asset-card__danger-hint">
                      Delete is only available for unused assets.
                    </span>
                  </div>
                </article>
              ))}
            </div>
          </form>
        </>
      )}

      <style>{styles}</style>
    </section>
  )
}

const styles = `
  .asset-library {
    display: flex;
    flex-direction: column;
    gap: 0.9rem;
  }

  .asset-library__btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    border-radius: 6px;
    border: 1px solid transparent;
    padding: 0.45rem 0.85rem;
    font-size: 0.85rem;
    font-weight: 600;
    text-decoration: none;
  }

  .asset-library__btn--primary {
    background: var(--shelly-color-accent, #0066cc);
    border-color: var(--shelly-color-accent, #0066cc);
    color: #fff;
  }

  .asset-library__btn--ghost {
    background: #fff;
    border-color: #d2d2d2;
    color: #333;
  }

  .asset-library__count {
    margin: 0;
    font-size: 0.8rem;
    color: #666;
  }

  .asset-library__filters {
    display: grid;
    gap: 0.65rem;
    grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
    align-items: end;
  }

  .asset-library__filter-field {
    display: flex;
    flex-direction: column;
    gap: 0.35rem;
    min-width: 0;
  }

  .asset-library__filter-field--search {
    grid-column: span 2;
  }

  .asset-library__filter-label {
    font-size: 0.78rem;
    color: #636363;
    font-weight: 600;
  }

  .asset-library__filter-input,
  .asset-library__filter-select {
    width: 100%;
    border: 1px solid #d8d8d8;
    border-radius: 6px;
    padding: 0.45rem 0.55rem;
    font-size: 0.85rem;
    color: #1f1f1f;
    background: #fff;
  }

  .asset-library__filter-actions {
    display: flex;
    gap: 0.5rem;
    align-items: center;
    justify-content: flex-start;
  }

  .asset-library__grid {
    display: grid;
    gap: 0.8rem;
    grid-template-columns: repeat(auto-fill, minmax(300px, 1fr));
  }

  .asset-library__batch-form {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
  }

  .asset-library__batch-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.65rem;
  }

  .asset-library__batch-help {
    margin: 0;
    color: #666;
    font-size: 0.83rem;
  }

  .asset-card {
    border: 1px solid var(--shelly-color-border, #e0e0e0);
    background: #fff;
    border-radius: 8px;
    padding: 0.75rem;
    display: flex;
    flex-direction: column;
    gap: 0.62rem;
  }

  .asset-card--archived {
    border-style: dashed;
    background: #fafafa;
  }

  .asset-card__select {
    display: inline-flex;
    align-items: center;
    gap: 0.45rem;
    font-size: 0.8rem;
    color: #444;
    font-weight: 600;
  }

  .asset-card__checkbox {
    width: 1rem;
    height: 1rem;
  }

  .asset-card__header-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
  }

  .asset-card__title {
    margin: 0;
    font-size: 0.88rem;
    font-weight: 700;
    color: #223043;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .asset-card__badges {
    display: inline-flex;
    gap: 0.35rem;
    align-items: center;
  }

  .asset-card__preview-wrap {
    border: 1px solid #ededed;
    border-radius: 6px;
    overflow: hidden;
    background: #f8f8f8;
  }

  .asset-card__preview {
    display: block;
    width: 100%;
    height: 170px;
    object-fit: cover;
  }

  .asset-card__preview--fallback {
    display: grid;
    place-items: center;
    color: #777;
    font-size: 0.85rem;
  }

  .asset-card__delete-btn {
    border: 1px solid #b53c3c;
    background: #b53c3c;
    color: #fff;
    border-radius: 6px;
    padding: 0.42rem 0.7rem;
    font-size: 0.82rem;
    font-weight: 600;
    cursor: pointer;
    align-self: flex-start;
  }

  .asset-card__delete-btn:disabled {
    opacity: 0.6;
    cursor: not-allowed;
  }

  .asset-card__meta-compact {
    margin: 0;
    display: grid;
    grid-template-columns: minmax(88px, 120px) minmax(0, 1fr);
    gap: 0.3rem 0.6rem;
    font-size: 0.8rem;
  }

  .asset-card__meta-compact div {
    display: contents;
  }

  .asset-card__meta-compact dt {
    color: #666;
  }

  .asset-card__meta-compact dd {
    margin: 0;
    color: #1f1f1f;
    overflow-wrap: anywhere;
  }

  .asset-card__prompt {
    margin: 0;
    border: 1px dashed #e4d0a4;
    background: #fffaf0;
    color: #7a5a1f;
    border-radius: 6px;
    padding: 0.45rem 0.55rem;
    font-size: 0.76rem;
  }

  .asset-card__actions {
    border-top: 1px dashed #dfdfdf;
    padding-top: 0.45rem;
    font-size: 0.77rem;
    color: #666;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.6rem;
  }

  .asset-card__action-meta {
    color: #738196;
    font-size: 0.72rem;
    font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace;
  }

  .asset-card__danger-row {
    display: flex;
    align-items: center;
    gap: 0.55rem;
    flex-wrap: wrap;
  }

  .asset-card__danger-hint {
    font-size: 0.73rem;
    color: #7e6a6a;
  }

  .asset-card__action-link {
    color: var(--shelly-color-accent, #0066cc);
    text-decoration: none;
    font-weight: 600;
    font-size: 0.82rem;
  }

  .asset-card__action-link:hover {
    text-decoration: underline;
  }

  .asset-library__empty,
  .asset-library--error {
    border: 1px solid var(--shelly-color-border, #e0e0e0);
    background: #fff;
    border-radius: 8px;
    padding: 1rem;
  }

  .asset-library__empty p,
  .asset-library__error-text {
    margin: 0;
    color: #555;
  }

  .asset-library__empty p + p {
    margin-top: 0.45rem;
  }

  .asset-library__inline-link {
    color: var(--shelly-color-accent, #0066cc);
    text-decoration: none;
  }

  .asset-library__inline-link:hover {
    text-decoration: underline;
  }

  @media (max-width: 700px) {
    .asset-library__filter-field--search {
      grid-column: span 1;
    }

    .asset-card__preview {
      height: 160px;
    }

    .asset-card__header-row {
      flex-direction: column;
      align-items: flex-start;
    }
  }
`
