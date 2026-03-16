'use client'

/**
 * app/admin/content-requests/[id]/proofread/ProofreadForm.tsx
 *
 * Phase 6 — Proofreading editor: client-side form.
 *
 * This is a 'use client' component that manages local form state for all
 * editable fields of an article_versions row. It calls the
 * `saveProofreadEdits` server action via `useTransition` on submit.
 *
 * SECTION STRUCTURE:
 *   § A  Readable Draft Review        — full rendered article body (primary)
 *   § B  Article Metadata             — title, slug, excerpt
 *   § C  SEO                          — seo_title, seo_description, seo_keywords
 *   § D  Structured Body JSON Controls — secondary internal fallback editor
 *   § E  Editorial Notes              — version_notes
 *   § F  Save / Status                — save button, feedback, next-step hints
 *
 * BODY_STRUCTURED APPROACH:
 *   The editor now reads a full draft article rendered via shared block
 *   components from @shelly/rendering. The JSON editor remains available as a
 *   secondary internal fallback for emergency patching only.
 *
 * EXTENSION POINTS:
 *   - § E: attach an "Request Approval" button here once the approval action
 *     (`requestApproval`) is wired in app/admin/actions/request-approval.ts.
 *   - § D: replace the JSON textarea with a proper block editor component when
 *     that editor is built (Phase 7+). Keep the preview panel as context.
 *   - The preview link placeholder in § F will use the shared rendering package
 *     (`packages/rendering`) to generate a preview URL. Do not duplicate
 *     rendering logic here.
 */

import { useState, useTransition } from 'react'
import { BlockRenderer } from '@shelly/rendering'
import type { ProofreadVersionData } from '@/lib/admin/version-proofread'
import { saveProofreadEdits } from '@/app/admin/actions/save-proofread'
import type { SaveProofreadResult } from '@/app/admin/actions/save-proofread'
import { adaptBodyStructuredToRenderableBlocks } from '@/lib/admin/body-structured-rendering-adapter'

// ─── Sub-component: readable draft surface ───────────────────────────────────

function ReadableDraftSurface({
  title,
  excerpt,
  bodyStructured,
  lastSavedLabel,
}: {
  title: string
  excerpt: string
  bodyStructured: unknown
  lastSavedLabel: string
}) {
  // Adapt stored body_structured into canonical shared renderer blocks.
  const blocks = adaptBodyStructuredToRenderableBlocks(bodyStructured)

  if (blocks.length === 0) {
    return (
      <p className="pf-body-preview__empty">
        Draft body could not be adapted for rendering. Use the JSON editor below.
      </p>
    )
  }

  const typeCounts = blocks.reduce<Record<string, number>>((acc, block) => {
    acc[block.type] = (acc[block.type] ?? 0) + 1
    return acc
  }, {})

  return (
    <>
      <article className="shelly-article shelly-article--standard pf-readable-draft" aria-label="Rendered draft preview">
        <header className="shelly-article__header">
          <p className="pf-readable-draft__saved" aria-live="polite">
            Last saved: {lastSavedLabel}
          </p>
          <h1 className="shelly-article__title">{title}</h1>
          {excerpt.trim() && (
            <p className="shelly-article__excerpt">{excerpt}</p>
          )}
        </header>

        <div className="shelly-article__body pf-readable-draft__body">
          {/* Shared rendering invocation: block components come from @shelly/rendering. */}
          {blocks.map((block) => (
            <BlockRenderer key={block.id} block={block} />
          ))}
        </div>
      </article>

      <details className="pf-body-debug">
        <summary className="pf-body-debug__summary">Debug: block inventory</summary>
        <div className="pf-body-debug__content">
          <p className="pf-body-debug__line">
            Rendered blocks: <strong>{blocks.length}</strong>
          </p>
          <p className="pf-body-debug__line">
            {Object.entries(typeCounts)
              .map(([type, count]) => `${type}: ${count}`)
              .join(' · ')}
          </p>
        </div>
      </details>
    </>
  )
}

// ─── Props ────────────────────────────────────────────────────────────────────

interface ProofreadFormProps {
  data: ProofreadVersionData
}

