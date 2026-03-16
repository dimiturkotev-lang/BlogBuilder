'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import { cleanupAsset, type CleanupAssetActionResult } from '@/app/admin/actions/cleanup-asset'

interface AssetCleanupControlsProps {
  assetId: string
  assetStatus: string
  usageCount: number | null
  usageError: string | null
}

export function AssetCleanupControls(props: AssetCleanupControlsProps) {
  const { assetId, assetStatus, usageCount, usageError } = props
  const router = useRouter()

  const [confirmed, setConfirmed] = useState(false)
  const [result, setResult] = useState<CleanupAssetActionResult | null>(null)
  const [isPending, startTransition] = useTransition()

  const isInUse = typeof usageCount === 'number' && usageCount > 0
  const canDelete = usageCount === 0

  function runAction(intent: 'archive' | 'delete') {
    setResult(null)

    const guardMessage =
      intent === 'archive'
        ? 'Archive this asset? It will be excluded from future selection in layout assignment.'
        : 'Delete this asset permanently? This removes storage and the asset row and cannot be undone.'

    if (!window.confirm(guardMessage)) return

    startTransition(async () => {
      const actionResult = await cleanupAsset({ assetId, intent })
      setResult(actionResult)

      if (!actionResult.ok) return
      if (actionResult.action === 'delete') {
        router.push('/admin/assets?cleanup=deleted')
        router.refresh()
      }
    })
  }

  return (
    <section className="ac-panel">
      <h2 className="ac-heading">Cleanup Controls</h2>
      <p className="ac-subtext">
        Archive or delete this asset with usage-aware safeguards.
      </p>

      <dl className="ac-meta">
        <div><dt>Status</dt><dd>{assetStatus}</dd></div>
        <div><dt>Current usage</dt><dd>{usageCount === null ? 'Unknown' : `${usageCount} assignment${usageCount === 1 ? '' : 's'}`}</dd></div>
      </dl>

      {usageError ? (
        <p className="ac-feedback ac-feedback--warn" role="status">
          Usage check is unavailable: {usageError}. Delete is disabled until usage can be verified.
        </p>
      ) : null}

      {isInUse ? (
        <p className="ac-feedback ac-feedback--warn" role="status">
          This asset is currently in use. Delete is blocked to avoid breaking article/layout assignments. Use archive instead.
        </p>
      ) : null}

      <label className="ac-confirm">
        <input
          type="checkbox"
          checked={confirmed}
          onChange={(event) => setConfirmed(event.target.checked)}
          disabled={isPending}
        />
        <span>I understand cleanup changes asset availability and can affect editorial workflows.</span>
      </label>

      <div className="ac-actions">
        <button
          type="button"
          className="ac-btn ac-btn--archive"
          disabled={!confirmed || isPending}
          onClick={() => runAction('archive')}
        >
          {isPending ? 'Working...' : 'Archive asset'}
        </button>

        <button
          type="button"
          className="ac-btn ac-btn--delete"
          disabled={!confirmed || isPending || !canDelete}
          onClick={() => runAction('delete')}
        >
          {isPending ? 'Working...' : 'Delete unused asset'}
        </button>

        <Link href="/admin/assets" className="ac-btn ac-btn--ghost">Back to Asset Library</Link>
      </div>

      {result ? (
        <p className={`ac-feedback ${result.ok ? 'ac-feedback--ok' : 'ac-feedback--error'}`} role="status" aria-live="polite">
          {result.ok ? result.message : `Action failed (${result.phase}): ${result.error}`}
        </p>
      ) : null}

      {/* Future restore and admin-only hard-delete flows can attach beneath this control group. */}

      <style>{`
        .ac-panel {
          border: 1px solid var(--shelly-color-border, #e0e0e0);
          border-radius: 8px;
          background: #fff;
          padding: 1rem;
          display: flex;
          flex-direction: column;
          gap: 0.65rem;
        }

        .ac-heading {
          margin: 0;
          font-size: 1rem;
          color: var(--shelly-color-primary, #1a1a2e);
        }

        .ac-subtext {
          margin: 0;
          color: #666;
          font-size: 0.85rem;
        }

        .ac-meta {
          margin: 0;
          display: grid;
          grid-template-columns: minmax(120px, 160px) minmax(0, 1fr);
          gap: 0.25rem 0.55rem;
          font-size: 0.84rem;
        }

        .ac-meta div {
          display: contents;
        }

        .ac-meta dt {
          color: #666;
        }

        .ac-meta dd {
          margin: 0;
          color: #222;
        }

        .ac-confirm {
          display: inline-flex;
          align-items: flex-start;
          gap: 0.45rem;
          font-size: 0.84rem;
          color: #303030;
        }

        .ac-confirm input {
          margin-top: 0.08rem;
        }

        .ac-actions {
          display: flex;
          flex-wrap: wrap;
          gap: 0.55rem;
        }

        .ac-btn {
          border: 1px solid transparent;
          border-radius: 6px;
          padding: 0.48rem 0.85rem;
          font-size: 0.84rem;
          font-weight: 600;
          text-decoration: none;
          cursor: pointer;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          line-height: 1.2;
        }

        .ac-btn--archive {
          border-color: #c9a75a;
          background: #f5e6bf;
          color: #5f460c;
        }

        .ac-btn--delete {
          border-color: #b53c3c;
          background: #b53c3c;
          color: #fff;
        }

        .ac-btn--ghost {
          border-color: #d2d2d2;
          background: #fff;
          color: #333;
        }

        .ac-btn:disabled {
          opacity: 0.6;
          cursor: not-allowed;
        }

        .ac-feedback {
          margin: 0;
          border-radius: 6px;
          border: 1px solid transparent;
          padding: 0.55rem 0.7rem;
          font-size: 0.84rem;
        }

        .ac-feedback--warn {
          border-color: #e5d3a1;
          background: #fffaf0;
          color: #71510c;
        }

        .ac-feedback--ok {
          border-color: #acd8b1;
          background: #f3fbf4;
          color: #1a5724;
        }

        .ac-feedback--error {
          border-color: #e5b4b4;
          background: #fff7f7;
          color: #8f2323;
        }
      `}</style>
    </section>
  )
}
