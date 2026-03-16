'use client'

import Link from 'next/link'
import { useMemo, useRef, useState, useTransition } from 'react'
import {
  uploadImageAsset,
  type UploadImageAssetResult,
  type UploadedImageAssetSummary,
} from '@/app/admin/actions/upload-image-asset'

interface SiteOption {
  id: string
  slug: string
  name: string
  status: 'active' | 'inactive' | 'archived'
}

interface UploadImageAssetFormProps {
  sites: SiteOption[]
}

function formatBytes(value: number | null): string {
  if (!value || value <= 0) return 'Unknown'
  if (value < 1024) return `${value} B`
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`
  return `${(value / (1024 * 1024)).toFixed(2)} MB`
}

function formatTimestamp(value: string): string {
  const parsed = new Date(value)
  if (Number.isNaN(parsed.getTime())) return value
  return parsed.toLocaleString()
}

export function UploadImageAssetForm({ sites }: UploadImageAssetFormProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null)

  const [selectedFile, setSelectedFile] = useState<File | null>(null)
  const [altText, setAltText] = useState('')
  const [caption, setCaption] = useState('')
  const [siteId, setSiteId] = useState('')

  const [result, setResult] = useState<UploadImageAssetResult | null>(null)
  const [uploadedAsset, setUploadedAsset] = useState<UploadedImageAssetSummary | null>(null)
  const [isPending, startTransition] = useTransition()

  const activeSites = useMemo(() => sites.filter((site) => site.status === 'active'), [sites])

  function onFileChange(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0] ?? null
    setSelectedFile(file)
    setResult(null)
  }

  function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setResult(null)

    if (!selectedFile) {
      setUploadedAsset(null)
      setResult({ ok: false, error: 'Please choose an image file before uploading.', phase: 'validation' })
      return
    }

    if (!selectedFile.type.startsWith('image/')) {
      setUploadedAsset(null)
      setResult({ ok: false, error: 'Only image files are supported in this MVP upload flow.', phase: 'validation' })
      return
    }

    startTransition(async () => {
      const nextResult = await uploadImageAsset({
        file: selectedFile,
        altText,
        caption,
        siteId,
      })

      setResult(nextResult)
      if (!nextResult.ok) {
        setUploadedAsset(null)
        return
      }

      setUploadedAsset(nextResult.asset)
      setSelectedFile(null)
      setAltText('')
      setCaption('')
      if (fileInputRef.current) fileInputRef.current.value = ''
    })
  }

  return (
    <div className="au-shell">
      <form className="au-form" onSubmit={onSubmit} noValidate>
        <section className="au-section">
          <h2 className="au-heading">Upload Image</h2>
          <p className="au-subtext">
            Upload an image to Supabase Storage, then create a matching `assets` record used by layout slot assignment.
          </p>

          <div className="au-field">
            <label htmlFor="asset-file" className="au-label">Image file</label>
            <input
              ref={fileInputRef}
              id="asset-file"
              name="asset-file"
              type="file"
              accept="image/*"
              onChange={onFileChange}
              disabled={isPending}
              className="au-input-file"
              required
            />
            <p className="au-help">Allowed: image files only. Max size: 10MB.</p>
          </div>

          <div className="au-field">
            <label htmlFor="asset-alt" className="au-label">Alt text</label>
            <input
              id="asset-alt"
              type="text"
              value={altText}
              onChange={(event) => setAltText(event.target.value)}
              disabled={isPending}
              className="au-input"
              placeholder="Describe what is in the image"
            />
          </div>

          <div className="au-field">
            <label htmlFor="asset-caption" className="au-label">Caption (optional)</label>
            <textarea
              id="asset-caption"
              value={caption}
              onChange={(event) => setCaption(event.target.value)}
              disabled={isPending}
              className="au-textarea"
              rows={3}
              placeholder="Optional display caption"
            />
          </div>

          <div className="au-field">
            <label htmlFor="asset-site" className="au-label">Site association (optional)</label>
            <select
              id="asset-site"
              className="au-input"
              value={siteId}
              onChange={(event) => setSiteId(event.target.value)}
              disabled={isPending}
            >
              <option value="">Use default site context</option>
              {activeSites.map((site) => (
                <option key={site.id} value={site.id}>
                  {site.name} ({site.slug})
                </option>
              ))}
            </select>
          </div>
        </section>

        <section className="au-section">
          <h2 className="au-heading">Submit</h2>
          {result && (
            <p className={`au-feedback ${result.ok ? 'au-feedback--ok' : 'au-feedback--error'}`} role="status" aria-live="polite">
              {result.ok
                ? 'Upload complete. The asset is now available to assign in Layout and Assets.'
                : `Upload failed (${result.phase}): ${result.error}`}
            </p>
          )}

          <div className="au-actions">
            <button type="submit" className="au-btn au-btn--primary" disabled={isPending}>
              {isPending ? 'Uploading...' : 'Upload image'}
            </button>
            <Link href="/admin/assets" className="au-btn au-btn--ghost">
              Open asset library
            </Link>
            <Link href="/admin/content-requests" className="au-btn au-btn--ghost">
              Back to content requests
            </Link>
          </div>
        </section>
      </form>

      <section className="au-section au-section--summary" aria-live="polite">
        <h2 className="au-heading">Uploaded Asset Summary</h2>
        {!uploadedAsset ? (
          <p className="au-subtext">No upload yet.</p>
        ) : (
          <>
            <p className="au-subtext">
              Confirmed in `assets` with status <strong>{uploadedAsset.assetStatus}</strong>. This ID can be selected in the Layout and Assets slot picker.
            </p>
            {/*
             * Next-step integration point:
             * the Layout and Assets slot picker already reads active image assets,
             * so this uploaded ID is immediately selectable there.
             */}
            <dl className="au-summary-grid">
              <div><dt>Asset ID</dt><dd>{uploadedAsset.id}</dd></div>
              <div><dt>File</dt><dd>{uploadedAsset.fileName}</dd></div>
              <div><dt>MIME type</dt><dd>{uploadedAsset.mimeType ?? 'Unknown'}</dd></div>
              <div><dt>Size</dt><dd>{formatBytes(uploadedAsset.fileSizeBytes)}</dd></div>
              <div><dt>Dimensions</dt><dd>{uploadedAsset.widthPx && uploadedAsset.heightPx ? `${uploadedAsset.widthPx}x${uploadedAsset.heightPx}` : 'Unknown'}</dd></div>
              <div><dt>Storage bucket</dt><dd>{uploadedAsset.storageBucket}</dd></div>
              <div><dt>Storage path</dt><dd>{uploadedAsset.storagePath}</dd></div>
              <div><dt>Created at</dt><dd>{formatTimestamp(uploadedAsset.createdAt)}</dd></div>
              <div><dt>Alt text</dt><dd>{uploadedAsset.altText ?? '(none)'}</dd></div>
              <div><dt>Caption</dt><dd>{uploadedAsset.caption ?? '(none)'}</dd></div>
            </dl>

            {uploadedAsset.publicUrl && (
              <div className="au-preview-wrap">
                <img src={uploadedAsset.publicUrl} alt={uploadedAsset.altText ?? uploadedAsset.fileName} className="au-preview" />
              </div>
            )}

            <p>
              <Link href="/admin/assets" className="au-link">Open Asset Library to verify this upload</Link>
            </p>

            <p>
              <Link href="/admin/content-requests" className="au-link">Continue to Layout and Assets assignment</Link>
            </p>
          </>
        )}
      </section>

      <style>{`
        .au-shell {
          display: grid;
          grid-template-columns: 1.2fr 1fr;
          gap: 1rem;
        }

        .au-form {
          display: flex;
          flex-direction: column;
          gap: 1rem;
        }

        .au-section {
          border: 1px solid var(--shelly-color-border, #e0e0e0);
          border-radius: 8px;
          background: #fff;
          padding: 1rem;
          display: flex;
          flex-direction: column;
          gap: 0.65rem;
        }

        .au-section--summary {
          align-self: start;
        }

        .au-heading {
          margin: 0;
          font-size: 1rem;
          font-weight: 700;
          color: var(--shelly-color-primary, #1a1a2e);
        }

        .au-subtext,
        .au-help {
          margin: 0;
          font-size: 0.85rem;
          color: #666;
        }

        .au-field {
          display: flex;
          flex-direction: column;
          gap: 0.35rem;
        }

        .au-label {
          font-size: 0.75rem;
          font-weight: 600;
          text-transform: uppercase;
          letter-spacing: 0.04em;
          color: #666;
        }

        .au-input,
        .au-textarea,
        .au-input-file {
          border: 1px solid #cfcfcf;
          border-radius: 5px;
          padding: 0.55rem 0.65rem;
          font-size: 0.9rem;
          background: #fff;
          color: #222;
        }

        .au-input:focus,
        .au-textarea:focus,
        .au-input-file:focus {
          outline: none;
          border-color: var(--shelly-color-accent, #0066cc);
          box-shadow: 0 0 0 2px rgba(0, 102, 204, 0.14);
        }

        .au-actions {
          display: flex;
          flex-wrap: wrap;
          gap: 0.55rem;
        }

        .au-btn {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          text-decoration: none;
          border-radius: 6px;
          font-size: 0.86rem;
          font-weight: 600;
          line-height: 1.2;
          padding: 0.45rem 0.8rem;
          cursor: pointer;
          border: 1px solid transparent;
        }

        .au-btn--primary {
          border-color: var(--shelly-color-accent, #0066cc);
          background: var(--shelly-color-accent, #0066cc);
          color: #fff;
        }

        .au-btn--ghost {
          border-color: #d4d4d4;
          background: #fff;
          color: #333;
        }

        .au-btn:disabled {
          opacity: 0.65;
          cursor: not-allowed;
        }

        .au-feedback {
          margin: 0;
          border-radius: 6px;
          padding: 0.6rem 0.75rem;
          font-size: 0.86rem;
          border: 1px solid transparent;
        }

        .au-feedback--ok {
          border-color: #acd8b1;
          background: #f3fbf4;
          color: #1a5724;
        }

        .au-feedback--error {
          border-color: #e5b4b4;
          background: #fff7f7;
          color: #8f2323;
        }

        .au-summary-grid {
          margin: 0;
          display: grid;
          grid-template-columns: minmax(120px, 170px) minmax(0, 1fr);
          gap: 0.25rem 0.6rem;
          font-size: 0.86rem;
        }

        .au-summary-grid div {
          display: contents;
        }

        .au-summary-grid dt {
          color: #666;
        }

        .au-summary-grid dd {
          margin: 0;
          color: #222;
          overflow-wrap: anywhere;
        }

        .au-preview-wrap {
          border: 1px solid #e5e5e5;
          border-radius: 6px;
          padding: 0.55rem;
          background: #fafafa;
        }

        .au-preview {
          display: block;
          width: 100%;
          height: auto;
          max-height: 320px;
          object-fit: contain;
        }

        .au-link {
          color: var(--shelly-color-accent, #0066cc);
          text-decoration: none;
          font-size: 0.86rem;
          font-weight: 600;
        }

        .au-link:hover {
          text-decoration: underline;
        }

        @media (max-width: 900px) {
          .au-shell {
            grid-template-columns: 1fr;
          }
        }
      `}</style>
    </div>
  )
}
