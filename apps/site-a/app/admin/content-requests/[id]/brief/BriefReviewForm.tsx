'use client'

/**
 * app/admin/content-requests/[id]/brief/BriefReviewForm.tsx
 *
 * Renders GPT 1 output as a readable editorial document and keeps the GPT 2
 * handoff separate as a short operational section.
 *
 * Core brief fields remain editable where they already fit the workflow.
 * Supporting sources and claims are shown later and in collapsible sections so
 * they remain available without dominating the page.
 */

import { useMemo, useState, useTransition } from 'react'
import type { BriefReviewData, BriefReviewSource, BriefReviewClaim } from '@/lib/admin/brief-review'
import { saveBriefReview } from '@/app/admin/actions/save-brief-review'
import type { SaveBriefReviewResult } from '@/app/admin/actions/save-brief-review'
import { StatusBadge } from '@/app/admin/_components/StatusBadge'
import { PageActionBar, PageActionLink } from '@/app/admin/_components/PageActionBar'

// ─── Props ────────────────────────────────────────────────────────────────────

interface BriefReviewFormProps {
  data: BriefReviewData
}

// ─── Label maps ───────────────────────────────────────────────────────────────

const CREDIBILITY_LABELS: Record<string, string> = {
  high: 'High',
  medium: 'Medium',
  low: 'Low',
  unreviewed: 'Unreviewed',
  unknown: 'Unknown',
}

const VERIFICATION_LABELS: Record<string, string> = {
  verified: 'Verified',
  unverified: 'Unverified',
  disputed: 'Disputed',
  excluded: 'Excluded',
}

// ─── Small helpers ────────────────────────────────────────────────────────────

/** Derive hostname from a URL string, stripping www. prefix. */
function hostname(url: string | null): string | null {
  if (!url) return null
  try { return new URL(url).hostname.replace(/^www\./, '') } catch { return null }
}

/** Count occurrences of each key in an array of string values. */
function countBy<T extends string>(items: T[]): Partial<Record<T, number>> {
  return items.reduce<Partial<Record<T, number>>>((acc, v) => {
    acc[v] = (acc[v] ?? 0) + 1
    return acc
  }, {})
}

function toWordCount(value: string): number {
  return value.trim() ? value.trim().split(/\s+/).length : 0
}

function hasText(value: string | null | undefined): boolean {
  return Boolean(value && value.trim())
}

interface BriefSnapshot {
  briefSummary: string
  angle: string
  audience: string
  searchIntent: string
  seoDirection: string
  handoffSummary: string
  writingInstructions: string
  imageDirection: string
}

function createBriefSnapshot(data: BriefReviewData): BriefSnapshot {
  return {
    briefSummary: data.briefSummary ?? '',
    angle: data.angle ?? '',
    audience: data.audience ?? '',
    searchIntent: data.searchIntent ?? '',
    seoDirection: data.seoDirection ?? '',
    handoffSummary: data.handoff?.handoffSummary ?? '',
    writingInstructions: data.handoff?.writingInstructions ?? '',
    imageDirection: data.handoff?.imageDirection ?? '',
  }
}

// ─── Source evidence summary bar ──────────────────────────────────────────────

function SourceSummaryBar({ sources }: { sources: BriefReviewSource[] }) {
  if (sources.length === 0) return null
  const counts = countBy(sources.map(s => s.credibilityStatus ?? 'unknown'))
  return (
    <div className="brf-evidence-bar">
      <span className="brf-evidence-bar__total">{sources.length} source{sources.length !== 1 ? 's' : ''}</span>
      {(['high', 'medium', 'low', 'unreviewed', 'unknown'] as const).map(k =>
        counts[k] ? (
          <span key={k} className={`brf-evidence-pip brf-evidence-pip--cred-${k}`}>
            {counts[k]} {CREDIBILITY_LABELS[k]}
          </span>
        ) : null
      )}
    </div>
  )
}

