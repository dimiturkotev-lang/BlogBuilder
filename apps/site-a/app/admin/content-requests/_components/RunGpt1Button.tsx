'use client'

/**
 * app/admin/content-requests/_components/RunGpt1Button.tsx
 *
 * Client component that triggers a GPT 1 run for a single content request row
 * and displays inline result feedback without a full page reload.
 *
 * WHAT THIS DOES:
 *   - Calls triggerGpt1ForContentRequest (server action) with the row's ID.
 *   - Shows a pending spinner during the async run.
 *   - On success: surfaces brief ID + source/claim counts for quick confirmation.
 *   - On failure: surfaces a safe, user-facing message keyed on the error phase.
 *   - Never exposes raw internal error strings or stack traces to the UI.
 *
 * WHAT THIS DOES NOT DO:
 *   - Call OpenAI directly.
 *   - Write to Supabase directly.
 *   - Make fetch() calls — it delegates entirely to the server action.
 *
 * PHASE 6 EXTENSION POINTS:
 *   - After a successful run, call router.refresh() to reload the page's RSC
 *     data so the row's pipeline_stage column updates without a manual reload.
 *   - Replace the inline feedback section with a toast/notification system.
 *   - Disable the button if pipeline_stage !== 'no_brief' and add a "Re-run"
 *     variant that calls a future triggerGpt1Regeneration action.
 */

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { triggerGpt1ForContentRequest } from '@/app/admin/actions/trigger-gpt1'
import type { TriggerGpt1Result } from '@/app/admin/actions/trigger-gpt1'

// ─── User-facing error messages by failure phase ─────────────────────────────
// Maps internal pipeline phase codes to safe, actionable messages.
// Internal details (DB errors, stack traces) are never shown.
const PHASE_MESSAGES: Record<string, string> = {
  auth: 'Session expired or insufficient permissions. Please sign in again.',
  validation: 'Request ID is missing or invalid.',
  env: 'Server configuration error. Contact the system administrator.',
  fetch_request: 'Could not load the content request. It may have been deleted.',
  openai: 'AI service error. Check your OpenAI quota and try again.',
  parse: 'AI returned an unexpected response format. Try again.',
  persist_brief: 'AI completed but failed to save the brief. Try again.',
  persist_sources: 'Brief saved but source persistence failed. Check the database logs.',
  persist_claims: 'Brief and sources saved but claims failed. Check the database logs.',
  persist_handoff: 'Brief, sources, and claims saved but handoff failed. Check the database logs.',
}

function getFriendlyError(result: Extract<TriggerGpt1Result, { ok: false }>): string {
  return PHASE_MESSAGES[result.phase] ?? 'An unexpected error occurred. Try again.'
}

// ─── Props ────────────────────────────────────────────────────────────────────

interface RunGpt1ButtonProps {
  contentRequestId: string
  /** Current pipeline stage — used to label the button appropriately. */
  pipelineStage: 'no_brief' | 'brief_ready' | 'brief_draft' | 'draft_ready' | 'unknown'
}

// ─── Component ────────────────────────────────────────────────────────────────

export function RunGpt1Button({ contentRequestId, pipelineStage }: RunGpt1ButtonProps) {
  const router = useRouter()
  const [isPending, startTransition] = useTransition()
  const [result, setResult] = useState<TriggerGpt1Result | null>(null)

  const hasExistingBrief = pipelineStage !== 'no_brief'
  const buttonLabel = isPending
    ? 'Running GPT 1…'
    : hasExistingBrief
      ? 'Re-run GPT 1'
      : 'Run GPT 1'

  function handleClick() {
    setResult(null)
    startTransition(async () => {
      const r = await triggerGpt1ForContentRequest({ contentRequestId })
      setResult(r)
      // Refresh the page's RSC data so the pipeline_stage column reflects the
      // updated state (brief_ready) without a full browser reload.
      // Phase 6: replace with a more surgical revalidation via revalidatePath.
      if (r.ok) {
        router.refresh()
      }
    })
  }

  return (
    <div className="gpt1-trigger">
      <button
        type="button"
        onClick={handleClick}
        disabled={isPending}
        className={`gpt1-trigger__btn${hasExistingBrief ? ' gpt1-trigger__btn--rerun' : ''}`}
        aria-busy={isPending}
      >
        {isPending && <span className="gpt1-trigger__spinner" aria-hidden="true" />}
        {buttonLabel}
      </button>

      {/* Result feedback — shown inline beneath the button */}
      {result && !isPending && (
        <div
          className={`gpt1-trigger__result ${result.ok ? 'gpt1-trigger__result--ok' : 'gpt1-trigger__result--error'}`}
          role="status"
          aria-live="polite"
        >
          {result.ok ? (
            <>
              <span className="gpt1-trigger__result-icon" aria-label="Success">✓</span>
              <span>
                Brief saved.{' '}
                <span className="gpt1-trigger__result-meta">
                  {result.data.sourceCount} source{result.data.sourceCount !== 1 ? 's' : ''},{' '}
                  {result.data.claimCount} claim{result.data.claimCount !== 1 ? 's' : ''}.
                </span>
              </span>
            </>
          ) : (
            <>
              <span className="gpt1-trigger__result-icon" aria-label="Error">✕</span>
              <span>{getFriendlyError(result)}</span>
            </>
          )}
        </div>
      )}

      <style>{`
        .gpt1-trigger {
          display: flex;
          flex-direction: column;
          gap: 0.4rem;
          align-items: flex-start;
        }

        .gpt1-trigger__btn {
          display: inline-flex;
          align-items: center;
          gap: 0.4rem;
          padding: 0.35rem 0.75rem;
          font-size: 0.8rem;
          font-weight: 600;
          border: none;
          border-radius: 4px;
          cursor: pointer;
          background: var(--shelly-color-accent, #0066cc);
          color: #fff;
          transition: opacity 0.15s, background 0.15s;
          white-space: nowrap;
        }

        .gpt1-trigger__btn:disabled {
          opacity: 0.6;
          cursor: not-allowed;
        }

        .gpt1-trigger__btn--rerun {
          background: var(--shelly-color-primary, #1a1a2e);
        }

        .gpt1-trigger__spinner {
          display: inline-block;
          width: 0.8rem;
          height: 0.8rem;
          border: 2px solid rgba(255, 255, 255, 0.3);
          border-top-color: #fff;
          border-radius: 50%;
          animation: gpt1-spin 0.7s linear infinite;
        }

        @keyframes gpt1-spin {
          to { transform: rotate(360deg); }
        }

        .gpt1-trigger__result {
          display: flex;
          align-items: flex-start;
          gap: 0.3rem;
          font-size: 0.75rem;
          line-height: 1.4;
          padding: 0.3rem 0.5rem;
          border-radius: 4px;
          max-width: 280px;
        }

        .gpt1-trigger__result--ok {
          background: #e6f4ea;
          color: #1a5c2a;
        }

        .gpt1-trigger__result--error {
          background: #fde8e8;
          color: #7c1818;
        }

        .gpt1-trigger__result-icon {
          flex-shrink: 0;
          font-style: normal;
          font-weight: 700;
        }

        .gpt1-trigger__result-meta {
          opacity: 0.75;
        }
      `}</style>
    </div>
  )
}
