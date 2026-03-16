'use client'

/**
 * app/admin/article-versions/[versionId]/proofread/DraftReviewForm.tsx
 *
 * Phase 6 — GPT 2 Draft Review: client-side form.
 *
 * 'use client' component that manages local form state for all editable fields
 * of an article_versions row. Calls `saveProofreadEdits` server action via
 * `useTransition` on submit. The same action is shared with the content-request-
 * scoped proofread page — versionId is the authoritative save key in both cases.
 *
 * SECTION STRUCTURE:
 *   § A  Article Metadata  — title, slug, excerpt
 *   § B  SEO               — seo_title, seo_description, seo_keywords
 *   § C  Featured Image    — read-only display of featured_image_plan JSONB
 *   § D  Structured Body   — block-by-block preview + isolated JSON textarea
 *   § E  Editorial Notes   — version_notes
 *   § F  Save / Status     — save button, feedback, back link, next-step hints
 *
 * BODY_STRUCTURED APPROACH (MVP):
 *   A human-readable block preview (§ D preview panel) lets editors read the
 *   article content without decoding raw JSON. Below it, a clearly isolated
 *   JSON textarea ("Internal: direct JSON edit") enables direct patching when
 *   corrections are needed. Leave it blank to preserve the existing body.
 *
 * FEATURED IMAGE PLAN (§ C):
 *   Shown read-only as pretty-printed JSON in Phase 6. A structured editor
 *   will be added in Phase 7+ when the image planning workflow is formalised.
 *
 * EXTENSION POINTS:
 *   - § F: Add an "Request Approval" button once requestApproval server action
 *     is wired. Gate it on version_status === 'draft' and a clean save state.
 *   - § F: Add a "Preview" link once packages/rendering preview route is ready.
 *     Do NOT duplicate rendering logic — import from packages/rendering only.
 *   - § C: Replace the read-only JSON display with a structured image plan editor
 *     when the image planning workflow is formalised (Phase 7+).
 *   - § D: Replace the JSON textarea with a proper block editor (Phase 7+).
 *     Keep the JSON textarea as an ops/dev escape hatch even after that.
 */

import { useState, useTransition } from 'react'
import type { DraftReviewData } from '@/lib/admin/draft-review'
import { saveProofreadEdits } from '@/app/admin/actions/save-proofread'
import type { SaveProofreadResult } from '@/app/admin/actions/save-proofread'

// ─── Block preview helpers ────────────────────────────────────────────────────

interface BodyBlock {
  type?: string
  heading?: string
  paragraphs?: string[]
  bullet_points?: string[]
  [key: string]: unknown
}

function extractBlocks(raw: unknown): BodyBlock[] | null {
  if (!raw || typeof raw !== 'object') return null
  if (Array.isArray(raw)) return raw as BodyBlock[]
  const obj = raw as Record<string, unknown>
  if (Array.isArray(obj.sections)) return obj.sections as BodyBlock[]
  if (Array.isArray(obj.blocks)) return obj.blocks as BodyBlock[]
  return null
}

// ─── Block preview panel ──────────────────────────────────────────────────────

function BodyBlockPreview({ bodyStructured }: { bodyStructured: unknown }) {
  const blocks = extractBlocks(bodyStructured)

  if (!blocks) {
    return (
      <p className="pf-body-preview__empty">
        Body structure could not be parsed for preview. Use the JSON editor below.
      </p>
    )
  }

  if (blocks.length === 0) {
    return <p className="pf-body-preview__empty">No blocks found in body_structured.</p>
  }

  return (
    <div className="pf-body-preview__blocks">
      {blocks.map((block, idx) => (
        <div key={idx} className="pf-body-block">
          <div className="pf-body-block__header">
            <span className="pf-body-block__index">Block {idx + 1}</span>
            {block.type && (
              <span className="pf-body-block__type">{block.type}</span>
            )}
          </div>

          {block.heading && (
            <p className="pf-body-block__heading">{block.heading}</p>
          )}

          {Array.isArray(block.paragraphs) && block.paragraphs.length > 0 && (
            <div className="pf-body-block__paragraphs">
              {(block.paragraphs as string[]).map((p, pi) => (
                <p key={pi} className="pf-body-block__para">{p}</p>
              ))}
            </div>
          )}

          {Array.isArray(block.bullet_points) && block.bullet_points.length > 0 && (
            <ul className="pf-body-block__bullets">
              {(block.bullet_points as string[]).map((b, bi) => (
                <li key={bi}>{b}</li>
              ))}
            </ul>
          )}
        </div>
      ))}
    </div>
  )
}