// ─── Claim evidence summary bar ───────────────────────────────────────────────

function ClaimSummaryBar({ claims }: { claims: BriefReviewClaim[] }) {
  if (claims.length === 0) return null
  const counts = countBy(claims.map(c => c.verificationStatus))
  return (
    <div className="brf-evidence-bar">
      <span className="brf-evidence-bar__total">{claims.length} claim{claims.length !== 1 ? 's' : ''}</span>
      {(['verified', 'unverified', 'disputed', 'excluded'] as const).map(k =>
        counts[k] ? (
          <span key={k} className={`brf-evidence-pip brf-evidence-pip--${k}`}>
            {counts[k]} {VERIFICATION_LABELS[k]}
          </span>
        ) : null
      )}
    </div>
  )
}

// ─── Main component ───────────────────────────────────────────────────────────

export function BriefReviewForm({ data }: BriefReviewFormProps) {
  const initialSnapshot = createBriefSnapshot(data)

  // ── Brief field state ──────────────────────────────────────────────────────
  const [briefSummary, setBriefSummary] = useState(initialSnapshot.briefSummary)
  const [angle, setAngle] = useState(initialSnapshot.angle)
  const [audience, setAudience] = useState(initialSnapshot.audience)
  const [searchIntent, setSearchIntent] = useState(initialSnapshot.searchIntent)
  const [seoDirection, setSeoDirection] = useState(initialSnapshot.seoDirection)

  // ── Writer handoff field state ─────────────────────────────────────────────
  const [handoffSummary, setHandoffSummary] = useState(initialSnapshot.handoffSummary)
  const [writingInstructions, setWritingInstructions] = useState(initialSnapshot.writingInstructions)
  const [imageDirection, setImageDirection] = useState(initialSnapshot.imageDirection)

  // ── Action state ───────────────────────────────────────────────────────────
  const [isPending, startTransition] = useTransition()
  const [saveResult, setSaveResult] = useState<SaveBriefReviewResult | null>(null)
  const [savedSnapshot, setSavedSnapshot] = useState<BriefSnapshot>(initialSnapshot)

  const keyTakeaways = data.keyTakeaways
  const outlineItems = keyTakeaways?.recommended_outline ?? []
  const keyQuestions = keyTakeaways?.questions_to_answer ?? keyTakeaways?.key_questions ?? []
  const importantFacts = keyTakeaways?.facts_to_include ?? keyTakeaways?.important_facts ?? []
  const cautions = keyTakeaways?.cautions_or_evidence_gaps ?? keyTakeaways?.cautions ?? []
  const handoffWordCount = toWordCount(handoffSummary)

  const isDirty = useMemo(() => (
    briefSummary !== savedSnapshot.briefSummary
    || angle !== savedSnapshot.angle
    || audience !== savedSnapshot.audience
    || searchIntent !== savedSnapshot.searchIntent
    || seoDirection !== savedSnapshot.seoDirection
    || handoffSummary !== savedSnapshot.handoffSummary
    || writingInstructions !== savedSnapshot.writingInstructions
    || imageDirection !== savedSnapshot.imageDirection
  ), [
    briefSummary,
    angle,
    audience,
    searchIntent,
    seoDirection,
    handoffSummary,
    writingInstructions,
    imageDirection,
    savedSnapshot,
  ])

  const saveStateLabel = isPending
    ? 'Saving brief...'
    : saveResult?.ok
      ? (isDirty ? 'Saved, with new unsaved edits' : 'Saved')
      : (isDirty ? 'Unsaved changes' : 'No unsaved changes')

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
      if (result.ok) {
        setSavedSnapshot({
          briefSummary,
          angle,
          audience,
          searchIntent,
          seoDirection,
          handoffSummary,
          writingInstructions,
          imageDirection,
        })
      }
      if (typeof window !== 'undefined') {
        setTimeout(() => {
          document.getElementById('brf-save-status')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
        }, 50)
      }
    })
  }

  return (
    <form onSubmit={handleSubmit} className="brf-form" aria-label="Editorial Brief">
      <section className="brf-section brf-section--overview">
        <header className="brf-section__header">
          <span className="brf-section__num" aria-hidden>1</span>
          <h2 className="brf-section__heading">Overview</h2>
        </header>
        <div className="brf-field">
          <label className="brf-label" htmlFor="brf-brief-summary">
            Brief Summary
            <span className="brf-label__hint"> — high-level editorial narrative</span>
          </label>
          <textarea
            id="brf-brief-summary"
            className="brf-textarea brf-textarea--tall"
            value={briefSummary}
            onChange={(e) => setBriefSummary(e.target.value)}
            rows={6}
            placeholder="High-level summary of the research brief…"
            disabled={isPending}
          />
        </div>
      </section>

      <section className="brf-section">
        <header className="brf-section__header">
          <span className="brf-section__num" aria-hidden>2</span>
          <h2 className="brf-section__heading">Goal and Angle</h2>
        </header>

        <div className="brf-field">
          <label className="brf-label">Article Goal</label>
          {hasText(keyTakeaways?.article_goal) ? (
            <p className="brf-readable">{keyTakeaways?.article_goal}</p>
          ) : (
            <p className="brf-empty">No article goal was provided for this brief.</p>
          )}
        </div>

        <div className="brf-field">
          <label className="brf-label" htmlFor="brf-angle">
            Angle
            <span className="brf-label__hint"> — unique perspective or framing</span>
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
      </section>

      <section className="brf-section brf-section--supporting">
        <header className="brf-section__header">
          <span className="brf-section__num" aria-hidden>3</span>
          <h2 className="brf-section__heading">Audience and Intent</h2>
        </header>
        <div className="brf-row">
          <div className="brf-field">
            <label className="brf-label" htmlFor="brf-audience">
              Target Audience
            </label>
            <input
              id="brf-audience"
              type="text"
              className="brf-input"
              value={audience}
              onChange={(e) => setAudience(e.target.value)}
              placeholder="e.g. Adults 30–50 interested in weight loss"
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
              placeholder="e.g. Informational, commercial, navigational"
              disabled={isPending}
            />
          </div>
        </div>
      </section>

      <section className="brf-section">
        <header className="brf-section__header">
          <span className="brf-section__num" aria-hidden>4</span>
          <h2 className="brf-section__heading">Keyword Strategy</h2>
        </header>
        <div className="brf-field">
          <label className="brf-label" htmlFor="brf-seo-direction">
            Keywords &amp; tone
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

      <section className="brf-section">
        <header className="brf-section__header">
          <span className="brf-section__num" aria-hidden>5</span>
          <h2 className="brf-section__heading">Recommended Coverage / Outline</h2>
        </header>

        {outlineItems.length === 0 ? (
          <p className="brf-empty">No recommended outline was provided.</p>
        ) : (
          <ol className="brf-outline-list">
            {outlineItems.map((item, index) => (
              <li key={`${item.heading}-${index}`} className="brf-outline-item">
                <p className="brf-outline-item__heading">{item.heading}</p>
                {hasText(item.description) && (
                  <p className="brf-outline-item__desc">{item.description}</p>
                )}
              </li>
            ))}
          </ol>
        )}
      </section>

      <section className="brf-section">
        <header className="brf-section__header">
          <span className="brf-section__num" aria-hidden>6</span>
          <h2 className="brf-section__heading">Questions to Answer</h2>
        </header>

        {keyQuestions.length === 0 ? (
          <p className="brf-empty">No key questions were provided.</p>
        ) : (
          <ul className="brf-bullet-list">
            {keyQuestions.map((question, index) => (
              <li key={`${question}-${index}`} className="brf-bullet-list__item">{question}</li>
            ))}
          </ul>
        )}
      </section>

      <section className="brf-section">
        <header className="brf-section__header">
          <span className="brf-section__num" aria-hidden>7</span>
          <h2 className="brf-section__heading">Facts to Include</h2>
        </header>

        {importantFacts.length === 0 ? (
          <p className="brf-empty">No important facts were provided.</p>
        ) : (
          <ul className="brf-bullet-list">
            {importantFacts.map((fact, index) => (
              <li key={`${fact}-${index}`} className="brf-bullet-list__item">{fact}</li>
            ))}
          </ul>
        )}
      </section>

      <section className="brf-section">
        <header className="brf-section__header">
          <span className="brf-section__num" aria-hidden>8</span>
          <h2 className="brf-section__heading">Cautions / Evidence Gaps</h2>
        </header>

        {cautions.length === 0 ? (
          <p className="brf-empty">No cautions were provided.</p>
        ) : (
          <ul className="brf-bullet-list brf-bullet-list--caution">
            {cautions.map((item, index) => (
              <li key={`${item}-${index}`} className="brf-bullet-list__item">{item}</li>
            ))}
          </ul>
        )}
      </section>

      <section className="brf-section">
        <header className="brf-section__header">
          <span className="brf-section__num" aria-hidden>9</span>
          <h2 className="brf-section__heading">Source Summary</h2>
        </header>

        <details className="brf-disclosure">
          <summary className="brf-disclosure__toggle">Show source summary</summary>
          {hasText(keyTakeaways?.source_summary) ? (
            <p className="brf-readable">{keyTakeaways?.source_summary}</p>
          ) : (
            <p className="brf-empty">No source summary was provided.</p>
          )}
        </details>
      </section>

      <section className="brf-section brf-section--supporting">
        <header className="brf-section__header">
          <span className="brf-section__num" aria-hidden>10</span>
          <h2 className="brf-section__heading">Claim Verification Summary</h2>
        </header>

        <details className="brf-disclosure">
          <summary className="brf-disclosure__toggle">Show claim verification summary</summary>
          {hasText(keyTakeaways?.claim_verification_summary) ? (
            <p className="brf-readable">{keyTakeaways?.claim_verification_summary}</p>
          ) : (
            <p className="brf-empty">No claim verification summary was provided.</p>
          )}
        </details>
      </section>

      <section className="brf-section brf-section--handoff">
        <header className="brf-section__header">
          <span className="brf-section__num" aria-hidden>H</span>
          <h2 className="brf-section__heading">Writer Handoff for GPT2</h2>
          {data.handoff && (
            <StatusBadge
              status={data.handoff.handoffStatus}
              className="brf-badge--inline"
            />
          )}
        </header>

        <p className="brf-handoff-note">
          This is the short operational dispatch for GPT2, not the full editorial brief.
        </p>

        {data.handoff ? (
          <>
            <div className="brf-field">
              <label className="brf-label" htmlFor="brf-handoff-summary">
                Writer Brief
                <span className="brf-label__hint"> — concise operational summary for GPT2</span>
              </label>
              <p className="brf-inline-meta">
                {handoffWordCount} word{handoffWordCount === 1 ? '' : 's'}
              </p>
              <textarea
                id="brf-handoff-summary"
                className="brf-textarea"
                value={handoffSummary}
                onChange={(e) => setHandoffSummary(e.target.value)}
                rows={4}
                placeholder="Operational handoff for GPT2 in concise language..."
                disabled={isPending}
              />
            </div>

            <div className="brf-field">
              <label className="brf-label" htmlFor="brf-writing-instructions">
                Operational Instructions
                <span className="brf-label__hint"> — execution details, constraints, and must-cover points</span>
              </label>
              <textarea
                id="brf-writing-instructions"
                className="brf-textarea"
                value={writingInstructions}
                onChange={(e) => setWritingInstructions(e.target.value)}
                rows={5}
                placeholder="Specific must-include points, section structure, style notes…"
                disabled={isPending}
              />
            </div>

            <div className="brf-field">
              <label className="brf-label" htmlFor="brf-image-direction">
                Image Direction
                <span className="brf-label__hint"> — optional production cue for image treatment</span>
              </label>
              <textarea
                id="brf-image-direction"
                className="brf-textarea"
                value={imageDirection}
                onChange={(e) => setImageDirection(e.target.value)}
                rows={2}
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

      <section className="brf-section brf-section--supporting">
        <header className="brf-section__header">
          <span className="brf-section__num" aria-hidden>12</span>
          <h2 className="brf-section__heading">Supporting Sources</h2>
        </header>

        {data.sources.length === 0 ? (
          <p className="brf-empty">No sources recorded for this brief.</p>
        ) : (
          <>
            {/* Credibility summary bar — primary view */}
            <SourceSummaryBar sources={data.sources} />

            {/* Full source list — secondary, collapsed by default when long */}
            <details className="brf-disclosure">
              <summary className="brf-disclosure__toggle">
                Show all {data.sources.length} sources
              </summary>
              <ul className="brf-source-list">
                {data.sources.map((src) => {
                  const host = hostname(src.url)
                  return (
                    <li key={src.id} className="brf-source-item">
                      <div className="brf-source-item__main">
                        {src.url ? (
                          <a href={src.url} target="_blank" rel="noopener noreferrer" className="brf-source-item__title">
                            {src.title ?? host ?? 'Untitled source'}
                          </a>
                        ) : (
                          <span className="brf-source-item__title brf-source-item__title--no-url">
                            {src.title ?? 'Untitled source'}
                          </span>
                        )}
                      </div>
                      <div className="brf-source-item__meta">
                        {host && <span className="brf-source-item__domain">{host}</span>}
                        {src.publisher && src.publisher !== host && (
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
            </details>
          </>
        )}
      </section>

      <section className="brf-section brf-section--supporting">
        <header className="brf-section__header">
          <span className="brf-section__num" aria-hidden>13</span>
          <h2 className="brf-section__heading">Supporting Claims</h2>
        </header>

        {data.claims.length === 0 ? (
          <p className="brf-empty">No claims recorded for this brief.</p>
        ) : (
          <>
            {/* Verification summary bar — primary view */}
            <ClaimSummaryBar claims={data.claims} />

            {/* Full claim list — secondary, collapsed by default when long */}
            <details className="brf-disclosure">
              <summary className="brf-disclosure__toggle">
                Show all {data.claims.length} claims
              </summary>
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
            </details>
          </>
        )}
      </section>

      <section className="brf-section brf-section--actions">
        {saveResult && (
          <div
            id="brf-save-status"
            className={`brf-status ${saveResult.ok ? 'brf-status--ok' : 'brf-status--error'}`}
            role="status"
            aria-live="polite"
          >
            {saveResult.ok
              ? '✓ Brief saved. Review the handoff section before running GPT2.'
              : `✗ ${saveResult.error ?? 'Save failed. Please try again.'}`}
          </div>
        )}

        <PageActionBar
          className="brf-sticky-actions"
          primary={(
            <button type="submit" className="brf-btn brf-btn--primary" disabled={isPending}>
              {isPending ? 'Saving...' : 'Save Brief'}
            </button>
          )}
          secondary={[
            <PageActionLink
              key="back"
              href={`/admin/content-requests/${data.contentRequestId}`}
              label="Back to request"
              tone="ghost"
            />,
          ]}
          hint={(
            <span className={`brf-save-indicator brf-save-indicator--${isPending ? 'saving' : isDirty ? 'dirty' : 'clean'}`}>
              {saveStateLabel}. Save your edits, then return to the request detail page to run GPT2.
            </span>
          )}
        />
      </section>

      <style>{STYLES}</style>
    </form>
  )
}

// ─── Styles ───────────────────────────────────────────────────────────────────

const STYLES = `
  .brf-form {
    display: flex;
    flex-direction: column;
    gap: 0;
    max-width: 900px;
    padding-bottom: 6.5rem;
  }

  .brf-section {
    padding: 1.9rem 0;
    border-bottom: 1px solid var(--shelly-color-border, #e0e0e0);
    display: flex;
    flex-direction: column;
    gap: 1.1rem;
    order: 3;
  }
  .brf-section:last-of-type { border-bottom: none; }
  .brf-section--overview { order: 1; }
  .brf-section--handoff { order: 2; }
  .brf-section--supporting {
    order: 20;
    padding: 1.1rem;
    border: 1px dashed #d6dbe3;
    border-radius: 10px;
    background: #fafbfd;
  }
  .brf-section--actions {
    order: 99;
    padding-top: 1.5rem;
    gap: 0.75rem;
    border-bottom: none;
  }
  .brf-section--handoff {
    background: linear-gradient(180deg, rgba(5, 124, 91, 0.05), rgba(5, 124, 91, 0.01));
    border: 1px solid rgba(5, 124, 91, 0.2);
    border-radius: 10px;
    padding: 1.2rem;
    margin-top: 0.5rem;
    margin-bottom: 0.5rem;
  }

  .brf-section__header {
    display: flex;
    align-items: center;
    gap: 0.6rem;
    margin-bottom: 0.25rem;
  }
  .brf-section__num {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 1.5rem;
    height: 1.5rem;
    border-radius: 50%;
    background: var(--shelly-color-primary, #1a1a2e);
    color: #fff;
    font-size: 0.65rem;
    font-weight: 700;
    flex-shrink: 0;
    line-height: 1;
  }
  .brf-section__heading {
    margin: 0;
    font-size: 1.12rem;
    font-weight: 800;
    color: var(--shelly-color-primary, #1a1a2e);
    flex: 1;
  }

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
    font-size: 0.84rem;
    font-weight: 700;
    color: #2d2d3d;
    letter-spacing: 0.01em;
  }
  .brf-label__hint {
    font-weight: 400;
    color: #72727e;
    font-style: italic;
  }
  .brf-inline-meta {
    margin: 0;
    font-size: 0.74rem;
    color: #6f6f7e;
  }
  .brf-readable {
    margin: 0;
    font-size: 0.95rem;
    line-height: 1.72;
    color: #252537;
    white-space: pre-wrap;
  }
  .brf-handoff-note {
    margin: 0;
    font-size: 0.84rem;
    line-height: 1.55;
    color: #2e4f45;
  }

  .brf-input, .brf-textarea {
    width: 100%;
    padding: 0.65rem 0.8rem;
    border: 1px solid var(--shelly-color-border, #ddd);
    border-radius: 8px;
    font-size: 0.9rem;
    font-family: inherit;
    color: var(--shelly-color-primary, #1a1a2e);
    background: #fff;
    transition: border-color 0.15s;
    box-sizing: border-box;
    resize: vertical;
    line-height: 1.55;
  }
  .brf-textarea--tall { min-height: 130px; }
  .brf-input:focus, .brf-textarea:focus {
    outline: none;
    border-color: var(--shelly-color-accent, #0066cc);
    box-shadow: 0 0 0 3px rgba(0,102,204,0.1);
  }
  .brf-input:disabled, .brf-textarea:disabled {
    opacity: 0.6;
    background: var(--shelly-color-surface, #f5f5f5);
    cursor: not-allowed;
  }

  .brf-outline-list,
  .brf-bullet-list {
    margin: 0;
    padding-left: 1.2rem;
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }
  .brf-outline-item,
  .brf-bullet-list__item {
    color: #2b2b3f;
    line-height: 1.55;
    font-size: 0.9rem;
  }
  .brf-outline-item__heading {
    margin: 0;
    font-weight: 700;
  }
  .brf-outline-item__desc {
    margin: 0.2rem 0 0;
    color: #5b5b71;
    font-size: 0.88rem;
    line-height: 1.5;
  }
  .brf-bullet-list--caution .brf-bullet-list__item {
    color: #6b3d2f;
  }

  .brf-evidence-bar {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    flex-wrap: wrap;
    padding: 0.6rem 0.85rem;
    background: var(--shelly-color-surface, #f7f7f7);
    border-radius: 6px;
    border: 1px solid var(--shelly-color-border, #e5e5e5);
  }
  .brf-evidence-bar__total {
    font-size: 0.82rem;
    font-weight: 700;
    color: var(--shelly-color-primary, #1a1a2e);
    margin-right: 0.25rem;
  }
  .brf-evidence-pip {
    display: inline-flex;
    align-items: center;
    padding: 0.12rem 0.45rem;
    border-radius: 99px;
    font-size: 0.68rem;
    font-weight: 600;
    border: 1px solid transparent;
  }
  .brf-evidence-pip--cred-high    { background: #e8f5e9; color: #2e7d32; }
  .brf-evidence-pip--cred-medium  { background: #fff3cd; color: #856404; }
  .brf-evidence-pip--cred-low     { background: #fce4ec; color: #880e4f; }
  .brf-evidence-pip--cred-unreviewed { background: #eff3ff; color: #3e5f9f; }
  .brf-evidence-pip--cred-unknown { background: #f5f5f5; color: #888; border-color: #ddd; }
  .brf-evidence-pip--verified     { background: #e8f5e9; color: #2e7d32; }
  .brf-evidence-pip--unverified   { background: #fff3cd; color: #856404; }
  .brf-evidence-pip--disputed     { background: #fce4ec; color: #880e4f; }
  .brf-evidence-pip--excluded     { background: #f5f5f5; color: #888; border-color: #ddd; }

  .brf-disclosure {
    border: 1px solid var(--shelly-color-border, #e5e5e5);
    border-radius: 6px;
    overflow: hidden;
    background: #fff;
  }
  .brf-disclosure__toggle {
    display: block;
    padding: 0.5rem 0.85rem;
    font-size: 0.78rem;
    font-weight: 600;
    color: var(--shelly-color-accent, #0066cc);
    background: var(--shelly-color-surface, #f7f7f7);
    cursor: pointer;
    user-select: none;
    list-style: none;
  }
  .brf-disclosure__toggle::-webkit-details-marker { display: none; }
  .brf-disclosure__toggle::before { content: '+ '; }
  details[open] .brf-disclosure__toggle::before { content: '− '; }
  .brf-disclosure__toggle:hover { background: #efefef; }
  .brf-disclosure > p {
    padding: 0.8rem;
  }

  .brf-source-list {
    list-style: none;
    margin: 0;
    padding: 0.5rem 0.75rem;
    display: flex;
    flex-direction: column;
    gap: 0.55rem;
  }
  .brf-source-item {
    padding: 0.55rem 0.75rem;
    border-radius: 5px;
    background: #fff;
    border: 1px solid var(--shelly-color-border, #eee);
    display: flex;
    flex-direction: column;
    gap: 0.3rem;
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
  .brf-source-item__domain      { font-size: 0.72rem; color: #888; }
  .brf-source-item__publisher   { font-size: 0.72rem; color: #aaa; }

  .brf-claim-list {
    list-style: none;
    margin: 0;
    padding: 0.5rem 0.75rem;
    counter-reset: claim-counter;
    display: flex;
    flex-direction: column;
    gap: 0.55rem;
  }
  .brf-claim-item {
    padding: 0.6rem 0.75rem 0.6rem 1.85rem;
    border-radius: 5px;
    background: #fff;
    border: 1px solid var(--shelly-color-border, #eee);
    position: relative;
    counter-increment: claim-counter;
    display: flex;
    flex-direction: column;
    gap: 0.3rem;
  }
  .brf-claim-item::before {
    content: counter(claim-counter) ".";
    position: absolute;
    left: 0.6rem;
    top: 0.7rem;
    font-size: 0.7rem;
    font-weight: 700;
    color: #bbb;
  }
  .brf-claim-item__text {
    margin: 0;
    font-size: 0.875rem;
    color: var(--shelly-color-primary, #1a1a2e);
    line-height: 1.55;
  }
  .brf-claim-item__meta {
    display: flex;
    align-items: center;
    gap: 0.35rem;
    flex-wrap: wrap;
  }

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
  .brf-badge--inline { margin-left: auto; flex-shrink: 0; }
  .brf-badge--ready        { background: #e8f5e9; color: #2e7d32; }
  .brf-badge--draft        { background: #fff3cd; color: #856404; }
  .brf-badge--processing   { background: #e3f2fd; color: #1565c0; }

  .brf-badge--source-type  { background: #f5f5f5; color: #777; border-color: #ddd; }

  .brf-badge--cred-high    { background: #e8f5e9; color: #2e7d32; }
  .brf-badge--cred-medium  { background: #fff3cd; color: #856404; }
  .brf-badge--cred-low     { background: #fce4ec; color: #880e4f; }
  .brf-badge--cred-unreviewed { background: #eff3ff; color: #3e5f9f; }
  .brf-badge--cred-unknown { background: #f5f5f5; color: #888; border-color: #ddd; }

  .brf-badge--claim-type              { background: #f5f5f5; color: #666; border-color: #ddd; }
  .brf-badge--verification-verified   { background: #e8f5e9; color: #2e7d32; }
  .brf-badge--verification-unverified { background: #fff3cd; color: #856404; }
  .brf-badge--verification-disputed   { background: #fce4ec; color: #880e4f; }
  .brf-badge--verification-excluded   { background: #f5f5f5; color: #888; border-color: #ddd; }

  /* ── Actions ─────────────────────────────────────────────────────────────── */
  .brf-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    padding: 0.5rem 1.25rem;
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
    background: var(--shelly-color-primary, #1a1a2e);
    color: #fff;
  }
  .brf-btn--primary:hover:not(:disabled) { opacity: 0.82; }
  .brf-btn--ghost {
    background: var(--shelly-color-surface, #f0f0f0);
    color: var(--shelly-color-primary, #1a1a2e);
    border: 1px solid var(--shelly-color-border, #ccc);
  }
  .brf-btn--ghost:hover { opacity: 0.8; }

  /* ── Status feedback ─────────────────────────────────────────────────────── */
  .brf-status {
    padding: 0.65rem 1rem;
    border-radius: 5px;
    font-size: 0.875rem;
    font-weight: 500;
    line-height: 1.4;
  }
  .brf-status--ok    { background: #e8f5e9; color: #2e7d32; border: 1px solid #c8e6c9; }
  .brf-status--error { background: #fce4ec; color: #880e4f; border: 1px solid #f8bbd0; }

  .brf-sticky-actions {
    position: sticky;
    bottom: 0.75rem;
    z-index: 10;
    background: rgba(255, 255, 255, 0.97);
    border: 1px solid var(--shelly-color-border, #e0e0e0);
    border-radius: 10px;
    padding: 0.9rem;
    margin-top: 0;
    backdrop-filter: blur(2px);
  }
  .brf-save-indicator {
    font-style: normal;
    font-weight: 600;
  }
  .brf-save-indicator--saving { color: #1e5b98; }
  .brf-save-indicator--dirty { color: #8d5a0a; }
  .brf-save-indicator--clean { color: #2e7d32; }

  .brf-empty {
    margin: 0;
    font-size: 0.88rem;
    color: #7c7c8e;
    font-style: italic;
  }

  @media (max-width: 760px) {
    .brf-form { padding-bottom: 8rem; }
    .brf-sticky-actions {
      bottom: 0;
      border-radius: 8px;
    }
  }
`
