'use client'

import Link from 'next/link'
import { useMemo, useState, useTransition } from 'react'
import { saveLayoutAndAssets } from '@/app/admin/actions/save-layout-assets'
import type { SaveLayoutAssetsResult } from '@/app/admin/actions/save-layout-assets'
import type {
  AssetOption,
  LayoutAssetsEditorData,
  LayoutSlotOption,
} from '@/lib/admin/layout-assets'

interface LayoutAssetsFormProps {
  data: LayoutAssetsEditorData
}

type AssetSort = 'newest' | 'filename'

function formatAssetMeta(asset: AssetOption): string {
  const dims = asset.widthPx && asset.heightPx ? `${asset.widthPx}x${asset.heightPx}` : 'Unknown size'
  const site = asset.siteLabel ? ` | ${asset.siteLabel}` : ''
  return `${dims}${site}`
}

function formatCreatedAt(value: string | null): string {
  if (!value) return 'Unknown'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return 'Unknown'
  return date.toLocaleString()
}

function minBlocksLabel(slot: LayoutSlotOption): string | null {
  const minBlocks = slot.slotConfig.min_blocks
  return typeof minBlocks === 'number' ? String(minBlocks) : null
}

export function LayoutAssetsForm({ data }: LayoutAssetsFormProps) {
  const [selectedLayoutId, setSelectedLayoutId] = useState<string>(data.currentLayoutId ?? '')
  const [openPickerSlotKey, setOpenPickerSlotKey] = useState<string | null>(null)
  const [assetSearch, setAssetSearch] = useState<string>('')
  const [assetSort, setAssetSort] = useState<AssetSort>('newest')
  const [assetSiteFilter, setAssetSiteFilter] = useState<string>('all')
  const [slotSelections, setSlotSelections] = useState<Record<string, string>>(() => {
    const initial: Record<string, string> = {}
    for (const row of data.slotAssetSelections) {
      initial[row.slotKey] = row.assetId ?? ''
    }
    return initial
  })

  const [saveResult, setSaveResult] = useState<SaveLayoutAssetsResult | null>(null)
  const [isPending, startTransition] = useTransition()

  const slots = useMemo(() => {
    if (!selectedLayoutId) return []
    return data.slots.filter((slot) => slot.layoutId === selectedLayoutId)
  }, [data.slots, selectedLayoutId])

  const activeLayouts = useMemo(
    () => data.layouts.filter((layout) => layout.isActive),
    [data.layouts]
  )

  const selectedLayout = useMemo(
    () => activeLayouts.find((layout) => layout.id === selectedLayoutId) ?? null,
    [activeLayouts, selectedLayoutId]
  )

  const assetsById = useMemo(() => {
    const map = new Map<string, AssetOption>()
    for (const asset of data.assets) {
      map.set(asset.id, asset)
    }
    return map
  }, [data.assets])

  const availableSiteLabels = useMemo(() => {
    return Array.from(new Set(
      data.assets
        .map((asset) => asset.siteLabel?.trim())
        .filter((label): label is string => Boolean(label)),
    )).sort((a, b) => a.localeCompare(b))
  }, [data.assets])

  const filteredAssets = useMemo(() => {
    const query = assetSearch.trim().toLowerCase()

    let rows = data.assets.filter((asset) => {
      if (assetSiteFilter !== 'all') {
        if (assetSiteFilter === '__none__') {
          if (asset.siteLabel) return false
        } else if (asset.siteLabel !== assetSiteFilter) {
          return false
        }
      }

      if (!query) return true

      const haystack = [asset.fileName, asset.altText ?? '', asset.caption ?? '']
        .join(' ')
        .toLowerCase()

      return haystack.includes(query)
    })

    rows = rows.sort((a, b) => {
      if (assetSort === 'filename') {
        return a.fileName.localeCompare(b.fileName)
      }

      const aMs = a.createdAt ? new Date(a.createdAt).getTime() : 0
      const bMs = b.createdAt ? new Date(b.createdAt).getTime() : 0
      if (aMs !== bMs) return bMs - aMs
      return a.fileName.localeCompare(b.fileName)
    })

    return rows
  }, [assetSearch, assetSiteFilter, assetSort, data.assets])

  const requiredCount = slots.filter((slot) => slot.isRequired).length
  const withAssetCount = slots.filter((slot) => {
    if (slot.slotType !== 'media' && slot.slotType !== 'mixed') return false
    return Boolean(slotSelections[slot.slotKey])
  }).length

  function handleSlotAssetChange(slotKey: string, assetId: string) {
    setSlotSelections((prev) => ({
      ...prev,
      [slotKey]: assetId,
    }))
  }

  function closePicker() {
    setOpenPickerSlotKey(null)
    setAssetSearch('')
    setAssetSiteFilter('all')
    setAssetSort('newest')
  }

  function handleSave(event: React.FormEvent) {
    event.preventDefault()
    setSaveResult(null)

    if (!selectedLayoutId) {
      setSaveResult({ ok: false, error: 'Select a layout before saving.', phase: 'validation' })
      return
    }

    const payload = slots
      .filter((slot) => slot.slotType === 'media' || slot.slotType === 'mixed')
      .map((slot) => ({
        slotKey: slot.slotKey,
        assetId: (slotSelections[slot.slotKey] ?? '').trim() || null,
      }))

    startTransition(async () => {
      const result = await saveLayoutAndAssets({
        versionId: data.versionId,
        layoutId: selectedLayoutId,
        slotAssetSelections: payload,
      })
      setSaveResult(result)
    })
  }

  return (
    <form onSubmit={handleSave} className="la-form" noValidate>
      <section className="la-section">
        <h2 className="la-heading">Layout Selection</h2>
        <p className="la-subtext">
          Choose the presentation template first. Slot requirements and media targets update from this selection.
        </p>

        <div className="la-field">
          <label htmlFor="la-layout" className="la-label">Active layout</label>
          <select
            id="la-layout"
            className="la-select"
            value={selectedLayoutId}
            onChange={(event) => {
              setSelectedLayoutId(event.target.value)
              setSaveResult(null)
            }}
            disabled={isPending}
          >
            <option value="">Select a layout</option>
            {activeLayouts.map((layout) => (
              <option key={layout.id} value={layout.id}>
                {layout.name} ({layout.layoutKey}) {layout.isRenderable ? '[shared renderer]' : '[fallback]'}
              </option>
            ))}
          </select>
        </div>

        <div className="la-layout-grid" role="list" aria-label="Layout options">
          {activeLayouts.map((layout) => {
            const isSelected = layout.id === selectedLayoutId
            const description = layout.rendererDescription ?? layout.description ?? 'No description available.'
            const visualSummary = layout.rendererVisualSummary.length > 0
              ? layout.rendererVisualSummary
              : ['Header + content stack', 'Slots render in order', 'Uses fallback renderer']

            return (
              <article
                key={layout.id}
                role="listitem"
                className={`la-layout-card ${isSelected ? 'la-layout-card--selected' : ''}`}
              >
                <div className="la-layout-card__top">
                  <h3 className="la-layout-card__title">{layout.name}</h3>
                  <span className={`la-layout-card__status ${layout.isRenderable ? 'la-layout-card__status--native' : 'la-layout-card__status--fallback'}`}>
                    {layout.isRenderable ? 'Renderable now' : 'Fallback only'}
                  </span>
                </div>

                <p className="la-layout-card__key">{layout.layoutKey}</p>
                <p className="la-layout-card__desc">{description}</p>

                <div className="la-layout-card__mini" aria-hidden>
                  {visualSummary.map((line, index) => (
                    <div key={`${layout.layoutKey}-${index}`} className="la-layout-card__mini-row">
                      <span className="la-layout-card__mini-dot" />
                      <span>{line}</span>
                    </div>
                  ))}
                </div>

                <button
                  type="button"
                  className="la-btn la-btn--ghost"
                  onClick={() => {
                    setSelectedLayoutId(layout.id)
                    setSaveResult(null)
                  }}
                  disabled={isPending}
                >
                  {isSelected ? 'Selected' : 'Choose layout'}
                </button>
              </article>
            )
          })}
        </div>

        {selectedLayout && !selectedLayout.isRenderable && (
          <p className="la-layout-warning" role="status" aria-live="polite">
            This layout currently uses shared fallback rendering in preview. Choose a "Renderable now" option for dedicated layout chrome.
          </p>
        )}
      </section>

      <section className="la-section">
        <h2 className="la-heading">Slot Asset Mapping</h2>
        <p className="la-subtext">
          For each media-capable slot, assign an existing image asset or leave it empty when optional.
        </p>

        {!selectedLayoutId ? (
          <p className="la-empty">Select a layout to load its slot list.</p>
        ) : slots.length === 0 ? (
          <p className="la-empty">This layout has no slots configured.</p>
        ) : (
          <>
            <p className="la-progress">
              Media slots with selected assets: <strong>{withAssetCount}</strong>
              {' '}of{' '}
              <strong>{slots.filter((slot) => slot.slotType !== 'content').length}</strong>
              {' '}| Required slots: <strong>{requiredCount}</strong>
            </p>

            <div className="la-slots">
              {slots.map((slot) => {
                const isMedia = slot.slotType === 'media' || slot.slotType === 'mixed'
                const minBlocks = minBlocksLabel(slot)
                const selectedAssetId = slotSelections[slot.slotKey] ?? ''
                const selectedAsset = selectedAssetId ? assetsById.get(selectedAssetId) ?? null : null
                const isPickerOpen = openPickerSlotKey === slot.slotKey

                return (
                  <article key={slot.id} className="la-slot-card">
                    <header className="la-slot-card__header">
                      <h3 className="la-slot-card__title">{slot.slotName}</h3>
                      <div className="la-slot-card__badges">
                        <span className="la-badge">{slot.slotKey}</span>
                        <span className="la-badge">{slot.slotType}</span>
                        {slot.isRequired && <span className="la-badge la-badge--required">required</span>}
                      </div>
                    </header>

                    {minBlocks && (
                      <p className="la-slot-card__meta">Minimum blocks: {minBlocks}</p>
                    )}

                    {isMedia ? (
                      <div className="la-field">
                        <label className="la-label">Assigned asset</label>

                        {selectedAsset ? (
                          <div className="la-current-asset" role="status" aria-live="polite">
                            <div className="la-current-asset__thumb-wrap">
                              {selectedAsset.publicUrl ? (
                                <img
                                  src={selectedAsset.publicUrl}
                                  alt={selectedAsset.altText ?? selectedAsset.fileName}
                                  className="la-current-asset__thumb"
                                />
                              ) : (
                                <div className="la-current-asset__no-thumb">No preview</div>
                              )}
                            </div>
                            <div className="la-current-asset__content">
                              <p className="la-current-asset__name">{selectedAsset.fileName}</p>
                              <p className="la-current-asset__meta">{formatAssetMeta(selectedAsset)}</p>
                              {selectedAsset.altText ? (
                                <p className="la-current-asset__meta">Alt: {selectedAsset.altText}</p>
                              ) : null}
                              {selectedAsset.caption ? (
                                <p className="la-current-asset__meta">Caption: {selectedAsset.caption}</p>
                              ) : null}
                            </div>
                          </div>
                        ) : (
                          <p className="la-empty">No asset assigned.</p>
                        )}

                        <div className="la-slot-actions">
                          <button
                            type="button"
                            className="la-btn la-btn--ghost"
                            onClick={() => {
                              setOpenPickerSlotKey(slot.slotKey)
                              setSaveResult(null)
                            }}
                            disabled={isPending || data.assets.length === 0}
                          >
                            {selectedAsset ? 'Replace asset' : 'Assign asset'}
                          </button>
                          <button
                            type="button"
                            className="la-btn la-btn--danger"
                            onClick={() => {
                              handleSlotAssetChange(slot.slotKey, '')
                              setSaveResult(null)
                            }}
                            disabled={isPending || !selectedAsset}
                          >
                            Remove asset
                          </button>
                        </div>

                        {data.assets.length === 0 ? (
                          <p className="la-empty">No assets uploaded yet. Upload images first, then assign them here.</p>
                        ) : null}

                        {isPickerOpen && data.assets.length > 0 ? (
                          <div className="la-picker" role="region" aria-label={`Asset picker for ${slot.slotName}`}>
                            <div className="la-picker__controls">
                              <div className="la-field">
                                <label htmlFor={`picker-search-${slot.slotKey}`} className="la-label">Search</label>
                                <input
                                  id={`picker-search-${slot.slotKey}`}
                                  type="search"
                                  value={assetSearch}
                                  onChange={(event) => setAssetSearch(event.target.value)}
                                  className="la-input"
                                  placeholder="Search filename, alt text, or caption"
                                />
                              </div>

                              <div className="la-picker__selects">
                                <div className="la-field">
                                  <label htmlFor={`picker-sort-${slot.slotKey}`} className="la-label">Sort</label>
                                  <select
                                    id={`picker-sort-${slot.slotKey}`}
                                    className="la-select"
                                    value={assetSort}
                                    onChange={(event) => setAssetSort(event.target.value as AssetSort)}
                                  >
                                    <option value="newest">Newest</option>
                                    <option value="filename">Filename</option>
                                  </select>
                                </div>

                                <div className="la-field">
                                  <label htmlFor={`picker-site-${slot.slotKey}`} className="la-label">Site</label>
                                  <select
                                    id={`picker-site-${slot.slotKey}`}
                                    className="la-select"
                                    value={assetSiteFilter}
                                    onChange={(event) => setAssetSiteFilter(event.target.value)}
                                  >
                                    <option value="all">All</option>
                                    {availableSiteLabels.map((label) => (
                                      <option key={label} value={label}>{label}</option>
                                    ))}
                                    <option value="__none__">No site label</option>
                                  </select>
                                </div>
                              </div>
                            </div>

                            {filteredAssets.length === 0 ? (
                              <p className="la-empty">No assets match your current search or filters.</p>
                            ) : (
                              <div className="la-picker-grid">
                                {filteredAssets.map((asset) => {
                                  const isSelected = asset.id === selectedAssetId

                                  return (
                                    <article key={asset.id} className={`la-picker-card ${isSelected ? 'la-picker-card--selected' : ''}`}>
                                      <div className="la-picker-card__thumb-wrap">
                                        {asset.publicUrl ? (
                                          <img
                                            src={asset.publicUrl}
                                            alt={asset.altText ?? asset.fileName}
                                            className="la-picker-card__thumb"
                                          />
                                        ) : (
                                          <div className="la-picker-card__no-thumb">No preview</div>
                                        )}
                                      </div>

                                      <div className="la-picker-card__content">
                                        <p className="la-picker-card__name">{asset.fileName}</p>
                                        <p className="la-picker-card__meta">{formatAssetMeta(asset)}</p>
                                        {asset.altText ? <p className="la-picker-card__meta">Alt: {asset.altText}</p> : null}
                                        {asset.caption ? <p className="la-picker-card__meta">Caption: {asset.caption}</p> : null}
                                        <p className="la-picker-card__meta">Uploaded: {formatCreatedAt(asset.createdAt)}</p>
                                      </div>

                                      <button
                                        type="button"
                                        className="la-btn la-btn--primary"
                                        onClick={() => {
                                          handleSlotAssetChange(slot.slotKey, asset.id)
                                          setSaveResult(null)
                                          closePicker()
                                        }}
                                      >
                                        {selectedAsset ? 'Replace with this asset' : 'Assign this asset'}
                                      </button>
                                    </article>
                                  )
                                })}
                              </div>
                            )}

                            <div className="la-picker__footer">
                              <button type="button" className="la-btn la-btn--ghost" onClick={closePicker}>
                                Close picker
                              </button>
                            </div>
                          </div>
                        ) : null}
                      </div>
                    ) : (
                      <p className="la-slot-card__meta">
                        Content-only slot. Asset assignment is not applicable.
                      </p>
                    )}
                  </article>
                )
              })}
            </div>
          </>
        )}
      </section>

      <section className="la-section la-section--actions">
        <h2 className="la-heading">Save</h2>

        {saveResult && (
          <p className={`la-feedback ${saveResult.ok ? 'la-feedback--ok' : 'la-feedback--error'}`} role="status" aria-live="polite">
            {saveResult.ok
              ? 'Saved. Layout and slot asset selections were persisted successfully.'
              : `Save failed: ${saveResult.error}`}
          </p>
        )}

        <div className="la-actions">
          <button type="submit" className="la-btn la-btn--primary" disabled={isPending}>
            {isPending ? 'Saving...' : 'Save layout and assets'}
          </button>
          <Link
            href={`/admin/article-versions/${data.versionId}/preview`}
            prefetch={false}
            className="la-btn la-btn--ghost"
          >
            Open final preview
          </Link>
          <Link href={`/admin/article-versions/${data.versionId}/proofread`} className="la-btn la-btn--ghost">
            Back to draft review
          </Link>
        </div>

        <p className="la-next">
          Next: preview will attach to this saved layout and slot mapping using shared renderer assembly.
        </p>
      </section>

      <style>{`
        .la-form {
          display: flex;
          flex-direction: column;
          gap: 1rem;
        }

        .la-section {
          border: 1px solid var(--shelly-color-border, #e0e0e0);
          border-radius: 8px;
          background: #fff;
          padding: 1rem;
          display: flex;
          flex-direction: column;
          gap: 0.75rem;
        }

        .la-section--actions {
          margin-bottom: 1rem;
        }

        .la-heading {
          margin: 0;
          font-size: 1rem;
          font-weight: 700;
          color: var(--shelly-color-primary, #1a1a2e);
        }

        .la-subtext,
        .la-next,
        .la-empty,
        .la-progress,
        .la-slot-card__meta {
          margin: 0;
          font-size: 0.85rem;
          color: #666;
        }

        .la-field {
          display: flex;
          flex-direction: column;
          gap: 0.35rem;
        }

        .la-input {
          border: 1px solid #cfcfcf;
          border-radius: 5px;
          padding: 0.5rem 0.65rem;
          font-size: 0.9rem;
          background: #fff;
          color: #222;
        }

        .la-input:focus {
          outline: none;
          border-color: var(--shelly-color-accent, #0066cc);
          box-shadow: 0 0 0 2px rgba(0, 102, 204, 0.15);
        }

        .la-label {
          font-size: 0.75rem;
          font-weight: 600;
          text-transform: uppercase;
          letter-spacing: 0.04em;
          color: #666;
        }

        .la-select {
          border: 1px solid #cfcfcf;
          border-radius: 5px;
          padding: 0.5rem 0.65rem;
          font-size: 0.9rem;
          background: #fff;
          color: #222;
        }

        .la-select:focus {
          outline: none;
          border-color: var(--shelly-color-accent, #0066cc);
          box-shadow: 0 0 0 2px rgba(0, 102, 204, 0.15);
        }

        .la-slots {
          display: grid;
          grid-template-columns: repeat(auto-fit, minmax(260px, 1fr));
          gap: 0.75rem;
        }

        .la-layout-grid {
          display: grid;
          grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
          gap: 0.65rem;
        }

        .la-layout-card {
          border: 1px solid #dbe3ea;
          border-radius: 8px;
          background: #f8fbfd;
          padding: 0.7rem;
          display: flex;
          flex-direction: column;
          gap: 0.45rem;
        }

        .la-layout-card--selected {
          border-color: #1f5d78;
          box-shadow: 0 0 0 2px rgba(31, 93, 120, 0.16);
          background: #f5fbff;
        }

        .la-layout-card__top {
          display: flex;
          justify-content: space-between;
          gap: 0.45rem;
          align-items: flex-start;
        }

        .la-layout-card__title {
          margin: 0;
          font-size: 0.92rem;
          color: #132531;
        }

        .la-layout-card__status {
          border-radius: 999px;
          padding: 0.15rem 0.5rem;
          font-size: 0.66rem;
          font-weight: 700;
          text-transform: uppercase;
          letter-spacing: 0.04em;
          white-space: nowrap;
        }

        .la-layout-card__status--native {
          background: #e7f6ec;
          color: #21683b;
        }

        .la-layout-card__status--fallback {
          background: #fdf1e1;
          color: #8a5b1a;
        }

        .la-layout-card__key {
          margin: 0;
          font-size: 0.74rem;
          color: #4d6272;
          font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
        }

        .la-layout-card__desc {
          margin: 0;
          font-size: 0.79rem;
          color: #425665;
        }

        .la-layout-card__mini {
          border: 1px dashed #cad6df;
          border-radius: 6px;
          padding: 0.5rem;
          display: flex;
          flex-direction: column;
          gap: 0.35rem;
          background: #fff;
        }

        .la-layout-card__mini-row {
          display: flex;
          align-items: center;
          gap: 0.45rem;
          font-size: 0.74rem;
          color: #334a59;
        }

        .la-layout-card__mini-dot {
          width: 7px;
          height: 7px;
          border-radius: 999px;
          background: #337096;
          flex-shrink: 0;
        }

        .la-layout-warning {
          margin: 0;
          border: 1px solid #efcfb6;
          background: #fff9f2;
          color: #7a4a1f;
          border-radius: 6px;
          padding: 0.55rem 0.65rem;
          font-size: 0.82rem;
        }

        .la-slot-card {
          border: 1px solid #e4e4e4;
          border-radius: 6px;
          padding: 0.75rem;
          display: flex;
          flex-direction: column;
          gap: 0.6rem;
          background: #fafafa;
        }

        .la-slot-card__header {
          display: flex;
          flex-direction: column;
          gap: 0.45rem;
        }

        .la-slot-card__title {
          margin: 0;
          font-size: 0.95rem;
          font-weight: 600;
          color: #1f1f1f;
        }

        .la-slot-card__badges {
          display: flex;
          flex-wrap: wrap;
          gap: 0.3rem;
        }

        .la-badge {
          display: inline-block;
          border-radius: 999px;
          padding: 0.1rem 0.5rem;
          font-size: 0.7rem;
          background: #ecf2f7;
          color: #345;
          font-weight: 600;
          text-transform: lowercase;
        }

        .la-badge--required {
          background: #fff4db;
          color: #8a5a00;
        }

        .la-actions {
          display: flex;
          flex-wrap: wrap;
          gap: 0.6rem;
        }

        .la-slot-actions {
          display: flex;
          flex-wrap: wrap;
          gap: 0.5rem;
        }

        .la-current-asset {
          border: 1px solid #d9e7ef;
          background: #f8fcff;
          border-radius: 6px;
          padding: 0.55rem;
          display: grid;
          grid-template-columns: 88px 1fr;
          gap: 0.55rem;
          align-items: start;
        }

        .la-current-asset__thumb-wrap {
          width: 88px;
          height: 88px;
          border-radius: 6px;
          border: 1px solid #d2dbe1;
          background: #fff;
          overflow: hidden;
        }

        .la-current-asset__thumb {
          width: 100%;
          height: 100%;
          object-fit: cover;
        }

        .la-current-asset__no-thumb {
          width: 100%;
          height: 100%;
          display: flex;
          align-items: center;
          justify-content: center;
          font-size: 0.72rem;
          color: #666;
          text-align: center;
          padding: 0.25rem;
        }

        .la-current-asset__content {
          display: flex;
          flex-direction: column;
          gap: 0.2rem;
        }

        .la-current-asset__name {
          margin: 0;
          font-size: 0.85rem;
          font-weight: 700;
          color: #223;
        }

        .la-current-asset__meta {
          margin: 0;
          font-size: 0.78rem;
          color: #4d5560;
        }

        .la-picker {
          border: 1px solid #d4e0e8;
          background: #f7fbfd;
          border-radius: 8px;
          padding: 0.7rem;
          display: flex;
          flex-direction: column;
          gap: 0.7rem;
        }

        .la-picker__controls {
          display: flex;
          flex-direction: column;
          gap: 0.6rem;
        }

        .la-picker__selects {
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 0.55rem;
        }

        .la-picker-grid {
          display: grid;
          grid-template-columns: repeat(auto-fit, minmax(190px, 1fr));
          gap: 0.6rem;
          max-height: 440px;
          overflow: auto;
          padding-right: 0.15rem;
        }

        .la-picker-card {
          border: 1px solid #d8e0e7;
          border-radius: 8px;
          background: #fff;
          padding: 0.55rem;
          display: flex;
          flex-direction: column;
          gap: 0.45rem;
        }

        .la-picker-card--selected {
          border-color: #1f5d78;
          box-shadow: 0 0 0 2px rgba(31, 93, 120, 0.15);
        }

        .la-picker-card__thumb-wrap {
          width: 100%;
          aspect-ratio: 4 / 3;
          border-radius: 6px;
          border: 1px solid #d5dde3;
          overflow: hidden;
          background: #f5f5f5;
        }

        .la-picker-card__thumb {
          width: 100%;
          height: 100%;
          object-fit: cover;
        }

        .la-picker-card__no-thumb {
          width: 100%;
          height: 100%;
          display: flex;
          align-items: center;
          justify-content: center;
          color: #666;
          font-size: 0.8rem;
        }

        .la-picker-card__content {
          display: flex;
          flex-direction: column;
          gap: 0.15rem;
        }

        .la-picker-card__name {
          margin: 0;
          font-size: 0.82rem;
          font-weight: 700;
          color: #1f2a33;
          word-break: break-word;
        }

        .la-picker-card__meta {
          margin: 0;
          font-size: 0.74rem;
          color: #5a6470;
          word-break: break-word;
        }

        .la-picker__footer {
          display: flex;
          justify-content: flex-end;
        }

        .la-selected-asset {
          margin-top: 0.45rem;
          padding: 0.5rem;
          border: 1px solid #d9e7ef;
          background: #f8fcff;
          border-radius: 6px;
          display: flex;
          flex-direction: column;
          gap: 0.35rem;
        }

        .la-selected-asset__text {
          margin: 0;
          font-size: 0.8rem;
          color: #345;
        }

        .la-selected-asset__thumb {
          width: 100%;
          max-width: 220px;
          border-radius: 4px;
          border: 1px solid #d7d7d7;
          object-fit: cover;
          max-height: 120px;
          background: #fff;
        }

        .la-btn {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          text-decoration: none;
          border-radius: 6px;
          font-size: 0.86rem;
          font-weight: 600;
          padding: 0.52rem 0.9rem;
          border: 1px solid transparent;
          cursor: pointer;
        }

        .la-btn--primary {
          background: #1f5d78;
          color: #fff;
          border-color: #1f5d78;
        }

        .la-btn--ghost {
          background: #fff;
          color: #1f5d78;
          border-color: #1f5d78;
        }

        .la-btn--danger {
          background: #fff;
          color: #a12a2a;
          border-color: #a12a2a;
        }

        .la-btn:disabled {
          opacity: 0.65;
          cursor: not-allowed;
        }

        .la-feedback {
          margin: 0;
          padding: 0.55rem 0.7rem;
          border-radius: 6px;
          font-size: 0.85rem;
          font-weight: 500;
        }

        .la-feedback--ok {
          background: #e8f5e9;
          color: #1b5e20;
        }

        .la-feedback--error {
          background: #fdecea;
          color: #b3261e;
        }

        @media (max-width: 700px) {
          .la-current-asset {
            grid-template-columns: 1fr;
          }

          .la-current-asset__thumb-wrap {
            width: 100%;
            height: auto;
            aspect-ratio: 4 / 3;
          }

          .la-picker__selects {
            grid-template-columns: 1fr;
          }
        }
      `}</style>
    </form>
  )
}
