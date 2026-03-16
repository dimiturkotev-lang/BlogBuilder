import Link from 'next/link'
import { redirect } from 'next/navigation'
import { AdminAuthError, requireAdminSession } from '@/lib/admin/require-admin-session'
import { fetchAssetLibrary } from '@/lib/admin/assets'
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

function firstParam(value: SearchParamValue): string {
  if (Array.isArray(value)) return value[0] ?? ''
  return value ?? ''
}

export default async function AdminAssetsPage({ searchParams }: PageProps) {
  try {
    await requireAdminSession()
  } catch (error) {
    if (error instanceof AdminAuthError) redirect('/admin/sign-in')
    throw error
  }

  const params = (await searchParams) ?? {}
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
        <header className="asset-library__header">
          <h1 className="asset-library__title">Asset Library</h1>
          <p className="asset-library__subtitle">Unable to load assets right now.</p>
        </header>

        <p className="asset-library__error-text">{libraryResult.error}</p>

        <div className="asset-library__actions">
          <Link href="/admin/assets/upload" className="asset-library__btn asset-library__btn--primary">
            Upload New Asset
          </Link>
          <Link href="/admin/content-requests" className="asset-library__btn asset-library__btn--ghost">
            Back to Content Requests
          </Link>
        </div>

        <style>{styles}</style>
      </section>
    )
  }

  const { assets, appliedQuery, siteOptions } = libraryResult
  const hasActiveFilters =
    appliedQuery.search.length > 0 ||
    appliedQuery.site.length > 0 ||
    appliedQuery.mime !== 'all' ||
    appliedQuery.usage !== 'all' ||
    appliedQuery.sort !== 'newest'

  return (
    <section className="asset-library">
      <header className="asset-library__header">
        <div>
          <h1 className="asset-library__title">Asset Library</h1>
          <p className="asset-library__subtitle">
            Central admin view of uploaded `assets` rows for browse-and-inspect workflows.
          </p>
        </div>

        <div className="asset-library__actions">
          <Link href="/admin/assets/upload" className="asset-library__btn asset-library__btn--primary">
            Upload New Asset
          </Link>
          <Link href="/admin/content-requests" className="asset-library__btn asset-library__btn--ghost">
            Back to Content Requests
          </Link>
        </div>
      </header>

      <form method="get" action="/admin/assets" className="asset-library__filters">
        <div className="asset-library__filter-field asset-library__filter-field--search">
          <label htmlFor="asset-search" className="asset-library__filter-label">Search</label>
          <input
            id="asset-search"
            name="q"
            type="search"
            defaultValue={appliedQuery.search}
            placeholder="Filename, alt text, or caption"
            className="asset-library__filter-input"
          />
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

        {/* Future bulk actions can attach in this footer row once multi-select is added. */}
        <div className="asset-library__filter-actions">
          <button type="submit" className="asset-library__btn asset-library__btn--primary">Apply</button>
          {hasActiveFilters ? (
            <Link href="/admin/assets" className="asset-library__btn asset-library__btn--ghost">Clear filters</Link>
          ) : null}
        </div>
      </form>

      {assets.length === 0 ? (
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
            Showing {assets.length} asset{assets.length === 1 ? '' : 's'}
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

            {/*
             * MVP metadata contract for the library card view:
             * file_name, alt_text, caption, mime_type, storage_bucket/storage_path,
             * created_at, and site association resolved from metadata.site_id/site_slug.
             */}
            <div className="asset-library__grid">
              {assets.map((asset) => (
                <article key={asset.id} className="asset-card">
                  <label className="asset-card__select">
                    <input type="checkbox" name="ids" value={asset.id} className="asset-card__checkbox" />
                    <span>Select for batch edit</span>
                  </label>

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

                  <AssetLibraryDeleteButton assetId={asset.id} />

                  <dl className="asset-card__meta">
                    <div><dt>File</dt><dd>{asset.fileName}</dd></div>
                    <div><dt>Asset ID</dt><dd>{asset.id}</dd></div>
                    <div><dt>Type</dt><dd>{asset.assetType}</dd></div>
                    <div><dt>Status</dt><dd>{asset.assetStatus}</dd></div>
                    <div><dt>MIME type</dt><dd>{asset.mimeType ?? 'Unknown'}</dd></div>
                    <div><dt>Size</dt><dd>{formatBytes(asset.fileSizeBytes)}</dd></div>
                    <div><dt>Dimensions</dt><dd>{formatDimensions(asset.widthPx, asset.heightPx)}</dd></div>
                    <div><dt>Alt text</dt><dd>{asset.altText ?? '(none)'}</dd></div>
                    <div><dt>Caption</dt><dd>{asset.caption ?? '(none)'}</dd></div>
                    <div><dt>Attribution</dt><dd>{asset.attribution ?? '(none)'}</dd></div>
                    <div><dt>Site</dt><dd>{asset.siteLabel ?? '(not set)'}</dd></div>
                    <div><dt>Storage</dt><dd>{asset.storageBucket}/{asset.storagePath}</dd></div>
                    <div><dt>Uploaded</dt><dd>{formatDateTime(asset.createdAt)}</dd></div>
                    {asset.isUsed !== null ? (
                      <div><dt>Usage</dt><dd>{asset.isUsed ? 'Used' : 'Unused'}</dd></div>
                    ) : null}
                  </dl>

                  {/* Phase 7 attachment point for future edit/delete actions per asset card. */}
                  <div className="asset-card__actions">
                    <Link href={`/admin/assets/${asset.id}`} className="asset-card__action-link">
                      Edit
                    </Link>
                    <span>Replace controls will attach here later.</span>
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
    gap: 1rem;
  }

  .asset-library__header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 1rem;
    flex-wrap: wrap;
  }

  .asset-library__title {
    margin: 0;
    font-size: 1.45rem;
    color: var(--shelly-color-primary, #1a1a2e);
  }

  .asset-library__subtitle {
    margin: 0.35rem 0 0;
    color: #666;
    font-size: 0.9rem;
  }

  .asset-library__actions {
    display: flex;
    gap: 0.55rem;
    flex-wrap: wrap;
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
    font-size: 0.82rem;
    color: #666;
  }

  .asset-library__filters {
    border: 1px solid var(--shelly-color-border, #e0e0e0);
    border-radius: 8px;
    background: #fff;
    padding: 0.75rem;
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
    gap: 0.9rem;
    grid-template-columns: repeat(auto-fill, minmax(320px, 1fr));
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
    gap: 0.7rem;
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

  .asset-card__preview-wrap {
    border: 1px solid #ededed;
    border-radius: 6px;
    overflow: hidden;
    background: #f8f8f8;
  }

  .asset-card__preview {
    display: block;
    width: 100%;
    height: 180px;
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

  .asset-card__meta {
    margin: 0;
    display: grid;
    grid-template-columns: minmax(104px, 132px) minmax(0, 1fr);
    gap: 0.3rem 0.6rem;
    font-size: 0.83rem;
  }

  .asset-card__meta div {
    display: contents;
  }

  .asset-card__meta dt {
    color: #666;
  }

  .asset-card__meta dd {
    margin: 0;
    color: #1f1f1f;
    overflow-wrap: anywhere;
  }

  .asset-card__actions {
    border-top: 1px dashed #dfdfdf;
    padding-top: 0.5rem;
    font-size: 0.79rem;
    color: #666;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.6rem;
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
  }
`
