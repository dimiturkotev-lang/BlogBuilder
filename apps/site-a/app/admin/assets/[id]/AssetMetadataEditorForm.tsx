'use client'

import { useMemo, useState, useTransition } from 'react'
import {
  saveAssetMetadata,
  type UpdateAssetMetadataActionResult,
} from '@/app/admin/actions/update-asset-metadata'

interface SiteOption {
  id: string
  slug: string
  name: string
  status: 'active' | 'inactive' | 'archived'
}

interface AssetMetadataEditorFormProps {
  assetId: string
  initialFileName: string
  initialAltText: string | null
  initialCaption: string | null
  initialSiteId: string | null
  sites: SiteOption[]
}

function formatTimestamp(value: string | null): string {
  if (!value) return 'just now'
  const parsed = new Date(value)
  if (Number.isNaN(parsed.getTime())) return value
  return parsed.toLocaleString()
}

export function AssetMetadataEditorForm(props: AssetMetadataEditorFormProps) {
  const { assetId, initialFileName, initialAltText, initialCaption, initialSiteId, sites } = props

  const [fileName, setFileName] = useState(initialFileName)
  const [altText, setAltText] = useState(initialAltText ?? '')
  const [caption, setCaption] = useState(initialCaption ?? '')
  const [siteId, setSiteId] = useState(initialSiteId ?? '')

  const [result, setResult] = useState<UpdateAssetMetadataActionResult | null>(null)
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(null)
  const [isPending, startTransition] = useTransition()

  const sortedSites = useMemo(() => {
    return [...sites].sort((a, b) => a.name.localeCompare(b.name))
  }, [sites])

  function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setResult(null)

    startTransition(async () => {
      const nextResult = await saveAssetMetadata({
        assetId,
        fileName,
        altText,
        caption,
        siteId,
      })

      setResult(nextResult)
      if (!nextResult.ok) return

      setFileName(nextResult.asset.fileName)
      setAltText(nextResult.asset.altText ?? '')
      setCaption(nextResult.asset.caption ?? '')
      setSiteId(nextResult.asset.siteId ?? '')
      setLastSavedAt(nextResult.asset.updatedAt)
    })
  }

  return (
    <form className="ad-form" onSubmit={onSubmit} noValidate>
      <h2 className="ad-heading">Edit metadata</h2>

      <div className="ad-field">
        <label className="ad-label" htmlFor="asset-file-name">Title / file name</label>
        <input
          id="asset-file-name"
          type="text"
          value={fileName}
          onChange={(event) => setFileName(event.target.value)}
          disabled={isPending}
          className="ad-input"
          placeholder="Image title or file name"
          required
        />
      </div>

      <div className="ad-field">
        <label className="ad-label" htmlFor="asset-alt-text">Alt text</label>
        <textarea
          id="asset-alt-text"
          value={altText}
          onChange={(event) => setAltText(event.target.value)}
          disabled={isPending}
          className="ad-textarea"
          rows={3}
          placeholder="Describe the image for accessibility"
        />
      </div>

      <div className="ad-field">
        <label className="ad-label" htmlFor="asset-caption">Caption</label>
        <textarea
          id="asset-caption"
          value={caption}
          onChange={(event) => setCaption(event.target.value)}
          disabled={isPending}
          className="ad-textarea"
          rows={3}
          placeholder="Optional caption shown with the image"
        />
      </div>

      <div className="ad-field">
        <label className="ad-label" htmlFor="asset-site">Site association</label>
        <select
          id="asset-site"
          value={siteId}
          onChange={(event) => setSiteId(event.target.value)}
          disabled={isPending}
          className="ad-input"
        >
          <option value="">No site association</option>
          {sortedSites.map((site) => (
            <option key={site.id} value={site.id}>
              {site.name} ({site.slug}) - {site.status}
            </option>
          ))}
        </select>
      </div>

      {result && (
        <p className={`ad-feedback ${result.ok ? 'ad-feedback--ok' : 'ad-feedback--error'}`} role="status" aria-live="polite">
          {result.ok
            ? `Saved. Last updated ${formatTimestamp(lastSavedAt ?? result.asset.updatedAt)}.`
            : `Save failed (${result.phase}): ${result.error}`}
        </p>
      )}

      <div className="ad-actions">
        <button type="submit" className="ad-btn ad-btn--primary" disabled={isPending}>
          {isPending ? 'Saving...' : 'Save metadata'}
        </button>
      </div>

      <style>{`
        .ad-form {
          border: 1px solid var(--shelly-color-border, #e0e0e0);
          border-radius: 8px;
          background: #fff;
          padding: 1rem;
          display: flex;
          flex-direction: column;
          gap: 0.7rem;
        }

        .ad-heading {
          margin: 0;
          font-size: 1rem;
          color: var(--shelly-color-primary, #1a1a2e);
        }

        .ad-field {
          display: flex;
          flex-direction: column;
          gap: 0.35rem;
        }

        .ad-label {
          font-size: 0.76rem;
          text-transform: uppercase;
          letter-spacing: 0.04em;
          font-weight: 600;
          color: #666;
        }

        .ad-input,
        .ad-textarea {
          border: 1px solid #d0d0d0;
          border-radius: 6px;
          padding: 0.56rem 0.65rem;
          font-size: 0.9rem;
          color: #222;
          background: #fff;
        }

        .ad-input:focus,
        .ad-textarea:focus {
          outline: none;
          border-color: var(--shelly-color-accent, #0066cc);
          box-shadow: 0 0 0 2px rgba(0, 102, 204, 0.14);
        }

        .ad-feedback {
          margin: 0;
          border-radius: 6px;
          padding: 0.55rem 0.7rem;
          border: 1px solid transparent;
          font-size: 0.86rem;
        }

        .ad-feedback--ok {
          border-color: #acd8b1;
          background: #f3fbf4;
          color: #1a5724;
        }

        .ad-feedback--error {
          border-color: #e5b4b4;
          background: #fff7f7;
          color: #8f2323;
        }

        .ad-actions {
          display: flex;
          justify-content: flex-start;
        }

        .ad-btn {
          border-radius: 6px;
          border: 1px solid transparent;
          padding: 0.5rem 0.9rem;
          font-size: 0.87rem;
          font-weight: 600;
          cursor: pointer;
        }

        .ad-btn--primary {
          border-color: var(--shelly-color-accent, #0066cc);
          background: var(--shelly-color-accent, #0066cc);
          color: #fff;
        }

        .ad-btn:disabled {
          opacity: 0.65;
          cursor: not-allowed;
        }
      `}</style>
    </form>
  )
}
