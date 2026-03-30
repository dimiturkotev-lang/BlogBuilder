'use client'

/**
 * app/admin/article-versions/[versionId]/translate/TranslationForm.tsx
 *
 * Phase 10 — Translation editor: client-side form.
 *
 * Plain-text fields for manual translation. Source values are shown read-only
 * alongside each editable field for reference. Calls saveTranslation server
 * action via useTransition on submit.
 */

import { useMemo, useState, useTransition } from 'react'
import type { TranslationPageData } from '@/lib/admin/translation'
import { saveTranslation } from '@/app/admin/actions/save-translation'
import type { SaveTranslationResult } from '@/app/admin/actions/save-translation'
import { translateWithAi } from '@/app/admin/actions/translate-with-ai'
import type { TranslateWithAiResult } from '@/app/admin/actions/translate-with-ai'
import { approveTranslation } from '@/app/admin/actions/approve-translation'
import type { ApproveTranslationResult } from '@/app/admin/actions/approve-translation'
import { PageActionBar, PageActionLink } from '@/app/admin/_components/PageActionBar'

// ─── Props ────────────────────────────────────────────────────────────────────

interface TranslationFormProps {
  data: TranslationPageData
}

interface FieldSnapshot {
  title: string
  slug: string
  excerpt: string
  bodyText: string
  seoTitle: string
  seoDescription: string
  seoKeywordsRaw: string
}

function createSnapshot(data: TranslationPageData): FieldSnapshot {
  const t = data.translation
  return {
    title: t?.title ?? '',
    slug: t?.slug ?? '',
    excerpt: t?.excerpt ?? '',
    bodyText: t?.bodyText ?? '',
    seoTitle: t?.seoTitle ?? '',
    seoDescription: t?.seoDescription ?? '',
    seoKeywordsRaw: t?.seoKeywords?.join(', ') ?? '',
  }
}

// ─── Source reference panel ──────────────────────────────────────────────────

function SourceReference({ label, value }: { label: string; value: string }) {
  if (!value) return null
  return (
    <div className="tf-source-ref">
      <span className="tf-source-ref__label">Source ({label}):</span>
      <span className="tf-source-ref__value">{value}</span>
    </div>
  )
}

function SourceReferenceBlock({ label, value }: { label: string; value: string }) {
  if (!value) return null
  return (
    <div className="tf-source-ref tf-source-ref--block">
      <span className="tf-source-ref__label">Source ({label}):</span>
      <pre className="tf-source-ref__pre">{value}</pre>
    </div>
  )
}

// ─── Main component ───────────────────────────────────────────────────────────

