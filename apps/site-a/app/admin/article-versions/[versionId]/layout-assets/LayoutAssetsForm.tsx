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

function assetLabel(asset: AssetOption): string {
  const size = asset.widthPx && asset.heightPx ? ` - ${asset.widthPx}x${asset.heightPx}` : ''
  return `${asset.fileName}${size}`
}

function minBlocksLabel(slot: LayoutSlotOption): string | null {
  const minBlocks = slot.slotConfig.min_blocks
  return typeof minBlocks === 'number' ? String(minBlocks) : null
}

export function LayoutAssetsForm({ data }: LayoutAssetsFormProps) {
  const [selectedLayoutId, setSelectedLayoutId] = useState<string>(data.currentLayoutId ?? '')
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
            {data.layouts
              .filter((layout) => layout.isActive)
              .map((layout) => (
                <option key={layout.id} value={layout.id}>
                  {layout.name} ({layout.layoutKey})
                </option>
              ))}
          </select>
        </div>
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
                        <label htmlFor={`slot-${slot.slotKey}`} className="la-label">
                          Assigned asset
                        </label>
                        <select
                          id={`slot-${slot.slotKey}`}
                          className="la-select"
                          value={slotSelections[slot.slotKey] ?? ''}
                          onChange={(event) => handleSlotAssetChange(slot.slotKey, event.target.value)}
                          disabled={isPending}
                        >
                          <option value="">None</option>
                          {data.assets.map((asset) => (
                            <option key={asset.id} value={asset.id}>
                              {assetLabel(asset)}
                            </option>
                          ))}
                        </select>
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
          <Link href={`/admin/article-versions/${data.versionId}/preview`} className="la-btn la-btn--ghost">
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
      `}</style>
    </form>
  )
}