// ─── Featured image plan display ─────────────────────────────────────────────

function FeaturedImagePlanDisplay({ plan }: { plan: unknown }) {
  if (!plan) {
    return <p className="pf-body-preview__empty">No featured image plan was produced by GPT 2.</p>
  }

  let prettyJson = ''
  try {
    prettyJson = JSON.stringify(plan, null, 2)
  } catch {
    return <p className="pf-body-preview__empty">Image plan could not be parsed for display.</p>
  }

  /**
   * Try to render common top-level text fields first for readability.
   * Fall back to raw JSON display for unrecognised shapes.
   *
   * PHASE 7 EXTENSION: Replace this with a structured editor when the
   * image planning schema is formalised and editing is required.
   */
  const obj = typeof plan === 'object' && plan !== null && !Array.isArray(plan)
    ? (plan as Record<string, unknown>)
    : null

  if (obj) {
    const knownFields = ['description', 'style', 'subject', 'mood', 'alt_text', 'caption', 'prompt']
    const foundFields = knownFields.filter((k) => typeof obj[k] === 'string' && obj[k])
    if (foundFields.length > 0) {
      return (
        <dl className="pf-image-plan-dl">
          {foundFields.map((k) => (
            <div key={k} className="pf-image-plan-dl__row">
              <dt>{k.replace(/_/g, ' ')}</dt>
              <dd>{obj[k] as string}</dd>
            </div>
          ))}
          {Object.keys(obj).some((k) => !knownFields.includes(k)) && (
            <div className="pf-image-plan-dl__row pf-image-plan-dl__row--full">
              <dt>Full JSON</dt>
              <dd>
                <pre className="pf-image-plan-json">{prettyJson}</pre>
              </dd>
            </div>
          )}
        </dl>
      )
    }
  }

  return <pre className="pf-image-plan-json">{prettyJson}</pre>
}

// ─── Props ────────────────────────────────────────────────────────────────────

interface DraftReviewFormProps {
  data: DraftReviewData
}

// ─── Main component ───────────────────────────────────────────────────────────