export function TranslationForm({ data }: TranslationFormProps) {
  const initialSnapshot = createSnapshot(data)

  // ── Field state ────────────────────────────────────────────────────────────
  const [title, setTitle] = useState(initialSnapshot.title)
  const [slug, setSlug] = useState(initialSnapshot.slug)
  const [excerpt, setExcerpt] = useState(initialSnapshot.excerpt)
  const [bodyText, setBodyText] = useState(initialSnapshot.bodyText)
  const [seoTitle, setSeoTitle] = useState(initialSnapshot.seoTitle)
  const [seoDescription, setSeoDescription] = useState(initialSnapshot.seoDescription)
  const [seoKeywordsRaw, setSeoKeywordsRaw] = useState(initialSnapshot.seoKeywordsRaw)

  // ── Action state ───────────────────────────────────────────────────────────
  const [isPending, startTransition] = useTransition()
  const [saveResult, setSaveResult] = useState<SaveTranslationResult | null>(null)
  const [savedSnapshot, setSavedSnapshot] = useState<FieldSnapshot>(initialSnapshot)

  // ── AI translation state ──────────────────────────────────────────────────
  const [isTranslating, startTranslateTransition] = useTransition()
  const [aiResult, setAiResult] = useState<TranslateWithAiResult | null>(null)

  // ── Approval state ────────────────────────────────────────────────────────
  const [isApproving, startApproveTransition] = useTransition()
  const [approvalResult, setApprovalResult] = useState<ApproveTranslationResult | null>(null)
  const [translationId, setTranslationId] = useState<string | null>(
    data.translation?.id ?? null,
  )
  const [translationStatus, setTranslationStatus] = useState<string>(
    data.translation?.translationStatus ?? 'not started',
  )

  const isDirty = useMemo(() => (
    title !== savedSnapshot.title
    || slug !== savedSnapshot.slug
    || excerpt !== savedSnapshot.excerpt
    || bodyText !== savedSnapshot.bodyText
    || seoTitle !== savedSnapshot.seoTitle
    || seoDescription !== savedSnapshot.seoDescription
    || seoKeywordsRaw !== savedSnapshot.seoKeywordsRaw
  ), [title, slug, excerpt, bodyText, seoTitle, seoDescription, seoKeywordsRaw, savedSnapshot])

  const saveStateLabel = isPending
    ? 'Saving...'
    : saveResult?.ok
      ? (isDirty ? 'Saved, with new unsaved edits' : 'Saved')
      : (isDirty ? 'Unsaved changes' : 'No unsaved changes')

  // ── AI Translate ───────────────────────────────────────────────────────────
  function handleTranslate() {
    setAiResult(null)
    startTranslateTransition(async () => {
      const result = await translateWithAi({
        versionId: data.versionId,
        locale: data.targetLocale,
      })
      setAiResult(result)
      if (result.ok) {
        setTitle(result.fields.title)
        setSlug(result.fields.slug)
        setExcerpt(result.fields.excerpt)
        setBodyText(result.fields.bodyText)
        setSeoTitle(result.fields.seoTitle)
        setSeoDescription(result.fields.seoDescription)
        setSeoKeywordsRaw(result.fields.seoKeywordsRaw)
      }
    })
  }

  // ── Approve ────────────────────────────────────────────────────────────────
  function handleApprove() {
    if (!translationId) return
    setApprovalResult(null)
    startApproveTransition(async () => {
      const result = await approveTranslation({ translationId })
      setApprovalResult(result)
      if (result.ok) {
        setTranslationStatus('approved')
      }
    })
  }

  // ── Submit ─────────────────────────────────────────────────────────────────
  function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setSaveResult(null)

    startTransition(async () => {
      const result = await saveTranslation({
        versionId: data.versionId,
        locale: data.targetLocale,
        title,
        slug,
        excerpt,
        bodyText,
        seoTitle,
        seoDescription,
        seoKeywordsRaw,
      })
      setSaveResult(result)
      if (result.ok) {
        setSavedSnapshot({ title, slug, excerpt, bodyText, seoTitle, seoDescription, seoKeywordsRaw })
        setTranslationId(result.translationId)
        setTranslationStatus('draft')
        setApprovalResult(null)
      }

      if (typeof window !== 'undefined') {
        setTimeout(() => {
          document.getElementById('tf-save-status')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
        }, 50)
      }
    })
  }

  // ── Render ─────────────────────────────────────────────────────────────────
  return (
    <form onSubmit={handleSubmit} className="tf-form" noValidate>

      {/* ══ ARTICLE METADATA ═══════════════════════════════════════════════ */}
      <section className="tf-section">
        <h2 className="tf-section__heading">Article Metadata</h2>

        <div className="tf-field">
          <label className="tf-label" htmlFor="tf-title">Title</label>
          <SourceReference label="title" value={data.source.title} />
          <input
            id="tf-title"
            className="tf-input"
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            required
            maxLength={300}
            disabled={isPending}
            placeholder="Translated title"
          />
        </div>

        <div className="tf-field">
          <label className="tf-label" htmlFor="tf-slug">Slug</label>
          <SourceReference label="slug" value={data.source.slug} />
          <input
            id="tf-slug"
            className="tf-input tf-input--mono"
            type="text"
            value={slug}
            onChange={(e) => setSlug(e.target.value.toLowerCase().replace(/\s+/g, '-'))}
            required
            maxLength={200}
            disabled={isPending}
            placeholder="translated-slug"
          />
          <span className="tf-field__hint">Lowercase, hyphens only. Used in the locale route.</span>
        </div>

        <div className="tf-field">
          <label className="tf-label" htmlFor="tf-excerpt">Excerpt</label>
          <SourceReference label="excerpt" value={data.source.excerpt ?? ''} />
          <textarea
            id="tf-excerpt"
            className="tf-textarea"
            value={excerpt}
            onChange={(e) => setExcerpt(e.target.value)}
            rows={3}
            maxLength={500}
            disabled={isPending}
            placeholder="Translated excerpt"
          />
        </div>
      </section>

      {/* ══ BODY TEXT ══════════════════════════════════════════════════════ */}
      <section className="tf-section">
        <h2 className="tf-section__heading">Body Text</h2>

        <SourceReferenceBlock label="body" value={data.source.bodyText} />

        <div className="tf-field">
          <label className="tf-label" htmlFor="tf-body">Translated Body</label>
          <textarea
            id="tf-body"
            className="tf-textarea tf-textarea--body"
            value={bodyText}
            onChange={(e) => setBodyText(e.target.value)}
            rows={16}
            required
            disabled={isPending}
            placeholder="Enter translated body text here."
          />
        </div>
      </section>

      {/* ══ SEO ════════════════════════════════════════════════════════════ */}
      <section className="tf-section">
        <h2 className="tf-section__heading">SEO</h2>

        <div className="tf-field">
          <label className="tf-label" htmlFor="tf-seo-title">SEO Title</label>
          <SourceReference label="seo_title" value={data.source.seoTitle ?? ''} />
          <input
            id="tf-seo-title"
            className="tf-input"
            type="text"
            value={seoTitle}
            onChange={(e) => setSeoTitle(e.target.value)}
            maxLength={160}
            disabled={isPending}
            placeholder="Translated SEO title"
          />
        </div>

        <div className="tf-field">
          <label className="tf-label" htmlFor="tf-seo-desc">SEO Description</label>
          <SourceReference label="seo_description" value={data.source.seoDescription ?? ''} />
          <textarea
            id="tf-seo-desc"
            className="tf-textarea"
            value={seoDescription}
            onChange={(e) => setSeoDescription(e.target.value)}
            rows={2}
            maxLength={320}
            disabled={isPending}
            placeholder="Translated meta description"
          />
        </div>

        <div className="tf-field">
          <label className="tf-label" htmlFor="tf-keywords">SEO Keywords</label>
          <SourceReference label="keywords" value={data.source.seoKeywords.join(', ')} />
          <input
            id="tf-keywords"
            className="tf-input"
            type="text"
            value={seoKeywordsRaw}
            onChange={(e) => setSeoKeywordsRaw(e.target.value)}
            maxLength={500}
            disabled={isPending}
            placeholder="keyword one, keyword two"
          />
          <span className="tf-field__hint">
            Comma-separated.
            {seoKeywordsRaw.trim()
              ? ` ${seoKeywordsRaw.split(',').filter((k) => k.trim()).length} keyword(s).`
              : ' Leave blank for none.'}
          </span>
        </div>
      </section>

      {/* ══ AI TRANSLATE ═════════════════════════════════════════════════ */}
      <section className="tf-section">
        <h2 className="tf-section__heading">AI Translation</h2>

        {aiResult && !aiResult.ok && (
          <div
            className="tf-feedback tf-feedback--error"
            role="status"
            aria-live="polite"
          >
            Translation failed: {aiResult.error}
          </div>
        )}

        {aiResult?.ok && (
          <div
            className="tf-feedback tf-feedback--success"
            role="status"
            aria-live="polite"
          >
            Fields populated by AI. Review and edit before saving.
          </div>
        )}

        <button
          type="button"
          className="tf-btn tf-btn--ai"
          disabled={isTranslating || isPending}
          onClick={handleTranslate}
        >
          {isTranslating ? 'Translating...' : `Translate to ${data.targetLocale.toUpperCase()} with AI`}
        </button>
      </section>

      {/* ══ APPROVAL ═══════════════════════════════════════════════════════ */}
      <section className="tf-section">
        <h2 className="tf-section__heading">Approval</h2>

        <p className="tf-status-line">
          Status: <span className={`tf-status-badge tf-status-badge--${translationStatus === 'approved' ? 'approved' : 'draft'}`}>
            {translationStatus}
          </span>
        </p>

        {approvalResult && !approvalResult.ok && (
          <div className="tf-feedback tf-feedback--error" role="status" aria-live="polite">
            Approval failed: {approvalResult.error}
          </div>
        )}

        {approvalResult?.ok && (
          <div className="tf-feedback tf-feedback--success" role="status" aria-live="polite">
            Translation approved.
          </div>
        )}

        <button
          type="button"
          className="tf-btn tf-btn--approve"
          disabled={!translationId || translationStatus === 'approved' || isDirty || isApproving || isPending || isTranslating}
          onClick={handleApprove}
          title={
            !translationId ? 'Save the translation first'
              : isDirty ? 'Save unsaved changes before approving'
              : translationStatus === 'approved' ? 'Already approved'
              : undefined
          }
        >
          {isApproving ? 'Approving...' : translationStatus === 'approved' ? 'Approved' : 'Approve translation'}
        </button>
      </section>

      {/* ══ ACTIONS ════════════════════════════════════════════════════════ */}
      <section className="tf-section tf-section--actions">
        {saveResult && (
          <div
            id="tf-save-status"
            className={`tf-feedback tf-feedback--${saveResult.ok ? 'success' : 'error'}`}
            role="status"
            aria-live="polite"
          >
            {saveResult.ok
              ? `Translation ${saveResult.isNew ? 'created' : 'updated'} successfully.`
              : `Save failed: ${saveResult.error}`}
          </div>
        )}

        <PageActionBar
          className="tf-sticky-actions"
          primary={(
            <button
              type="submit"
              className="tf-btn tf-btn--primary"
              disabled={isPending || isTranslating}
            >
              {isPending ? 'Saving...' : 'Save translation'}
            </button>
          )}
          secondary={[
            <PageActionLink
              key="proofread"
              href={`/admin/article-versions/${data.versionId}/proofread`}
              label="Back to Draft Review"
              tone="ghost"
            />,
            <PageActionLink
              key="layout"
              href={`/admin/article-versions/${data.versionId}/layout-assets`}
              label="Layout & Assets"
              tone="secondary"
            />,
          ]}
          hint={(
            <span className={`tf-save-indicator tf-save-indicator--${isPending ? 'saving' : isDirty ? 'dirty' : 'clean'}`}>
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
  .tf-form {
    display: flex;
    flex-direction: column;
    gap: 0;
    padding-bottom: 6.5rem;
  }

  .tf-section {
    padding: 1.5rem 0;
    border-bottom: 1px solid var(--shelly-color-border, #e0e0e0);
    display: flex;
    flex-direction: column;
    gap: 1rem;
  }
  .tf-section:last-child { border-bottom: none; }
  .tf-section--actions { border-bottom: none; }

  .tf-section__heading {
    margin: 0;
    font-size: 0.9rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: #888;
  }

  .tf-field {
    display: flex;
    flex-direction: column;
    gap: 0.3rem;
  }
  .tf-label {
    font-size: 0.78rem;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    color: #555;
  }
  .tf-input,
  .tf-textarea {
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
  .tf-input:focus,
  .tf-textarea:focus {
    outline: none;
    border-color: var(--shelly-color-accent, #0066cc);
    box-shadow: 0 0 0 2px rgba(0,102,204,0.12);
  }
  .tf-input:disabled,
  .tf-textarea:disabled {
    opacity: 0.6;
    cursor: not-allowed;
  }
  .tf-input--mono { font-family: var(--shelly-font-mono, monospace); font-size: 0.85rem; }
  .tf-textarea { resize: vertical; min-height: 64px; }
  .tf-textarea--body { min-height: 280px; line-height: 1.7; }
  .tf-field__hint {
    font-size: 0.72rem;
    color: #aaa;
    font-style: italic;
  }

  /* ── Source reference ──────────────────────────────────────────────── */
  .tf-source-ref {
    padding: 0.45rem 0.65rem;
    background: #f7f8fa;
    border: 1px solid #e8eaef;
    border-radius: 5px;
    font-size: 0.8rem;
    color: #555;
    display: flex;
    gap: 0.4rem;
    align-items: baseline;
  }
  .tf-source-ref--block {
    flex-direction: column;
    gap: 0.3rem;
  }
  .tf-source-ref__label {
    font-size: 0.7rem;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.03em;
    color: #888;
    flex-shrink: 0;
  }
  .tf-source-ref__value {
    color: #333;
    word-break: break-word;
  }
  .tf-source-ref__pre {
    margin: 0;
    font-family: inherit;
    font-size: 0.8rem;
    line-height: 1.65;
    white-space: pre-wrap;
    word-break: break-word;
    color: #333;
    max-height: 40vh;
    overflow-y: auto;
  }

  /* ── Actions ────────────────────────────────────────────────────────── */
  .tf-btn {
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
  .tf-btn:disabled { opacity: 0.55; cursor: not-allowed; }
  .tf-btn--primary {
    background: var(--shelly-color-primary, #1a1a2e);
    color: #fff;
  }
  .tf-btn--primary:not(:disabled):hover { opacity: 0.85; }
  .tf-btn--ai {
    background: var(--shelly-color-accent, #0066cc);
    color: #fff;
  }
  .tf-btn--ai:not(:disabled):hover { opacity: 0.85; }
  .tf-btn--approve {
    background: #2e7d32;
    color: #fff;
  }
  .tf-btn--approve:not(:disabled):hover { opacity: 0.85; }

  .tf-status-line {
    margin: 0;
    font-size: 0.85rem;
    color: #555;
  }
  .tf-status-badge {
    display: inline-block;
    padding: 0.1rem 0.45rem;
    border-radius: 999px;
    font-size: 0.75rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.03em;
  }
  .tf-status-badge--draft { background: #fff8e1; color: #8d6e63; }
  .tf-status-badge--approved { background: #e8f5e9; color: #2e7d32; }

  .tf-feedback {
    padding: 0.65rem 0.9rem;
    border-radius: 5px;
    font-size: 0.875rem;
    font-weight: 500;
  }
  .tf-feedback--success { background: #e8f5e9; color: #2e7d32; }
  .tf-feedback--error   { background: #fce4ec; color: #c62828; }

  .tf-sticky-actions {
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

  .tf-save-indicator {
    display: inline-flex;
    align-items: center;
    font-style: normal;
    font-weight: 600;
    font-size: 0.78rem;
  }
  .tf-save-indicator--saving { color: #1e5b98; }
  .tf-save-indicator--dirty { color: #8d5a0a; }
  .tf-save-indicator--clean { color: #2e7d32; }

  @media (max-width: 760px) {
    .tf-form { padding-bottom: 8rem; }
    .tf-sticky-actions {
      left: 0;
      right: 0;
      bottom: 0;
      border-radius: 8px;
    }
  }
`
