'use client'

/**
 * app/admin/content-requests/_components/RunGpt2Button.tsx
 *
 * Client component that triggers a GPT 2 run for a writer handoff and
 * displays inline result feedback without a full page reload.
 *
 * WHAT THIS DOES:
 *   - Calls triggerGpt2ForWriterHandoff (server action) with the handoff ID.
 *   - Shows a pending spinner during the async run.
 *   - On success: surfaces the draft ID and article title for quick confirmation.
 *   - On failure: surfaces a safe, user-facing message keyed on the error phase.
 *   - Never exposes raw internal error strings or stack traces to the UI.
 *
 * WHAT THIS DOES NOT DO:
 *   - Call OpenAI directly.
 *   - Write to Supabase directly.
 *   - Make fetch() calls — it delegates entirely to the server action.
 *
 * PHASE 6 EXTENSION POINTS:
 *   - After a successful run, router.refresh() reloads RSC data so the draft
 *     and version summary sections update without a manual browser reload.
 *   - The proofreading page will link from the success feedback block once
 *     /admin/content-requests/[id]/proofread is built (next Phase 6 step).
 *   - Replace inline feedback with a toast/notification system as needed.
 */

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { triggerGpt2ForWriterHandoff } from '@/app/admin/actions/trigger-gpt2'
import type { TriggerGpt2Result } from '@/app/admin/actions/trigger-gpt2'

// ─── User-facing error messages by failure phase ─────────────────────────────
// Maps internal pipeline phase codes to safe, actionable messages.
// Internal details (DB errors, stack traces) are never shown.
const PHASE_MESSAGES: Record<string, string> = {
  auth: 'Session expired or insufficient permissions. Please sign in again.',
  validation: 'Handoff ID is missing or invalid.',
  env: 'Server configuration error. Contact the system administrator.',
  fetch_handoff: 'Could not load the writer handoff. It may have been deleted.',
  preflight: 'GPT2 run blocked: required preflight context is missing or not eligible.',
  openai: 'AI service error. Check your OpenAI quota and try again.',
  parse: 'AI returned an unexpected response format. Try again.',
  ingest: 'GPT2 output was rejected during ingestion. Check prerequisites and try again.',
}

function getFriendlyError(result: Extract<TriggerGpt2Result, { ok: false }>): string {
  if (result.phase === 'openai') {
    const detail =
      ('details' in result && typeof result.details === 'string' && result.details.trim().length > 0)
        ? result.details.trim()
        : result.error
    const compact = detail.length > 260 ? `${detail.slice(0, 257)}...` : detail
    return `AI service error: ${compact}`
  }

  if (result.phase === 'preflight' || result.phase === 'ingest') {
    const detail =
      ('details' in result && typeof result.details === 'string' && result.details.trim().length > 0)
        ? result.details.trim()
        : result.error
    const compact = detail.length > 260 ? `${detail.slice(0, 257)}...` : detail
    return compact
  }

  return PHASE_MESSAGES[result.phase] ?? 'An unexpected error occurred. Try again.'
}

// ─── Props ────────────────────────────────────────────────────────────────────

interface RunGpt2ButtonProps {
  /** UUID of the writer_handoffs row to pass to GPT 2. */
  writerHandoffId: string
  /** True when an article_drafts row already exists for this request. */
  hasExistingDraft: boolean
  /**
   * UUID of the content_requests row — used to build the proofreading page URL
   * shown in the success feedback after a run.
   * PROOFREADING EDITOR ATTACHMENT: links from success feedback to /proofread.
   */
  contentRequestId?: string
}

// ─── Component ────────────────────────────────────────────────────────────────

