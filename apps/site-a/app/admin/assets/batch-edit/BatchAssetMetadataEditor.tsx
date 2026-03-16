'use client'

import Link from 'next/link'
import { useMemo, useState, useTransition } from 'react'
import {
  saveBatchAssetMetadata,
  type BatchUpdateAssetMetadataItemResult,
  type BatchUpdateAssetMetadataResult,
} from '@/app/admin/actions/update-asset-metadata-batch'

interface SiteOption {
  id: string
  slug: string
  name: string
  status: 'active' | 'inactive' | 'archived'
}

interface BatchAssetItem {
  id: string
  fileName: string
  altText: string | null
  caption: string | null
  siteId: string | null
  publicUrl: string | null
}

interface BatchAssetMetadataEditorProps {
  assets: BatchAssetItem[]
  sites: SiteOption[]
}

interface BatchAssetDraftRow {
  assetId: string
  fileName: string
  altText: string
  caption: string
  siteId: string
  publicUrl: string | null
}

function resultByAssetId(results: BatchUpdateAssetMetadataItemResult[]): Map<string, BatchUpdateAssetMetadataItemResult> {
  const map = new Map<string, BatchUpdateAssetMetadataItemResult>()
  for (const row of results) map.set(row.assetId, row)
  return map
}

function formatTimestamp(value: string): string {
  const parsed = new Date(value)
  if (Number.isNaN(parsed.getTime())) return value
  return parsed.toLocaleString()
}

