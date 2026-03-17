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

import { useMemo, useState, useTransition } from 'react'
import { BlockRenderer } from '@shelly/rendering'
import type { DraftReviewData } from '@/lib/admin/draft-review'
import { saveProofreadEdits } from '@/app/admin/actions/save-proofread'
import type { SaveProofreadResult } from '@/app/admin/actions/save-proofread'
import { adaptBodyStructuredToRenderableBlocks } from '@/lib/admin/body-structured-rendering-adapter'
import { PageActionBar, PageActionLink } from '@/app/admin/_components/PageActionBar'

// ─── Readable draft surface ──────────────────────────────────────────────────

function ReadableDraftSurface({
  title,
  excerpt,
  bodyStructured,
}: {
  title: string
  excerpt: string
  bodyStructured: unknown
}) {
  // Adapt stored body_structured into canonical blocks consumed by shared rendering.
  const blocks = adaptBodyStructuredToRenderableBlocks(bodyStructured)

  if (blocks.length === 0) {
    return (
      <p className="pf-body-preview__empty">
        Draft body could not be adapted for rendering. Use the JSON editor below.
      </p>
    )
  }

  return (
    <article className="shelly-article shelly-article--standard pf-readable-draft" aria-label="Rendered draft preview">
      <header className="shelly-article__header">
        <h1 className="shelly-article__title">{title}</h1>
        {excerpt.trim() && (
          <p className="shelly-article__excerpt">{excerpt}</p>
        )}
      </header>
      <div className="shelly-article__body pf-readable-draft__body">
        {/* Invoke shared renderer block components instead of app-local block inspector cards. */}
        {blocks.map((block) => (
          <BlockRenderer key={block.id} block={block} />
        ))}
      </div>
    </article>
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

interface DraftSnapshot {
  title: string
  slug: string
  excerpt: string
  seoTitle: string
  seoDescription: string
  seoKeywordsRaw: string
  versionNotes: string
}

function createDraftSnapshot(data: DraftReviewData): DraftSnapshot {
  return {
    title: data.title,
    slug: data.slug,
    excerpt: data.excerpt ?? '',
    seoTitle: data.seoTitle ?? '',
    seoDescription: data.seoDescription ?? '',
    seoKeywordsRaw: data.seoKeywords?.join(', ') ?? '',
    versionNotes: data.versionNotes ?? '',
  }
}

// ─── Main component ───────────────────────────────────────────────────────────

export function DraftReviewForm({ data }: DraftReviewFormProps) {
  const initialSnapshot = createDraftSnapshot(data)

  // ── Field state ────────────────────────────────────────────────────────────
  const [title, setTitle] = useState(initialSnapshot.title)
  const [slug, setSlug] = useState(initialSnapshot.slug)
  const [excerpt, setExcerpt] = useState(initialSnapshot.excerpt)
  const [seoTitle, setSeoTitle] = useState(initialSnapshot.seoTitle)
  const [seoDescription, setSeoDescription] = useState(initialSnapshot.seoDescription)
  const [seoKeywordsRaw, setSeoKeywordsRaw] = useState(initialSnapshot.seoKeywordsRaw)
  const [versionNotes, setVersionNotes] = useState(initialSnapshot.versionNotes)

  // body_structured JSON editor — starts empty (blank = no patch on save)
  const [bodyJson, setBodyJson] = useState('')
  const [showJsonEditor, setShowJsonEditor] = useState(false)

  // ── Action state ───────────────────────────────────────────────────────────
  const [isPending, startTransition] = useTransition()
  const [saveResult, setSaveResult] = useState<SaveProofreadResult | null>(null)
  const [savedSnapshot, setSavedSnapshot] = useState<DraftSnapshot>(initialSnapshot)

  const isDirty = useMemo(() => {
    const fieldsChanged = (
      title !== savedSnapshot.title
      || slug !== savedSnapshot.slug
      || excerpt !== savedSnapshot.excerpt
      || seoTitle !== savedSnapshot.seoTitle
      || seoDescription !== savedSnapshot.seoDescription
      || seoKeywordsRaw !== savedSnapshot.seoKeywordsRaw
      || versionNotes !== savedSnapshot.versionNotes
    )
    const hasBodyPatch = showJsonEditor && bodyJson.trim().length > 0
    return fieldsChanged || hasBodyPatch
  }, [
    title,
    slug,
    excerpt,
    seoTitle,
    seoDescription,
    seoKeywordsRaw,
    versionNotes,
    showJsonEditor,
    bodyJson,
    savedSnapshot,
  ])

  const saveStateLabel = isPending
    ? 'Saving changes...'
    : saveResult?.ok
      ? (isDirty ? 'Saved, with new unsaved edits' : 'Saved')
      : (isDirty ? 'Unsaved changes' : 'No unsaved changes')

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
        setSavedSnapshot({
          title,
          slug,
          excerpt,
          seoTitle,
          seoDescription,
          seoKeywordsRaw,
          versionNotes,
        })
      }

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

      {/* ══ § A: READABLE DRAFT REVIEW ══════════════════════════════════════ */}
      <section className="pf-section">
        <h2 className="pf-section__heading">§ A — Readable Draft Review</h2>
        <p className="pf-section__desc">
          Primary editorial review surface rendered from stored <code>body_structured</code>.
        </p>

        <div className="pf-body-preview">
          <ReadableDraftSurface
            title={title}
            excerpt={excerpt}
            bodyStructured={data.bodyStructured}
          />
        </div>
      </section>

      {/* ══ § B: ARTICLE METADATA ═══════════════════════════════════════════ */}
      <section className="pf-section">
        <h2 className="pf-section__heading">§ B — Article Metadata</h2>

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

      {/* ══ § C: SEO ════════════════════════════════════════════════════════ */}
      <section className="pf-section">
        <h2 className="pf-section__heading">§ C — SEO</h2>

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

      {/* ══ § D: FEATURED IMAGE PLAN ════════════════════════════════════════
          Read-only in Phase 6. Editing the image plan will be added in Phase 7+
          when the image workflow is formalised. */}
      <section className="pf-section">
        <h2 className="pf-section__heading">§ D — Featured Image Plan</h2>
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

      {/* ══ § F: ADVANCED FALLBACK CONTROLS ═════════════════════════════════ */}
      <section className="pf-section">
        <h2 className="pf-section__heading">§ F — Advanced Fallback Controls</h2>
        <p className="pf-section__desc">Only needed when the rendered draft cannot be corrected via normal editorial fields.</p>

        <details className="pf-advanced-disclosure">
          <summary className="pf-advanced-disclosure__toggle">Open JSON fallback editor (internal/debug)</summary>
          <div className="pf-json-editor-zone">
            <div className="pf-json-editor-zone__header">
              <h3 className="pf-json-editor-zone__title">
                Internal: Direct JSON edit
                <span className="pf-json-editor-zone__badge">fallback</span>
              </h3>
              {!showJsonEditor ? (
                <button
                  type="button"
                  className="pf-btn pf-btn--ghost"
                  onClick={loadCurrentBodyIntoEditor}
                  disabled={isPending}
                >
                  Load current JSON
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
                  Editing this field will overwrite <code>body_structured</code> on save. Leave blank to keep the current body unchanged.
                </p>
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
                        try { JSON.parse(bodyJson); return 'Valid JSON - will be saved.' }
                        catch { return 'Invalid JSON - fix before saving.' }
                      })()
                    : 'Blank - body_structured will not be modified on save.'}
                </span>
              </>
            )}
          </div>
        </details>
      </section>

      <section className="pf-section pf-section--actions">
        {saveResult && (
          <div
            id="drf-save-status"
            className={`pf-feedback pf-feedback--${saveResult.ok ? 'success' : 'error'}`}
            role="status"
            aria-live="polite"
          >
            {saveResult.ok ? 'Changes saved successfully.' : `Save failed: ${saveResult.error}`}
          </div>
        )}

        <PageActionBar
          className="pf-sticky-actions"
          primary={(
            <button
              type="submit"
              className="pf-btn pf-btn--primary"
              disabled={isPending}
            >
              {isPending ? 'Saving...' : 'Save editorial changes'}
            </button>
          )}
          secondary={[
            <PageActionLink
              key="layout-assets"
              href={`/admin/article-versions/${data.versionId}/layout-assets`}
              label="Layout & Assets"
              tone="secondary"
            />,
            <PageActionLink
              key="back-to-request"
              href={`/admin/content-requests/${data.contentRequestId}`}
              label="Back to request"
              tone="ghost"
            />,
          ]}
          hint={(
            <span className={`pf-save-indicator pf-save-indicator--${isPending ? 'saving' : isDirty ? 'dirty' : 'clean'}`}>
              {saveStateLabel}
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
  /* ── Form layout ─────────────────────────────────────────────────────── */
  .pf-form {
    display: flex;
    flex-direction: column;
    gap: 0;
    padding-bottom: 6.5rem;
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
  .pf-readable-draft__body {
    border-top: 1px solid #ededed;
    padding-top: 1rem;
  }

  .pf-advanced-disclosure {
    border: 1px dashed #d3d7de;
    border-radius: 8px;
    background: #f9fafb;
  }
  .pf-advanced-disclosure__toggle {
    display: block;
    padding: 0.6rem 0.85rem;
    font-size: 0.8rem;
    font-weight: 600;
    color: #46536a;
    list-style: none;
    cursor: pointer;
    user-select: none;
  }
  .pf-advanced-disclosure__toggle::-webkit-details-marker { display: none; }
  .pf-advanced-disclosure__toggle::before { content: '+ '; }
  .pf-advanced-disclosure[open] .pf-advanced-disclosure__toggle::before { content: '- '; }

  /* ── JSON editor zone ────────────────────────────────────────────────── */
  .pf-json-editor-zone {
    border-top: 1px solid #dde2ea;
    border-radius: 0 0 8px 8px;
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
    color: #7b3f15;
    background: #fff4ea;
    border-radius: 4px;
    padding: 0.5rem 0.75rem;
    line-height: 1.5;
  }

  /* ── Actions ─────────────────────────────────────────────────────────── */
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

  .pf-sticky-actions {
    position: sticky;
    bottom: 0.75rem;
    z-index: 10;
    background: rgba(255, 255, 255, 0.96);
    backdrop-filter: blur(2px);
    border: 1px solid var(--shelly-color-border, #e0e0e0);
    border-radius: 10px;
    padding: 0.9rem;
    margin-top: 0;
  }

  .pf-save-indicator {
    display: inline-flex;
    align-items: center;
    font-style: normal;
    font-weight: 600;
    font-size: 0.78rem;
  }
  .pf-save-indicator--saving { color: #1e5b98; }
  .pf-save-indicator--dirty { color: #8d5a0a; }
  .pf-save-indicator--clean { color: #2e7d32; }

  @media (max-width: 760px) {
    .pf-form { padding-bottom: 8rem; }
    .pf-sticky-actions {
      left: 0;
      right: 0;
      bottom: 0;
      border-radius: 8px;
    }
  }
`