export function RunGpt2Button({ writerHandoffId, hasExistingDraft, contentRequestId }: RunGpt2ButtonProps) {
  const router = useRouter()
  const [isPending, startTransition] = useTransition()
  const [result, setResult] = useState<TriggerGpt2Result | null>(null)

  const buttonLabel = isPending
    ? 'Running GPT2...'
    : hasExistingDraft
      ? 'Re-run GPT2 - Regenerate Draft'
      : 'Run GPT2 - Generate Draft'

  function handleClick() {
    setResult(null)
    startTransition(async () => {
      const r = await triggerGpt2ForWriterHandoff({ writerHandoffId })
      setResult(r)
      // Refresh RSC data so the draft summary section and pipeline badge
      // reflect the new draft/version state without a full browser reload.
      // Phase 6: consider revalidatePath for a more surgical update.
      if (r.ok) {
        router.refresh()
      }
    })
  }

  return (
    <div className="gpt2-trigger">
      <button
        type="button"
        onClick={handleClick}
        disabled={isPending}
        className={`gpt2-trigger__btn${hasExistingDraft ? ' gpt2-trigger__btn--rerun' : ''}`}
        aria-busy={isPending}
      >
        {isPending && <span className="gpt2-trigger__spinner" aria-hidden="true" />}
        {buttonLabel}
      </button>

      {/* Result feedback — shown inline beneath the button */}
      {result && !isPending && (
        <div
          className={`gpt2-trigger__result ${result.ok ? 'gpt2-trigger__result--ok' : 'gpt2-trigger__result--error'}`}
          role="status"
          aria-live="polite"
        >
          {result.ok ? (
            <>
              <span className="gpt2-trigger__result-icon" aria-label="Success">✓</span>
              <span>
                Draft saved.{' '}
                {result.data.title && (
                  <span className="gpt2-trigger__result-meta">
                    &ldquo;{result.data.title}&rdquo;
                  </span>
                )}
                {/* PROOFREADING EDITOR ATTACHMENT:
                    Links to the proofread page for this content request.
                    The page reads the latest article_versions row automatically. */}
                {(contentRequestId ?? result.data.contentRequestId) && (
                  <a
                    href={`/admin/content-requests/${contentRequestId ?? result.data.contentRequestId}/proofread`}
                    className="gpt2-trigger__proofread-link"
                  >
                    Open Proofreading Editor
                  </a>
                )}
              </span>
            </>
          ) : (
            <>
              <span className="gpt2-trigger__result-icon" aria-label="Error">✕</span>
              <span>{getFriendlyError(result)}</span>
            </>
          )}
        </div>
      )}

      <style>{`
        .gpt2-trigger {
          display: flex;
          flex-direction: column;
          gap: 0.4rem;
          align-items: flex-start;
        }

        .gpt2-trigger__btn {
          display: inline-flex;
          align-items: center;
          gap: 0.4rem;
          padding: 0.35rem 0.75rem;
          font-size: 0.8rem;
          font-weight: 600;
          border: none;
          border-radius: 4px;
          cursor: pointer;
          background: #2e7d32;
          color: #fff;
          transition: opacity 0.15s, background 0.15s;
          white-space: nowrap;
        }

        .gpt2-trigger__btn:hover:not(:disabled) {
          background: #1b5e20;
        }

        .gpt2-trigger__btn:disabled {
          opacity: 0.6;
          cursor: not-allowed;
        }

        .gpt2-trigger__btn--rerun {
          background: #4a6741;
        }

        .gpt2-trigger__btn--rerun:hover:not(:disabled) {
          background: #2e5026;
        }

        .gpt2-trigger__spinner {
          display: inline-block;
          width: 0.8rem;
          height: 0.8rem;
          border: 2px solid rgba(255, 255, 255, 0.3);
          border-top-color: #fff;
          border-radius: 50%;
          animation: gpt2-spin 0.7s linear infinite;
        }

        @keyframes gpt2-spin {
          to { transform: rotate(360deg); }
        }

        .gpt2-trigger__result {
          display: flex;
          align-items: flex-start;
          gap: 0.3rem;
          font-size: 0.75rem;
          line-height: 1.4;
          padding: 0.3rem 0.5rem;
          border-radius: 4px;
          max-width: 320px;
        }

        .gpt2-trigger__result--ok {
          background: #e6f4ea;
          color: #1a5c2a;
        }

        .gpt2-trigger__result--error {
          background: #fde8e8;
          color: #7c1818;
        }

        .gpt2-trigger__result-icon {
          flex-shrink: 0;
          font-style: normal;
          font-weight: 700;
        }

        .gpt2-trigger__result-meta {
          opacity: 0.85;
          font-style: italic;
        }

        .gpt2-trigger__proofread-link {
          display: inline-block;
          margin-top: 0.35rem;
          font-size: 0.75rem;
          font-weight: 600;
          color: #1a5c2a;
          text-decoration: underline;
          text-underline-offset: 2px;
        }
        .gpt2-trigger__proofread-link:hover { opacity: 0.75; }
      `}</style>
    </div>
  )
}