export function DraftReviewForm({ data }: DraftReviewFormProps) {
  // ── Field state ────────────────────────────────────────────────────────────
  const [title, setTitle] = useState(data.title)
  const [slug, setSlug] = useState(data.slug)
  const [excerpt, setExcerpt] = useState(data.excerpt ?? '')
  const [seoTitle, setSeoTitle] = useState(data.seoTitle ?? '')
  const [seoDescription, setSeoDescription] = useState(data.seoDescription ?? '')
  const [seoKeywordsRaw, setSeoKeywordsRaw] = useState(
    data.seoKeywords?.join(', ') ?? '',
  )
  const [versionNotes, setVersionNotes] = useState(data.versionNotes ?? '')

  // body_structured JSON editor — starts empty (blank = no patch on save)
  const [bodyJson, setBodyJson] = useState('')
  const [showJsonEditor, setShowJsonEditor] = useState(false)

  // ── Action state ───────────────────────────────────────────────────────────
  const [isPending, startTransition] = useTransition()
  const [saveResult, setSaveResult] = useState<SaveProofreadResult | null>(null)

  // ── Submit ─────────────────────────────────────────────────────────────────
  function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setSaveResult(null)

    startTransition(async () => {
      const result = await saveProofreadEdits({
        versionId: data.versionId,
        title,
        slug,
        excerpt,
        seoTitle,
        seoDescription,
        seoKeywordsRaw,
        versionNotes,
        bodyStructuredJson: showJsonEditor ? bodyJson : '',
      })
      setSaveResult(result)

      if (typeof window !== 'undefined') {
        setTimeout(() => {
          document.getElementById('drf-save-status')?.scrollIntoView({
            behavior: 'smooth',
            block: 'nearest',
          })
        }, 50)
      }
    })
  }

  function loadCurrentBodyIntoEditor() {
    try {
      setBodyJson(JSON.stringify(data.bodyStructured, null, 2))
    } catch {
      setBodyJson('')
    }
    setShowJsonEditor(true)
  }

  // ── Render ─────────────────────────────────────────────────────────────────
  return (
    <form onSubmit={handleSubmit} className="pf-form" noValidate>

      {/* ══ § A: ARTICLE METADATA ═══════════════════════════════════════════ */}
      <section className="pf-section">
        <h2 className="pf-section__heading">§ A — Article Metadata</h2>

        <div className="pf-field">
          <label className="pf-label" htmlFor="drf-title">Headline / Title</label>
          <input
            id="drf-title"
            className="pf-input"
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            required
            maxLength={300}
            disabled={isPending}
          />
          <span className="pf-field__hint">{title.length} / 300 chars</span>
        </div>

        <div className="pf-field">
          <label className="pf-label" htmlFor="drf-slug">Slug</label>
          <input
            id="drf-slug"
            className="pf-input pf-input--mono"
            type="text"
            value={slug}
            onChange={(e) => setSlug(e.target.value.toLowerCase().replace(/\s+/g, '-'))}
            required
            maxLength={200}
            disabled={isPending}
            placeholder="my-article-slug"
          />
          <span className="pf-field__hint">
            Lowercase, hyphens only. Used in the published URL.
          </span>
        </div>

        <div className="pf-field">
          <label className="pf-label" htmlFor="drf-excerpt">Excerpt / Dek</label>
          <textarea
            id="drf-excerpt"
            className="pf-textarea"
            value={excerpt}
            onChange={(e) => setExcerpt(e.target.value)}
            rows={3}
            maxLength={500}
            disabled={isPending}
            placeholder="Short summary shown in article listings and social previews."
          />
          <span className="pf-field__hint">{excerpt.length} / 500 chars</span>
        </div>
      </section>

      {/* ══ § B: SEO ════════════════════════════════════════════════════════ */}
      <section className="pf-section">
        <h2 className="pf-section__heading">§ B — SEO</h2>

        <div className="pf-field">
          <label className="pf-label" htmlFor="drf-seo-title">SEO Title</label>
          <input
            id="drf-seo-title"
            className="pf-input"
            type="text"
            value={seoTitle}
            onChange={(e) => setSeoTitle(e.target.value)}
            maxLength={160}
            disabled={isPending}
            placeholder="Title for search engines (defaults to headline if blank)"
          />
          <span className="pf-field__hint">{seoTitle.length} / 160 chars · ideal ≤ 60</span>
        </div>

        <div className="pf-field">
          <label className="pf-label" htmlFor="drf-seo-desc">SEO Description</label>
          <textarea
            id="drf-seo-desc"
            className="pf-textarea"
            value={seoDescription}
            onChange={(e) => setSeoDescription(e.target.value)}
            rows={3}
            maxLength={320}
            disabled={isPending}
            placeholder="Meta description for search results. Aim for 120–160 characters."
          />
          <span className="pf-field__hint">{seoDescription.length} / 320 chars · ideal 120–160</span>
        </div>

        <div className="pf-field">
          <label className="pf-label" htmlFor="drf-keywords">SEO Keywords</label>
          <input
            id="drf-keywords"
            className="pf-input"
            type="text"
            value={seoKeywordsRaw}
            onChange={(e) => setSeoKeywordsRaw(e.target.value)}
            maxLength={500}
            disabled={isPending}
            placeholder="keyword one, keyword two, keyword three"
          />
          <span className="pf-field__hint">
            Comma-separated.
            {seoKeywordsRaw.trim()
              ? ` ${seoKeywordsRaw.split(',').filter((k) => k.trim()).length} keyword(s).`
              : ' Leave blank for none.'}
          </span>
        </div>
      </section>

      {/* ══ § C: FEATURED IMAGE PLAN ════════════════════════════════════════
          Read-only in Phase 6. Editing the image plan will be added in Phase 7+
          when the image workflow is formalised. */}
      <section className="pf-section">
        <h2 className="pf-section__heading">§ C — Featured Image Plan</h2>
        <p className="pf-section__desc">
          Read-only. GPT 2 image guidance — review before handing off to design.
          {/*
           * PHASE 7 EXTENSION: Replace this read-only display with an editable
           * image plan form when the image planning workflow is built. The JSON
           * will need a stable schema before exposing a structured editor.
           */}
        </p>
        <div className="pf-image-plan-surface">
          <FeaturedImagePlanDisplay plan={data.featuredImagePlan} />
        </div>
      </section>

      {/* ══ § D: STRUCTURED BODY REVIEW ═════════════════════════════════════ */}
      <section className="pf-section">
        <h2 className="pf-section__heading">§ D — Structured Body Review</h2>
        <p className="pf-section__desc">
          Block-by-block preview derived from <code>body_structured</code>.
          Use the JSON editor below only when direct corrections are needed.
        </p>

        {/* Read-only block preview */}
        <div className="pf-body-preview">
          <BodyBlockPreview bodyStructured={data.bodyStructured} />
        </div>

        {/* Isolated JSON editor (temporary fallback — see PHASE 7 note) */}
        <div className="pf-json-editor-zone">
          <div className="pf-json-editor-zone__header">
            <h3 className="pf-json-editor-zone__title">
              Internal: Direct JSON edit
              <span className="pf-json-editor-zone__badge">temporary fallback</span>
            </h3>
            {!showJsonEditor ? (
              <button
                type="button"
                className="pf-btn pf-btn--ghost"
                onClick={loadCurrentBodyIntoEditor}
                disabled={isPending}
              >
                Open JSON editor
              </button>
            ) : (
              <button
                type="button"
                className="pf-btn pf-btn--ghost"
                onClick={() => { setShowJsonEditor(false); setBodyJson('') }}
                disabled={isPending}
              >
                Close &amp; discard JSON edits
              </button>
            )}
          </div>

          {showJsonEditor && (
            <>
              <p className="pf-json-editor-zone__warning">
                ⚠ Editing this field will overwrite <code>body_structured</code> on save.
                Leave blank to keep the current body unchanged.
                Ensure valid JSON before saving — invalid values are rejected.
              </p>
              {/*
               * PHASE 7 EXTENSION: Replace this textarea with a proper block-level
               * editor when the rich editing surface is built. Keep this JSON
               * textarea as a development/ops escape hatch even then.
               */}
              <textarea
                className="pf-textarea pf-textarea--json"
                value={bodyJson}
                onChange={(e) => setBodyJson(e.target.value)}
                rows={24}
                disabled={isPending}
                spellCheck={false}
                aria-label="body_structured JSON editor"
                placeholder="Paste or edit valid JSON. Leave blank to keep the current body."
              />
              <span className="pf-field__hint">
                {bodyJson.trim()
                  ? (() => {
                      try { JSON.parse(bodyJson); return '✓ Valid JSON — will be saved.' }
                      catch { return '✗ Invalid JSON — fix before saving.' }
                    })()
                  : 'Blank — body_structured will not be modified on save.'}
              </span>
            </>
          )}
        </div>
      </section>

      {/* ══ § E: EDITORIAL NOTES ════════════════════════════════════════════ */}
      <section className="pf-section">
        <h2 className="pf-section__heading">§ E — Editorial Notes</h2>

        <div className="pf-field">
          <label className="pf-label" htmlFor="drf-notes">Version Notes</label>
          <textarea
            id="drf-notes"
            className="pf-textarea"
            value={versionNotes}
            onChange={(e) => setVersionNotes(e.target.value)}
            rows={4}
            maxLength={1000}
            disabled={isPending}
            placeholder="Internal notes for this version. Not published. Use for editorial decisions, open questions, or review context."
          />
          <span className="pf-field__hint">{versionNotes.length} / 1000 chars</span>
        </div>
      </section>

      {/* ══ § F: SAVE / STATUS ══════════════════════════════════════════════ */}
      <section className="pf-section pf-section--actions">
        <h2 className="pf-section__heading">§ F — Save &amp; Status</h2>

        {/* Save feedback */}
        {saveResult && (
          <div
            id="drf-save-status"
            className={`pf-feedback pf-feedback--${saveResult.ok ? 'success' : 'error'}`}
            role="status"
            aria-live="polite"
          >
            {saveResult.ok
              ? '✓ Changes saved successfully.'
              : `✗ Save failed: ${saveResult.error}`}
          </div>
        )}

        <div className="pf-actions-row">
          <button
            type="submit"
            className="pf-btn pf-btn--primary"
            disabled={isPending}
          >
            {isPending ? 'Saving…' : 'Save editorial changes'}
          </button>

          {/*
           * APPROVAL ACTION ATTACHMENT POINT (Phase 6 next step):
           * Add a "Request Approval" button here that calls a
           * `requestApproval({ versionId })` server action. Set
           * version_status = 'pending_approval' and log to approval_logs.
           * Gate it: show only when version_status === 'draft' and
           * saveResult?.ok === true (or no unsaved changes remain).
           */}

          <a
            href={`/admin/content-requests/${data.contentRequestId}`}
            className="pf-btn pf-btn--ghost"
          >
            ← Back to request
          </a>
        </div>

        {/* Next-step summary for editorial orientation */}
        <div className="pf-next-steps">
          <p className="pf-next-steps__label">Coming next:</p>
          <ul className="pf-next-steps__list">
            <li>
              Approval — request editorial sign-off (sets version to{' '}
              <code>pending_approval</code>)
            </li>
            <li>Layout assignment — assign a rendering layout template to this version</li>
            {/*
             * PREVIEW ATTACHMENT POINT (Phase 6 / Phase 7):
             * Add a "Preview" link here that uses `packages/rendering` to assemble
             * a render payload from this version's body_structured + slot assignments.
             * Do NOT duplicate rendering logic — import from packages/rendering only.
             */}
            <li>
              Preview — render using the shared <code>packages/rendering</code> layer
            </li>
          </ul>
        </div>
      </section>

      <style>{STYLES}</style>
    </form>
  )
}