function formatSavedAtLabel(iso: string | null): string {
  if (!iso) return 'unknown'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return 'unknown'

  return date.toLocaleString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

// ─── Main component ───────────────────────────────────────────────────────────

export function ProofreadForm({ data }: ProofreadFormProps) {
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

  // body_structured JSON editor starts empty (leave-blank = no patch)
  const [bodyJson, setBodyJson] = useState('')
  const [showJsonEditor, setShowJsonEditor] = useState(false)

  // ── Action state ───────────────────────────────────────────────────────────
  const [isPending, startTransition] = useTransition()
  const [saveResult, setSaveResult] = useState<SaveProofreadResult | null>(null)
  const [lastSavedAtIso, setLastSavedAtIso] = useState<string | null>(
    data.updatedAt ?? data.createdAt,
  )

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
      if (result.ok) {
        // Save succeeded server-side, so we reflect recency immediately in the UI.
        setLastSavedAtIso(new Date().toISOString())
      }

      // On success: pre-fill the JSON editor with the saved body so subsequent
      // edits are based on the last saved state.
      if (result.ok && showJsonEditor && bodyJson.trim()) {
        // Leave as-is — editor retains what they typed.
      }
    })
  }

  // ── Populate JSON editor from live data ────────────────────────────────────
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

      {/*
       * Readable draft is intentionally first so editors review the full
       * article flow before changing metadata and SEO fields.
       */}
      <section className="pf-section pf-section--primary">
        <h2 className="pf-section__heading">§ A — Readable Draft Review</h2>
        <p className="pf-section__desc">
          Primary editorial surface rendered from stored <code>body_structured</code>.
        </p>

        <div className="pf-body-preview">
          <ReadableDraftSurface
            title={title}
            excerpt={excerpt}
            bodyStructured={data.bodyStructured}
            lastSavedLabel={formatSavedAtLabel(lastSavedAtIso)}
          />
        </div>
      </section>

      {/* ══ § B: ARTICLE METADATA ═══════════════════════════════════════════ */}
      <section className="pf-section pf-section--secondary">
        <h2 className="pf-section__heading">§ B — Article Metadata</h2>

        <div className="pf-field">
          <label className="pf-label" htmlFor="pf-title">Headline / Title</label>
          <input
            id="pf-title"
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
          <label className="pf-label" htmlFor="pf-slug">Slug</label>
          <input
            id="pf-slug"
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
          <label className="pf-label" htmlFor="pf-excerpt">Excerpt / Dek</label>
          <textarea
            id="pf-excerpt"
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

      {/* ══ § C: SEO ════════════════════════════════════════════════════════ */}
      <section className="pf-section pf-section--secondary">
        <h2 className="pf-section__heading">§ C — SEO</h2>

        <div className="pf-field">
          <label className="pf-label" htmlFor="pf-seo-title">SEO Title</label>
          <input
            id="pf-seo-title"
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
          <label className="pf-label" htmlFor="pf-seo-desc">SEO Description</label>
          <textarea
            id="pf-seo-desc"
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
          <label className="pf-label" htmlFor="pf-keywords">SEO Keywords</label>
          <input
            id="pf-keywords"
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

      {/* ══ § D: STRUCTURED BODY JSON CONTROLS ══════════════════════════════ */}
      <section className="pf-section pf-section--secondary">
        <h2 className="pf-section__heading">§ D — Structured Body JSON Controls</h2>
        <p className="pf-section__desc">
          Keep this for internal patching only. The rendered draft above is the
          primary review surface.
        </p>

        {/* ── JSON editor (isolated — temporary internal fallback) ─────────── */}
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
                Leave it blank to keep the current body unchanged.
                Ensure valid JSON before saving — an invalid value will be rejected.
              </p>
              {/*
               * PHASE 7 EXTENSION: Replace this textarea with a proper block editor
               * component when the rich editing surface is built. Keep this fallback
               * path as a development/ops escape hatch even then.
               */}
              <textarea
                className="pf-textarea pf-textarea--json"
                value={bodyJson}
                onChange={(e) => setBodyJson(e.target.value)}
                rows={24}
                disabled={isPending}
                spellCheck={false}
                aria-label="body_structured JSON editor"
                placeholder="Paste or edit valid JSON here. Leave blank to keep the current body."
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
          <label className="pf-label" htmlFor="pf-notes">Version Notes</label>
          <textarea
            id="pf-notes"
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
           * `requestApproval({ versionId })` server action. It should set
           * version_status = 'pending_approval' and log to approval_logs.
           * Gate it: only show when version_status === 'draft' and save has been
           * confirmed ok (saveResult?.ok === true or initial load was clean).
           *
           * Example:
           *   <button type="button" className="pf-btn pf-btn--approve"
           *     onClick={handleRequestApproval}>
           *     Request Approval
           *   </button>
           */}
        </div>

        <div className="pf-next-steps">
          <p className="pf-next-steps__label">Coming next in Phase 6:</p>
          <ul className="pf-next-steps__list">
            <li>Approval action — set version to <code>pending_approval</code> and log it</li>
            <li>Layout assignment — assign a rendering layout template to this version</li>
            {/*
             * PREVIEW ATTACHMENT POINT (Phase 6 / Phase 7):
             * Preview will use `packages/rendering` to assemble a render payload
             * from this version's body_structured + layout slot assignments.
             * Add a "Preview" link/button here that opens the preview route.
             * Do NOT duplicate rendering logic — import from packages/rendering only.
             */}
            <li>Preview — render using the shared <code>packages/rendering</code> layer</li>
          </ul>
        </div>
      </section>

      {/* ══ Scoped styles ═════════════════════════════════════════════════════ */}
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
  .pf-section--primary {
    padding-top: 0;
  }
  .pf-section--secondary {
    background: #fcfcfc;
    padding-left: 0.9rem;
    padding-right: 0.9rem;
    border-radius: 6px;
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

  /* ── Body block preview ─────────────────────────────────────────────── */
  .pf-body-preview {
    padding: 1.2rem;
    background: #fff;
    border-radius: 6px;
    max-height: 68vh;
    overflow-y: auto;
    border: 1px solid var(--shelly-color-border, #e0e0e0);
  }
  .pf-body-preview__empty {
    margin: 0;
    font-size: 0.85rem;
    color: #aaa;
    font-style: italic;
  }
  .pf-readable-draft {
    margin: 0;
    max-width: 760px;
  }
  .pf-readable-draft__saved {
    margin: 0 0 0.4rem;
    font-size: 0.72rem;
    color: #7a7a7a;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    font-weight: 700;
  }
  .pf-readable-draft__body {
    border-top: 1px solid #ededed;
    padding-top: 1rem;
  }
  .pf-body-debug {
    margin-top: 1rem;
    border-top: 1px dashed #ddd;
    padding-top: 0.8rem;
  }
  .pf-body-debug__summary {
    cursor: pointer;
    font-size: 0.72rem;
    color: #777;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    font-weight: 700;
  }
  .pf-body-debug__content {
    margin-top: 0.5rem;
    font-size: 0.78rem;
    color: #777;
  }
  .pf-body-debug__line { margin: 0 0 0.3rem; }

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
