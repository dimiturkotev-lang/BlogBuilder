'use client'

import Link from 'next/link'
import { useMemo, useRef, useState, useTransition } from 'react'
import {
  uploadImageAsset,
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

type UploadRowStatus =
  | 'queued'
  | 'uploading'
  | 'success'
  | 'failed-validation'
  | 'failed-upload'
  | 'failed-asset-record'
  | 'failed-auth'
  | 'failed-db'

interface UploadRow {
  fileName: string
  mimeType: string
  fileSizeBytes: number
  status: UploadRowStatus
  message: string
  asset: UploadedImageAssetSummary | null
}

interface UploadSummary {
  total: number
  success: number
  failed: number
}

const MAX_FILE_BYTES = 10 * 1024 * 1024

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

  const [selectedFiles, setSelectedFiles] = useState<File[]>([])
  const [altText, setAltText] = useState('')
  const [caption, setCaption] = useState('')
  const [siteId, setSiteId] = useState('')

  const [uploadRows, setUploadRows] = useState<UploadRow[]>([])
  const [summary, setSummary] = useState<UploadSummary | null>(null)
  const [isPending, startTransition] = useTransition()

  const activeSites = useMemo(() => sites.filter((site) => site.status === 'active'), [sites])

  function onFileChange(event: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? [])
    setSelectedFiles(files)
    setUploadRows([])
    setSummary(null)
  }

  function statusLabel(status: UploadRowStatus): string {
    if (status === 'queued') return 'Queued'
    if (status === 'uploading') return 'Uploading'
    if (status === 'success') return 'Uploaded successfully'
    if (status === 'failed-upload') return 'Failed upload'
    if (status === 'failed-asset-record') return 'Failed asset record creation'
    if (status === 'failed-validation') return 'Failed validation'
    if (status === 'failed-auth') return 'Failed authentication'
    return 'Failed database step'
  }

  function rowStatusFromPhase(phase: 'auth' | 'validation' | 'upload' | 'db'): UploadRowStatus {
    if (phase === 'auth') return 'failed-auth'
    if (phase === 'validation') return 'failed-validation'
    if (phase === 'upload') return 'failed-upload'
    return 'failed-asset-record'
  }

  function rowClassName(status: UploadRowStatus): string {
    if (status === 'success') return 'au-file-status au-file-status--ok'
    if (status === 'uploading' || status === 'queued') return 'au-file-status au-file-status--pending'
    return 'au-file-status au-file-status--error'
  }

  function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()

    if (selectedFiles.length === 0) {
      setUploadRows([
        {
          fileName: '(no files selected)',
          mimeType: '',
          fileSizeBytes: 0,
          status: 'failed-validation',
          message: 'Please choose one or more image files before uploading.',
          asset: null,
        },
      ])
      setSummary({ total: 0, success: 0, failed: 0 })
      return
    }

    const initialRows: UploadRow[] = selectedFiles.map((file) => ({
      fileName: file.name,
      mimeType: file.type,
      fileSizeBytes: file.size,
      status: 'queued',
      message: 'Queued for upload.',
      asset: null,
    }))

    setUploadRows(initialRows)
    setSummary(null)

    startTransition(async () => {
      const nextRows = [...initialRows]

      // Multi-file handling happens here: each file uploads independently so one failure does not block others.
      for (let idx = 0; idx < selectedFiles.length; idx += 1) {
        const file = selectedFiles[idx]

        if (!file.type || !file.type.startsWith('image/')) {
          nextRows[idx] = {
            ...nextRows[idx],
            status: 'failed-validation',
            message: 'Only image files are supported in this MVP upload flow.',
            asset: null,
          }
          setUploadRows([...nextRows])
          continue
        }

        if (file.size <= 0) {
          nextRows[idx] = {
            ...nextRows[idx],
            status: 'failed-validation',
            message: 'Uploaded image is empty.',
            asset: null,
          }
          setUploadRows([...nextRows])
          continue
        }

        if (file.size > MAX_FILE_BYTES) {
          nextRows[idx] = {
            ...nextRows[idx],
            status: 'failed-validation',
            message: 'Image exceeds the 10MB upload limit.',
            asset: null,
          }
          setUploadRows([...nextRows])
          continue
        }

        nextRows[idx] = {
          ...nextRows[idx],
          status: 'uploading',
          message: 'Uploading to storage and creating asset record...',
        }
        setUploadRows([...nextRows])

        let fileResult: Awaited<ReturnType<typeof uploadImageAsset>>
        try {
          // Reuse existing single-upload server flow (storage upload + createAssetFromStorageRecord) per file.
          fileResult = await uploadImageAsset({
            file,
            altText,
            caption,
            siteId,
          })
        } catch (error) {
          const message = error instanceof Error ? error.message : 'Unexpected client-side action failure.'
          nextRows[idx] = {
            ...nextRows[idx],
            status: 'failed-db',
            message,
            asset: null,
          }
          setUploadRows([...nextRows])
          continue
        }

        if (fileResult.ok) {
          nextRows[idx] = {
            ...nextRows[idx],
            status: 'success',
            message: 'Uploaded successfully.',
            asset: fileResult.asset,
          }
          setUploadRows([...nextRows])
          continue
        }

        nextRows[idx] = {
          ...nextRows[idx],
          status: rowStatusFromPhase(fileResult.phase),
          message: fileResult.error,
          asset: null,
        }
        setUploadRows([...nextRows])
      }

      const successCount = nextRows.filter((row) => row.status === 'success').length
      setSummary({
        total: nextRows.length,
        success: successCount,
        failed: nextRows.length - successCount,
      })

      // Future metadata batching can attach here after per-file upload records are available.
      setSelectedFiles([])
      if (fileInputRef.current) fileInputRef.current.value = ''
    })
  }

  const uploadedAssets = uploadRows
    .filter((row) => row.asset !== null)
    .map((row) => row.asset as UploadedImageAssetSummary)

  const batchEditHref = useMemo(() => {
    if (uploadedAssets.length === 0) return '/admin/assets/batch-edit'

    const params = new URLSearchParams()
    for (const asset of uploadedAssets) {
      params.append('ids', asset.id)
    }
    return `/admin/assets/batch-edit?${params.toString()}`
  }, [uploadedAssets])

  return (
    <div className="au-shell">
      <form className="au-form" onSubmit={onSubmit} noValidate>
        <section className="au-section">
          <h2 className="au-heading">Bulk Image Upload</h2>
          <p className="au-subtext">
            Select one or more images to upload to Supabase Storage and create matching `assets` records in one run.
          </p>

          <div className="au-field">
            <label htmlFor="asset-file" className="au-label">Image files</label>
            <input
              ref={fileInputRef}
              id="asset-file"
              name="asset-file"
              type="file"
              accept="image/*"
              multiple
              onChange={onFileChange}
              disabled={isPending}
              className="au-input-file"
              required
            />
            <p className="au-help">Allowed: image files only. Max size per file: 10MB.</p>
          </div>

          {selectedFiles.length > 0 ? (
            <p className="au-help">
              Selected {selectedFiles.length} file{selectedFiles.length === 1 ? '' : 's'}.
            </p>
          ) : null}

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
          <h2 className="au-heading">Run Upload</h2>

          {summary ? (
            <p className={`au-feedback ${summary.failed === 0 ? 'au-feedback--ok' : 'au-feedback--error'}`} role="status" aria-live="polite">
              Completed {summary.total} file{summary.total === 1 ? '' : 's'}: {summary.success} succeeded, {summary.failed} failed.
            </p>
          ) : null}

          <div className="au-actions">
            <button type="submit" className="au-btn au-btn--primary" disabled={isPending}>
              {isPending ? 'Uploading...' : 'Upload selected images'}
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
        <h2 className="au-heading">Per-file Upload Status</h2>
        {uploadRows.length === 0 ? (
          <p className="au-subtext">No upload run yet.</p>
        ) : (
          <>
            <div className="au-file-list">
              {uploadRows.map((row, index) => (
                <article key={`${row.fileName}-${row.fileSizeBytes}-${index}`} className="au-file-card">
                  <p className="au-file-name">{row.fileName}</p>
                  <p className="au-file-meta">
                    {row.mimeType || 'Unknown MIME'} | {formatBytes(row.fileSizeBytes)}
                  </p>
                  <p className={rowClassName(row.status)}>{statusLabel(row.status)}</p>
                  <p className="au-file-message">{row.message}</p>
                  {row.asset ? (
                    <p className="au-file-meta">
                      Asset ID: {row.asset.id} | Created: {formatTimestamp(row.asset.createdAt)}
                    </p>
                  ) : null}
                </article>
              ))}
            </div>

            {uploadedAssets.length > 0 ? (
              <>
                <p className="au-subtext">
                  Successful uploads are now active in `assets` and immediately selectable in layout assignment flows.
                </p>

                <p>
                  <Link href={batchEditHref} className="au-link">Batch edit uploaded asset metadata</Link>
                </p>

                <dl className="au-summary-grid">
                  <div><dt>Successful assets</dt><dd>{uploadedAssets.length}</dd></div>
                  <div><dt>Latest asset ID</dt><dd>{uploadedAssets[uploadedAssets.length - 1]?.id ?? '(none)'}</dd></div>
                  <div><dt>Latest file</dt><dd>{uploadedAssets[uploadedAssets.length - 1]?.fileName ?? '(none)'}</dd></div>
                </dl>
              </>
            ) : null}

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

        .au-file-list {
          display: flex;
          flex-direction: column;
          gap: 0.6rem;
        }

        .au-file-card {
          border: 1px solid #e6e6e6;
          border-radius: 6px;
          padding: 0.55rem 0.65rem;
          background: #fff;
          display: flex;
          flex-direction: column;
          gap: 0.25rem;
        }

        .au-file-name {
          margin: 0;
          font-size: 0.88rem;
          font-weight: 600;
          color: #222;
          overflow-wrap: anywhere;
        }

        .au-file-meta {
          margin: 0;
          color: #666;
          font-size: 0.79rem;
          overflow-wrap: anywhere;
        }

        .au-file-status {
          margin: 0;
          font-size: 0.8rem;
          font-weight: 600;
        }

        .au-file-status--ok {
          color: #1a5724;
        }

        .au-file-status--pending {
          color: #775700;
        }

        .au-file-status--error {
          color: #8f2323;
        }

        .au-file-message {
          margin: 0;
          color: #3d3d3d;
          font-size: 0.8rem;
          overflow-wrap: anywhere;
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