// ─── Styles ───────────────────────────────────────────────────────────────────

const STYLES = `
  /* ── Form layout ─────────────────────────────────────────────────────── */
  .pf-form {
    display: flex;
    flex-direction: column;
    gap: 0;
  }

  /* ── Sections ────────────────────────────────────────────────────────── */
  .pf-section {
    padding: 1.5rem 0;
    border-bottom: 1px solid var(--shelly-color-border, #e0e0e0);
    display: flex;
    flex-direction: column;
    gap: 1rem;
  }
  .pf-section:last-child { border-bottom: none; }
  .pf-section--actions   { border-bottom: none; }

  .pf-section__heading {
    margin: 0;
    font-size: 0.9rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: #888;
  }
  .pf-section__desc {
    margin: 0;
    font-size: 0.8rem;
    color: #aaa;
    font-style: italic;
  }

  /* ── Fields ──────────────────────────────────────────────────────────── */
  .pf-field {
    display: flex;
    flex-direction: column;
    gap: 0.3rem;
  }
  .pf-label {
    font-size: 0.78rem;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    color: #555;
  }
  .pf-input,
  .pf-textarea {
    width: 100%;
    box-sizing: border-box;
    padding: 0.5rem 0.65rem;
    border: 1px solid var(--shelly-color-border, #d0d0d0);
    border-radius: 5px;
    font-size: 0.9rem;
    font-family: inherit;
    background: #fff;
    color: var(--shelly-color-text, #2d2d2d);
    transition: border-color 0.15s;
  }
  .pf-input:focus,
  .pf-textarea:focus {
    outline: none;
    border-color: var(--shelly-color-accent, #0066cc);
    box-shadow: 0 0 0 2px rgba(0,102,204,0.12);
  }
  .pf-input:disabled,
  .pf-textarea:disabled {
    opacity: 0.6;
    cursor: not-allowed;
  }
  .pf-input--mono { font-family: var(--shelly-font-mono, monospace); font-size: 0.85rem; }
  .pf-textarea { resize: vertical; min-height: 64px; }
  .pf-textarea--json {
    font-family: var(--shelly-font-mono, monospace);
    font-size: 0.78rem;
    line-height: 1.6;
    background: #fafaf8;
    color: #2d2d2d;
  }
  .pf-field__hint {
    font-size: 0.72rem;
    color: #aaa;
    font-style: italic;
  }

  /* ── Featured image plan ─────────────────────────────────────────────── */
  .pf-image-plan-surface {
    padding: 1rem;
    background: var(--shelly-color-surface, #f5f5f5);
    border-radius: 6px;
    border: 1px solid var(--shelly-color-border, #e0e0e0);
  }
  .pf-image-plan-dl {
    display: flex;
    flex-direction: column;
    gap: 0.4rem;
    margin: 0;
  }
  .pf-image-plan-dl__row {
    display: grid;
    grid-template-columns: 8rem 1fr;
    gap: 0.5rem;
    align-items: baseline;
  }
  .pf-image-plan-dl__row--full {
    grid-template-columns: 1fr;
    margin-top: 0.5rem;
  }
  .pf-image-plan-dl__row dt {
    font-size: 0.72rem;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.03em;
    color: #aaa;
    text-transform: capitalize;
  }
  .pf-image-plan-dl__row dd {
    margin: 0;
    font-size: 0.875rem;
    color: var(--shelly-color-text, #2d2d2d);
  }
  .pf-image-plan-json {
    margin: 0;
    font-family: var(--shelly-font-mono, monospace);
    font-size: 0.75rem;
    line-height: 1.6;
    white-space: pre-wrap;
    word-break: break-word;
    color: #555;
    background: #f0f0ed;
    padding: 0.75rem;
    border-radius: 4px;
    max-height: 300px;
    overflow-y: auto;
  }

  /* ── Body block preview ─────────────────────────────────────────────── */
  .pf-body-preview {
    padding: 1rem;
    background: var(--shelly-color-surface, #f5f5f5);
    border-radius: 6px;
    max-height: 520px;
    overflow-y: auto;
    border: 1px solid var(--shelly-color-border, #e0e0e0);
  }
  .pf-body-preview__empty {
    margin: 0;
    font-size: 0.85rem;
    color: #aaa;
    font-style: italic;
  }
  .pf-body-preview__blocks { display: flex; flex-direction: column; gap: 1rem; }

  .pf-body-block {
    padding: 0.75rem 0.9rem;
    background: #fff;
    border-radius: 5px;
    border: 1px solid #e8e8e8;
    display: flex;
    flex-direction: column;
    gap: 0.4rem;
  }
  .pf-body-block__header {
    display: flex;
    align-items: center;
    gap: 0.5rem;
  }
  .pf-body-block__index {
    font-size: 0.68rem;
    font-weight: 700;
    text-transform: uppercase;
    color: #bbb;
    letter-spacing: 0.04em;
  }
  .pf-body-block__type {
    font-size: 0.7rem;
    font-weight: 600;
    padding: 0.1rem 0.4rem;
    border-radius: 3px;
    background: #e3f2fd;
    color: #1565c0;
    font-family: var(--shelly-font-mono, monospace);
  }
  .pf-body-block__heading {
    margin: 0;
    font-size: 0.95rem;
    font-weight: 700;
    color: var(--shelly-color-primary, #1a1a2e);
  }
  .pf-body-block__paragraphs { display: flex; flex-direction: column; gap: 0.4rem; }
  .pf-body-block__para {
    margin: 0;
    font-size: 0.85rem;
    line-height: 1.6;
    color: var(--shelly-color-text, #2d2d2d);
  }
  .pf-body-block__bullets {
    margin: 0;
    padding-left: 1.25rem;
    display: flex;
    flex-direction: column;
    gap: 0.2rem;
  }
  .pf-body-block__bullets li { font-size: 0.82rem; color: #444; }

  /* ── JSON editor zone ────────────────────────────────────────────────── */
  .pf-json-editor-zone {
    border: 1px dashed #c8c8c8;
    border-radius: 6px;
    padding: 1rem;
    background: #fafaf8;
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
  }
  .pf-json-editor-zone__header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
    flex-wrap: wrap;
  }
  .pf-json-editor-zone__title {
    margin: 0;
    font-size: 0.78rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    color: #888;
    display: flex;
    align-items: center;
    gap: 0.4rem;
  }
  .pf-json-editor-zone__badge {
    display: inline-block;
    font-size: 0.65rem;
    font-weight: 600;
    padding: 0.1rem 0.4rem;
    border-radius: 3px;
    background: #fff3e0;
    color: #e65100;
    text-transform: uppercase;
    letter-spacing: 0.03em;
  }
  .pf-json-editor-zone__warning {
    margin: 0;
    font-size: 0.78rem;
    color: #c62828;
    background: #fce4ec;
    border-radius: 4px;
    padding: 0.5rem 0.75rem;
    line-height: 1.5;
  }

  /* ── Actions ─────────────────────────────────────────────────────────── */
  .pf-actions-row {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    flex-wrap: wrap;
  }
  .pf-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    padding: 0.55rem 1.1rem;
    border: none;
    border-radius: 5px;
    font-size: 0.875rem;
    font-weight: 600;
    cursor: pointer;
    text-decoration: none;
    transition: background 0.15s, opacity 0.15s;
  }
  .pf-btn:disabled { opacity: 0.55; cursor: not-allowed; }
  .pf-btn--primary {
    background: var(--shelly-color-primary, #1a1a2e);
    color: #fff;
  }
  .pf-btn--primary:not(:disabled):hover { opacity: 0.85; }
  .pf-btn--ghost {
    background: transparent;
    color: var(--shelly-color-accent, #0066cc);
    border: 1px solid var(--shelly-color-accent, #0066cc);
    font-size: 0.78rem;
    padding: 0.35rem 0.75rem;
  }
  .pf-btn--ghost:not(:disabled):hover { background: rgba(0,102,204,0.05); }

  /* ── Feedback ────────────────────────────────────────────────────────── */
  .pf-feedback {
    padding: 0.65rem 0.9rem;
    border-radius: 5px;
    font-size: 0.875rem;
    font-weight: 500;
  }
  .pf-feedback--success { background: #e8f5e9; color: #2e7d32; }
  .pf-feedback--error   { background: #fce4ec; color: #c62828; }

  /* ── Next steps hints ────────────────────────────────────────────────── */
  .pf-next-steps {
    padding: 0.75rem 1rem;
    border-radius: 5px;
    background: var(--shelly-color-surface, #f5f5f5);
    border: 1px solid var(--shelly-color-border, #e0e0e0);
  }
  .pf-next-steps__label {
    margin: 0 0 0.4rem;
    font-size: 0.72rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    color: #aaa;
  }
  .pf-next-steps__list {
    margin: 0;
    padding-left: 1.2rem;
    display: flex;
    flex-direction: column;
    gap: 0.2rem;
  }
  .pf-next-steps__list li { font-size: 0.8rem; color: #888; }
`
