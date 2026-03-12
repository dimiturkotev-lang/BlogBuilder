'use client'

/**
 * app/admin/content-requests/[id]/brief/BriefReviewForm.tsx
 *
 * Phase 6 — GPT 1 Brief Review: client-side form.
 *
 * 'use client' component that manages local form state for all editable fields
 * of an article_briefs and writer_handoffs row. Calls `saveBriefReview` server
 * action via `useTransition` on submit.
 *
 * SECTION STRUCTURE:
 *   § A  Brief Core Fields — brief_summary, angle, audience, search_intent, seo_direction
 *   § B  Writer Handoff    — handoff_summary, writing_instructions, image_direction
 *   § C  Sources           — readable list (no edit in MVP)
 *   § D  Claims            — readable list (no edit in MVP)
 *   § E  Save / Status     — save button, save feedback, back link, GPT 2 hint
 *
 * GPT 2 NOTE:
 *   GPT 2 should only be run after the editorial review on this page is complete
 *   and saved. A reminder is displayed in § E.
 *
 * EXTENSION POINTS:
 *   - § C/D: when claim verification workflow is built (Phase 7+), replace the
 *     read-only claim list with an interactive verification UI.
 *   - § B: if metadata_guidance (JSONB) needs editing, add a JSON textarea
 *     following the same pattern used in ProofreadForm for body_structured.
 */

import { useState, useTransition } from 'react'
import type { BriefReviewData } from '@/lib/admin/brief-review'
import { saveBriefReview } from '@/app/admin/actions/save-brief-review'
import type { SaveBriefReviewResult } from '@/app/admin/actions/save-brief-review'

// ─── Props ────────────────────────────────────────────────────────────────────

interface BriefReviewFormProps {
  data: BriefReviewData
}

// ─── Credibility badge label ──────────────────────────────────────────────────

const CREDIBILITY_LABELS: Record<string, string> = {
  high: 'High credibility',
  medium: 'Medium credibility',
  low: 'Low credibility',
  unknown: 'Unknown credibility',
}

const VERIFICATION_LABELS: Record<string, string> = {
  verified: 'Verified',
  unverified: 'Unverified',
  disputed: 'Disputed',
  excluded: 'Excluded',
}

// ─── Main component ───────────────────────────────────────────────────────────