export function BatchAssetMetadataEditor({ assets, sites }: BatchAssetMetadataEditorProps) {
  const [rows, setRows] = useState<BatchAssetDraftRow[]>(
    assets.map((asset) => ({
      assetId: asset.id,
      fileName: asset.fileName,
      altText: asset.altText ?? '',
      caption: asset.caption ?? '',
      siteId: asset.siteId ?? '',
      publicUrl: asset.publicUrl,
    })),
  )
  const [result, setResult] = useState<BatchUpdateAssetMetadataResult | null>(null)
  const [isPending, startTransition] = useTransition()

  const sortedSites = useMemo(() => {
    return [...sites].sort((a, b) => a.name.localeCompare(b.name))
  }, [sites])

  function updateRow(assetId: string, field: 'fileName' | 'altText' | 'caption' | 'siteId', value: string) {
    setRows((current) =>
      current.map((row) => {
        if (row.assetId !== assetId) return row
        return { ...row, [field]: value }
      }),
    )
  }

  function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setResult(null)

    startTransition(async () => {
      const saveResult = await saveBatchAssetMetadata({ assets: rows })
      setResult(saveResult)

      if (!saveResult.ok) return

      const byId = resultByAssetId(saveResult.results)
      setRows((current) =>
        current.map((row) => {
          const itemResult = byId.get(row.assetId)
          if (!itemResult || !itemResult.ok) return row

          return {
            ...row,
            fileName: itemResult.fileName,
            altText: itemResult.altText ?? '',
            caption: itemResult.caption ?? '',
            siteId: itemResult.siteId ?? '',
          }
        }),
      )
    })
  }

  const successfulRows = result?.ok ? result.results.filter((row) => row.ok) : []
  const failedRows = result?.ok ? result.results.filter((row) => !row.ok) : []
  const itemResultsById = result?.ok ? resultByAssetId(result.results) : null

  return (
    <form className="ab-form" onSubmit={onSubmit} noValidate>
      <section className="ab-panel">
        <h2 className="ab-heading">Batch Metadata Editor</h2>
        <p className="ab-subtext">
          Update alt text, captions, titles, and site association for multiple uploaded assets in one save run.
        </p>

        {result ? (
          result.ok ? (
            <p className={`ab-feedback ${result.failedCount === 0 ? 'ab-feedback--ok' : 'ab-feedback--warn'}`} role="status" aria-live="polite">
              Saved {result.successCount}/{result.total} assets. {result.failedCount} failed.
            </p>
          ) : (
            <p className="ab-feedback ab-feedback--error" role="status" aria-live="polite">
              Save failed ({result.phase}): {result.error}
            </p>
          )
        ) : null}

        <div className="ab-actions">
          <button type="submit" className="ab-btn ab-btn--primary" disabled={isPending || rows.length === 0}>
            {isPending ? 'Saving...' : 'Save all metadata changes'}
          </button>
          <Link href="/admin/assets" className="ab-btn ab-btn--ghost">Back to asset library</Link>
          {/* Future bulk tagging/categorization controls can attach in this batch action row. */}
        </div>
      </section>

      <section className="ab-grid-wrap" aria-live="polite">
        {rows.length === 0 ? (
          <p className="ab-empty">No assets selected for batch editing.</p>
        ) : (
          <div className="ab-grid">
            {rows.map((row) => {
              const itemResult = itemResultsById?.get(row.assetId) ?? null
              const itemStatusClass =
                !itemResult ? 'ab-item-status'
                  : itemResult.ok ? 'ab-item-status ab-item-status--ok'
                    : 'ab-item-status ab-item-status--error'

              return (
                <article key={row.assetId} className="ab-card">
                  <div className="ab-card__preview-wrap">
                    {row.publicUrl ? (
                      <img src={row.publicUrl} alt={row.altText || row.fileName} className="ab-card__preview" />
                    ) : (
                      <div className="ab-card__preview ab-card__preview--fallback">No preview</div>
                    )}
                  </div>

                  <p className="ab-card__id">Asset ID: {row.assetId}</p>

                  <div className="ab-field">
                    <label className="ab-label" htmlFor={`file-${row.assetId}`}>Title / file name</label>
                    <input
                      id={`file-${row.assetId}`}
                      type="text"
                      value={row.fileName}
                      onChange={(event) => updateRow(row.assetId, 'fileName', event.target.value)}
                      className="ab-input"
                      disabled={isPending}
                      required
                    />
                  </div>

                  <div className="ab-field">
                    <label className="ab-label" htmlFor={`alt-${row.assetId}`}>Alt text</label>
                    <textarea
                      id={`alt-${row.assetId}`}
                      value={row.altText}
                      onChange={(event) => updateRow(row.assetId, 'altText', event.target.value)}
                      className="ab-textarea"
                      rows={3}
                      disabled={isPending}
                    />
                  </div>

                  <div className="ab-field">
                    <label className="ab-label" htmlFor={`caption-${row.assetId}`}>Caption</label>
                    <textarea
                      id={`caption-${row.assetId}`}
                      value={row.caption}
                      onChange={(event) => updateRow(row.assetId, 'caption', event.target.value)}
                      className="ab-textarea"
                      rows={3}
                      disabled={isPending}
                    />
                  </div>

                  <div className="ab-field">
                    <label className="ab-label" htmlFor={`site-${row.assetId}`}>Site association</label>
                    <select
                      id={`site-${row.assetId}`}
                      value={row.siteId}
                      onChange={(event) => updateRow(row.assetId, 'siteId', event.target.value)}
                      className="ab-input"
                      disabled={isPending}
                    >
                      <option value="">No site association</option>
                      {sortedSites.map((site) => (
                        <option key={site.id} value={site.id}>
                          {site.name} ({site.slug}) - {site.status}
                        </option>
                      ))}
                    </select>
                  </div>

                  <p className={itemStatusClass}>
                    {!itemResult
                      ? 'Not saved in this run yet.'
                      : itemResult.ok
                        ? `Saved ${formatTimestamp(itemResult.updatedAt)}.`
                        : `Failed (${itemResult.phase}): ${itemResult.error}`}
                  </p>

                  <p className="ab-card__detail-link-wrap">
                    <Link href={`/admin/assets/${row.assetId}`} className="ab-card__detail-link">
                      Open detail page
                    </Link>
                  </p>
                </article>
              )
            })}
          </div>
        )}
      </section>

      {result?.ok && failedRows.length > 0 ? (
        <section className="ab-panel ab-panel--errors">
          <h3 className="ab-heading">Failed assets</h3>
          <ul className="ab-list">
            {failedRows.map((row) => (
              <li key={row.assetId}>{row.assetId}: {row.error}</li>
            ))}
          </ul>
        </section>
      ) : null}

      {result?.ok && successfulRows.length > 0 ? (
        <section className="ab-panel">
          <h3 className="ab-heading">Successful updates</h3>
          <ul className="ab-list">
            {successfulRows.map((row) => (
              <li key={row.assetId}>{row.assetId}: {row.fileName}</li>
            ))}
          </ul>
        </section>
      ) : null}

      <style>{`
        .ab-form {
          display: flex;
          flex-direction: column;
          gap: 1rem;
        }

        .ab-panel {
          border: 1px solid var(--shelly-color-border, #e0e0e0);
          border-radius: 8px;
          background: #fff;
          padding: 0.9rem;
          display: flex;
          flex-direction: column;
          gap: 0.6rem;
        }

        .ab-panel--errors {
          border-color: #e2bcbc;
          background: #fff9f9;
        }

        .ab-heading {
          margin: 0;
          font-size: 1rem;
          color: var(--shelly-color-primary, #1a1a2e);
        }

        .ab-subtext,
        .ab-empty {
          margin: 0;
          color: #666;
          font-size: 0.86rem;
        }

        .ab-actions {
          display: flex;
          flex-wrap: wrap;
          gap: 0.55rem;
        }

        .ab-btn {
          border: 1px solid transparent;
          border-radius: 6px;
          padding: 0.48rem 0.82rem;
          font-size: 0.86rem;
          font-weight: 600;
          text-decoration: none;
          cursor: pointer;
          display: inline-flex;
          align-items: center;
          justify-content: center;
        }

        .ab-btn--primary {
          border-color: var(--shelly-color-accent, #0066cc);
          background: var(--shelly-color-accent, #0066cc);
          color: #fff;
        }

        .ab-btn--ghost {
          border-color: #d2d2d2;
          background: #fff;
          color: #333;
        }

        .ab-btn:disabled {
          opacity: 0.6;
          cursor: not-allowed;
        }

        .ab-feedback {
          margin: 0;
          border-radius: 6px;
          padding: 0.55rem 0.7rem;
          border: 1px solid transparent;
          font-size: 0.84rem;
        }

        .ab-feedback--ok {
          border-color: #acd8b1;
          background: #f3fbf4;
          color: #1a5724;
        }

        .ab-feedback--warn {
          border-color: #e5d3a1;
          background: #fffaf0;
          color: #71510c;
        }

        .ab-feedback--error {
          border-color: #e5b4b4;
          background: #fff7f7;
          color: #8f2323;
        }

        .ab-grid-wrap {
          border: 1px solid var(--shelly-color-border, #e0e0e0);
          border-radius: 8px;
          background: #fff;
          padding: 0.9rem;
        }

        .ab-grid {
          display: grid;
          gap: 0.85rem;
          grid-template-columns: repeat(auto-fill, minmax(300px, 1fr));
        }

        .ab-card {
          border: 1px solid #e6e6e6;
          border-radius: 8px;
          padding: 0.7rem;
          background: #fff;
          display: flex;
          flex-direction: column;
          gap: 0.55rem;
        }

        .ab-card__preview-wrap {
          border: 1px solid #ececec;
          border-radius: 6px;
          overflow: hidden;
          background: #f8f8f8;
        }

        .ab-card__preview {
          display: block;
          width: 100%;
          height: 160px;
          object-fit: cover;
        }

        .ab-card__preview--fallback {
          display: grid;
          place-items: center;
          color: #777;
          font-size: 0.85rem;
        }

        .ab-card__id {
          margin: 0;
          font-size: 0.76rem;
          color: #666;
          overflow-wrap: anywhere;
        }

        .ab-field {
          display: flex;
          flex-direction: column;
          gap: 0.32rem;
        }

        .ab-label {
          font-size: 0.74rem;
          text-transform: uppercase;
          letter-spacing: 0.04em;
          font-weight: 600;
          color: #666;
        }

        .ab-input,
        .ab-textarea {
          border: 1px solid #d3d3d3;
          border-radius: 6px;
          padding: 0.52rem 0.62rem;
          font-size: 0.86rem;
          color: #222;
          background: #fff;
        }

        .ab-input:focus,
        .ab-textarea:focus {
          outline: none;
          border-color: var(--shelly-color-accent, #0066cc);
          box-shadow: 0 0 0 2px rgba(0, 102, 204, 0.14);
        }

        .ab-item-status {
          margin: 0;
          font-size: 0.79rem;
          color: #666;
        }

        .ab-item-status--ok {
          color: #1a5724;
        }

        .ab-item-status--error {
          color: #8f2323;
        }

        .ab-card__detail-link-wrap {
          margin: 0;
        }

        .ab-card__detail-link {
          color: var(--shelly-color-accent, #0066cc);
          text-decoration: none;
          font-size: 0.82rem;
          font-weight: 600;
        }

        .ab-card__detail-link:hover {
          text-decoration: underline;
        }

        .ab-list {
          margin: 0;
          padding-left: 1rem;
          color: #333;
          font-size: 0.84rem;
          display: flex;
          flex-direction: column;
          gap: 0.35rem;
        }
      `}</style>
    </form>
  )
}