export function BriefReviewForm({ data }: BriefReviewFormProps) {
  // ── Brief field state ──────────────────────────────────────────────────────
  const [briefSummary, setBriefSummary] = useState(data.briefSummary ?? '')
  const [angle, setAngle] = useState(data.angle ?? '')
  const [audience, setAudience] = useState(data.audience ?? '')
  const [searchIntent, setSearchIntent] = useState(data.searchIntent ?? '')
  const [seoDirection, setSeoDirection] = useState(data.seoDirection ?? '')

  // ── Handoff field state ────────────────────────────────────────────────────
  const [handoffSummary, setHandoffSummary] = useState(data.handoff?.handoffSummary ?? '')
  const [writingInstructions, setWritingInstructions] = useState(data.handoff?.writingInstructions ?? '')
  const [imageDirection, setImageDirection] = useState(data.handoff?.imageDirection ?? '')

  // ── Action state ───────────────────────────────────────────────────────────
  const [isPending, startTransition] = useTransition()
  const [saveResult, setSaveResult] = useState<SaveBriefReviewResult | null>(null)

  // ── Submit ─────────────────────────────────────────────────────────────────
  function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setSaveResult(null)

    startTransition(async () => {
      const result = await saveBriefReview({
        briefId: data.briefId,
        handoffId: data.handoff?.id ?? null,
        briefSummary,
        angle,
        audience,
        searchIntent,
        seoDirection,
        handoffSummary,
        writingInstructions,
        imageDirection,
      })
      setSaveResult(result)
      // Scroll save feedback into view
      if (typeof window !== 'undefined') {
        setTimeout(() => {
          document.getElementById('brf-save-status')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
        }, 50)
      }
    })
  }

  return (
    <form onSubmit={handleSubmit} className="brf-form">

      {/* ══ § A: BRIEF CORE FIELDS ══════════════════════════════════════════ */}
      <section className="brf-section">
        <h2 className="brf-section__heading">Brief</h2>

        <div className="brf-field">
          <label className="brf-label" htmlFor="brf-brief-summary">
            Brief Summary
          </label>
          <textarea
            id="brf-brief-summary"
            className="brf-textarea"
            value={briefSummary}
            onChange={(e) => setBriefSummary(e.target.value)}
            rows={5}
            placeholder="High-level summary of the research brief…"
            disabled={isPending}
          />
        </div>

        <div className="brf-field">
          <label className="brf-label" htmlFor="brf-angle">
            Angle
          </label>
          <textarea
            id="brf-angle"
            className="brf-textarea"
            value={angle}
            onChange={(e) => setAngle(e.target.value)}
            rows={3}
            placeholder="Editorial angle or unique perspective…"
            disabled={isPending}
          />
        </div>

        <div className="brf-row">
          <div className="brf-field">
            <label className="brf-label" htmlFor="brf-audience">
              Audience
            </label>
            <input
              id="brf-audience"
              type="text"
              className="brf-input"
              value={audience}
              onChange={(e) => setAudience(e.target.value)}
              placeholder="Target audience…"
              disabled={isPending}
            />
          </div>

          <div className="brf-field">
            <label className="brf-label" htmlFor="brf-search-intent">
              Search Intent
            </label>
            <input
              id="brf-search-intent"
              type="text"
              className="brf-input"
              value={searchIntent}
              onChange={(e) => setSearchIntent(e.target.value)}
              placeholder="Informational, commercial, navigational…"
              disabled={isPending}
            />
          </div>
        </div>

        <div className="brf-field">
          <label className="brf-label" htmlFor="brf-seo-direction">
            SEO Direction
          </label>
          <textarea
            id="brf-seo-direction"
            className="brf-textarea"
            value={seoDirection}
            onChange={(e) => setSeoDirection(e.target.value)}
            rows={3}
            placeholder="Primary keyword, secondary keywords, tone…"
            disabled={isPending}
          />
        </div>
      </section>

      {/* ══ § B: WRITER HANDOFF ═════════════════════════════════════════════ */}
      <section className="brf-section">
        <h2 className="brf-section__heading">Writer Handoff</h2>

        {data.handoff ? (
          <>
            <div className="brf-handoff-meta">
              <span className={`brf-badge brf-badge--${data.handoff.handoffStatus}`}>
                {data.handoff.handoffStatus}
              </span>
            </div>

            <div className="brf-field">
              <label className="brf-label" htmlFor="brf-handoff-summary">
                Handoff Summary
                <span className="brf-label__hint"> — passed to GPT 2 as writing context</span>
              </label>
              {/* NOTE: GPT 2 should only be run after this summary has been reviewed here. */}
              <textarea
                id="brf-handoff-summary"
                className="brf-textarea"
                value={handoffSummary}
                onChange={(e) => setHandoffSummary(e.target.value)}
                rows={5}
                placeholder="Summary of what the writer should produce…"
                disabled={isPending}
              />
            </div>

            <div className="brf-field">
              <label className="brf-label" htmlFor="brf-writing-instructions">
                Writing Instructions
              </label>
              <textarea
                id="brf-writing-instructions"
                className="brf-textarea"
                value={writingInstructions}
                onChange={(e) => setWritingInstructions(e.target.value)}
                rows={5}
                placeholder="Must-include points, style notes, structure guidance…"
                disabled={isPending}
              />
            </div>

            <div className="brf-field">
              <label className="brf-label" htmlFor="brf-image-direction">
                Image Direction
              </label>
              <textarea
                id="brf-image-direction"
                className="brf-textarea"
                value={imageDirection}
                onChange={(e) => setImageDirection(e.target.value)}
                rows={3}
                placeholder="Featured image style, subject, mood…"
                disabled={isPending}
              />
            </div>
          </>
        ) : (
          <p className="brf-empty">
            No writer handoff was produced by GPT 1. Re-run GPT 1 if a handoff is expected.
          </p>
        )}
      </section>

      {/* ══ § C: SOURCES ════════════════════════════════════════════════════ */}
      <section className="brf-section">
        <h2 className="brf-section__heading">
          Sources
          {data.sources.length > 0 && (
            <span className="brf-section__count">{data.sources.length}</span>
          )}
        </h2>
        <p className="brf-section__note">Read-only — verify sources before approving GPT 1.</p>

        {data.sources.length === 0 ? (
          <p className="brf-empty">No sources recorded for this brief.</p>
        ) : (
          <ul className="brf-source-list">
            {data.sources.map((src) => {
              const domain = (() => {
                if (!src.url) return null
                try { return new URL(src.url).hostname.replace(/^www\./, '') } catch { return null }
              })()
              return (
                <li key={src.id} className="brf-source-item">
                  <div className="brf-source-item__main">
                    {src.url ? (
                      <a
                        href={src.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="brf-source-item__title"
                      >
                        {src.title ?? domain ?? 'Untitled source'}
                      </a>
                    ) : (
                      <span className="brf-source-item__title brf-source-item__title--no-url">
                        {src.title ?? 'Untitled source'}
                      </span>
                    )}
                  </div>
                  <div className="brf-source-item__meta">
                    {domain && <span className="brf-source-item__domain">{domain}</span>}
                    {src.publisher && src.publisher !== domain && (
                      <span className="brf-source-item__publisher">{src.publisher}</span>
                    )}
                    {src.sourceType && (
                      <span className="brf-badge brf-badge--source-type">{src.sourceType}</span>
                    )}
                    {src.credibilityStatus && (
                      <span className={`brf-badge brf-badge--cred-${src.credibilityStatus}`}>
                        {CREDIBILITY_LABELS[src.credibilityStatus] ?? src.credibilityStatus}
                      </span>
                    )}
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </section>

      {/* ══ § D: CLAIMS ═════════════════════════════════════════════════════ */}
      <section className="brf-section">
        <h2 className="brf-section__heading">
          Claims
          {data.claims.length > 0 && (
            <span className="brf-section__count">{data.claims.length}</span>
          )}
        </h2>
        <p className="brf-section__note">Read-only — verify claims before approving GPT 1.</p>

        {data.claims.length === 0 ? (
          <p className="brf-empty">No claims recorded for this brief.</p>
        ) : (
          <ol className="brf-claim-list">
            {data.claims.map((claim) => (
              <li key={claim.id} className="brf-claim-item">
                <p className="brf-claim-item__text">{claim.claimText}</p>
                <div className="brf-claim-item__meta">
                  {claim.claimType && (
                    <span className="brf-badge brf-badge--claim-type">{claim.claimType}</span>
                  )}
                  <span className={`brf-badge brf-badge--verification-${claim.verificationStatus}`}>
                    {VERIFICATION_LABELS[claim.verificationStatus] ?? claim.verificationStatus}
                  </span>
                </div>
              </li>
            ))}
          </ol>
        )}
      </section>

      {/* ══ § E: SAVE / STATUS ══════════════════════════════════════════════ */}
      <section className="brf-section brf-section--actions">
        {/* Save status feedback */}
        {saveResult && (
          <div
            id="brf-save-status"
            className={`brf-status ${saveResult.ok ? 'brf-status--ok' : 'brf-status--error'}`}
            role="status"
            aria-live="polite"
          >
            {saveResult.ok
              ? '✓ Changes saved successfully.'
              : `✗ ${saveResult.error ?? 'Save failed. Please try again.'}`}
          </div>
        )}

        <div className="brf-actions">
          <button
            type="submit"
            className="brf-btn brf-btn--primary"
            disabled={isPending}
          >
            {isPending ? 'Saving…' : 'Save Changes'}
          </button>

          <a
            href={`/admin/content-requests/${data.contentRequestId}`}
            className="brf-btn brf-btn--ghost"
          >
            ← Back to request
          </a>
        </div>

        {/* GPT 2 workflow reminder:
            GPT 2 should only be triggered after GPT 1 review is saved here. */}
        <p className="brf-hint">
          Review and save your changes above before running GPT 2 on the request detail page.
        </p>
      </section>

      <style>{STYLES}</style>
    </form>
  )
}

// ─── Styles ───────────────────────────────────────────────────────────────────

const STYLES = `
  /* ── Form layout ────────────────────────────────────────────────────────── */
  .brf-form {
    display: flex;
    flex-direction: column;
    gap: 0;
  }

  /* ── Sections ─────────────────────────────────────────────────────────────── */
  .brf-section {
    padding: 1.5rem 0;
    border-bottom: 1px solid var(--shelly-color-border, #e0e0e0);
    display: flex;
    flex-direction: column;
    gap: 1rem;
  }
  .brf-section:last-of-type { border-bottom: none; }
  .brf-section--actions { padding-top: 1.25rem; }

  .brf-section__heading {
    margin: 0;
    font-size: 1rem;
    font-weight: 700;
    color: var(--shelly-color-primary, #1a1a2e);
    display: flex;
    align-items: center;
    gap: 0.4rem;
  }
  .brf-section__count {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: 1.3rem;
    height: 1.3rem;
    padding: 0 0.3rem;
    border-radius: 99px;
    background: var(--shelly-color-surface, #eee);
    font-size: 0.72rem;
    font-weight: 700;
    color: #555;
  }
  .brf-section__note {
    margin: 0;
    font-size: 0.75rem;
    color: #999;
    font-style: italic;
  }

  /* ── Fields ─────────────────────────────────────────────────────────────── */
  .brf-field {
    display: flex;
    flex-direction: column;
    gap: 0.4rem;
  }
  .brf-row {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 1rem;
  }
  @media (max-width: 640px) { .brf-row { grid-template-columns: 1fr; } }

  .brf-label {
    font-size: 0.78rem;
    font-weight: 600;
    color: #555;
    letter-spacing: 0.01em;
  }
  .brf-label__hint {
    font-weight: 400;
    color: #999;
    font-style: italic;
  }

  .brf-input, .brf-textarea {
    width: 100%;
    padding: 0.5rem 0.7rem;
    border: 1px solid var(--shelly-color-border, #ddd);
    border-radius: 5px;
    font-size: 0.875rem;
    font-family: inherit;
    color: var(--shelly-color-primary, #1a1a2e);
    background: #fff;
    transition: border-color 0.15s;
    box-sizing: border-box;
    resize: vertical;
  }
  .brf-input:focus, .brf-textarea:focus {
    outline: none;
    border-color: var(--shelly-color-accent, #0066cc);
  }
  .brf-input:disabled, .brf-textarea:disabled {
    opacity: 0.6;
    background: var(--shelly-color-surface, #f5f5f5);
  }

  /* ── Handoff meta ────────────────────────────────────────────────────────── */
  .brf-handoff-meta {
    display: flex;
    align-items: center;
    gap: 0.5rem;
  }

  /* ── Source list ─────────────────────────────────────────────────────────── */
  .brf-source-list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 0.65rem;
  }
  .brf-source-item {
    padding: 0.65rem 0.85rem;
    border-radius: 6px;
    background: var(--shelly-color-surface, #f9f9f9);
    border: 1px solid var(--shelly-color-border, #eee);
    display: flex;
    flex-direction: column;
    gap: 0.35rem;
  }
  .brf-source-item__main { display: flex; align-items: baseline; gap: 0.5rem; }
  .brf-source-item__title {
    font-size: 0.875rem;
    font-weight: 600;
    color: var(--shelly-color-accent, #0066cc);
    text-decoration: none;
    word-break: break-word;
  }
  .brf-source-item__title--no-url { color: var(--shelly-color-primary, #1a1a2e); }
  .brf-source-item__title:hover { text-decoration: underline; }
  .brf-source-item__meta {
    display: flex;
    align-items: center;
    gap: 0.35rem;
    flex-wrap: wrap;
  }
  .brf-source-item__domain,
  .brf-source-item__publisher {
    font-size: 0.72rem;
    color: #888;
  }

  /* ── Claim list ──────────────────────────────────────────────────────────── */
  .brf-claim-list {
    list-style: none;
    margin: 0;
    padding: 0;
    counter-reset: claim-counter;
    display: flex;
    flex-direction: column;
    gap: 0.65rem;
  }
  .brf-claim-item {
    padding: 0.65rem 0.85rem 0.65rem 1.75rem;
    border-radius: 6px;
    background: var(--shelly-color-surface, #f9f9f9);
    border: 1px solid var(--shelly-color-border, #eee);
    position: relative;
    counter-increment: claim-counter;
    display: flex;
    flex-direction: column;
    gap: 0.35rem;
  }
  .brf-claim-item::before {
    content: counter(claim-counter) ".";
    position: absolute;
    left: 0.6rem;
    top: 0.75rem;
    font-size: 0.72rem;
    font-weight: 700;
    color: #aaa;
  }
  .brf-claim-item__text {
    margin: 0;
    font-size: 0.875rem;
    color: var(--shelly-color-primary, #1a1a2e);
    line-height: 1.5;
  }
  .brf-claim-item__meta {
    display: flex;
    align-items: center;
    gap: 0.35rem;
    flex-wrap: wrap;
  }

  /* ── Badges ──────────────────────────────────────────────────────────────── */
  .brf-badge {
    display: inline-flex;
    align-items: center;
    padding: 0.15rem 0.45rem;
    border-radius: 4px;
    font-size: 0.68rem;
    font-weight: 600;
    letter-spacing: 0.02em;
    border: 1px solid transparent;
    background: var(--shelly-color-surface, #f0f0f0);
    color: #555;
  }
  .brf-badge--ready        { background: #e8f5e9; color: #2e7d32; }
  .brf-badge--draft        { background: #fff3cd; color: #856404; }
  .brf-badge--processing   { background: #e3f2fd; color: #1565c0; }

  .brf-badge--source-type  { background: #f5f5f5; color: #777; border-color: #ddd; }

  .brf-badge--cred-high    { background: #e8f5e9; color: #2e7d32; }
  .brf-badge--cred-medium  { background: #fff3cd; color: #856404; }
  .brf-badge--cred-low     { background: #fce4ec; color: #880e4f; }
  .brf-badge--cred-unknown { background: #f5f5f5; color: #888; }

  .brf-badge--claim-type         { background: #f5f5f5; color: #666; border-color: #ddd; }
  .brf-badge--verification-verified   { background: #e8f5e9; color: #2e7d32; }
  .brf-badge--verification-unverified { background: #fff3cd; color: #856404; }
  .brf-badge--verification-disputed   { background: #fce4ec; color: #880e4f; }
  .brf-badge--verification-excluded   { background: #f5f5f5; color: #888; }

  /* ── Actions ─────────────────────────────────────────────────────────────── */
  .brf-actions {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    flex-wrap: wrap;
  }
  .brf-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    padding: 0.5rem 1.1rem;
    border-radius: 5px;
    font-size: 0.875rem;
    font-weight: 600;
    text-decoration: none;
    cursor: pointer;
    border: none;
    transition: opacity 0.15s;
  }
  .brf-btn:disabled { opacity: 0.55; cursor: not-allowed; }
  .brf-btn--primary {
    background: var(--shelly-color-accent, #0066cc);
    color: #fff;
  }
  .brf-btn--primary:hover:not(:disabled) { opacity: 0.85; }
  .brf-btn--ghost {
    background: var(--shelly-color-surface, #f0f0f0);
    color: var(--shelly-color-primary, #1a1a2e);
    border: 1px solid var(--shelly-color-border, #ccc);
  }
  .brf-btn--ghost:hover { opacity: 0.8; }

  /* ── Status feedback ─────────────────────────────────────────────────────── */
  .brf-status {
    padding: 0.6rem 0.9rem;
    border-radius: 5px;
    font-size: 0.85rem;
    font-weight: 500;
  }
  .brf-status--ok    { background: #e8f5e9; color: #2e7d32; border: 1px solid #c8e6c9; }
  .brf-status--error { background: #fce4ec; color: #880e4f; border: 1px solid #f8bbd0; }

  /* ── Misc ────────────────────────────────────────────────────────────────── */
  .brf-empty {
    margin: 0;
    font-size: 0.85rem;
    color: #999;
    font-style: italic;
  }
  .brf-hint {
    margin: 0;
    font-size: 0.75rem;
    color: #aaa;
    font-style: italic;
  }
`
