'use client'

/**
 * app/admin/content-requests/new/_components/NewRequestForm.tsx
 *
 * Client component — "New Writing Request" form.
 *
 * Collects all fields needed to create a content_requests row and its
 * associated content_request_targets. On success the browser is redirected
 * to the request detail page so GPT 1 can be triggered immediately.
 *
 * WHAT THIS DOES:
 *   - Renders form fields: title, topic, content_goal, priority, target sites, notes.
 *   - Calls the `createContentRequest` server action via useTransition.
 *   - Displays field-level validation errors and top-level error banners.
 *   - Redirects to /admin/content-requests/[id] on success.
 *
 * WHAT THIS DOES NOT DO:
 *   - Call GPT 1 directly. GPT 1 is triggered from the request detail page.
 *   - Write to Supabase directly. All persistence is in the server action.
 */

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { createContentRequest } from '@/app/admin/actions/create-content-request'
import type {
  CreateContentRequestInput,
  CreateRequestFailure,
} from '@/app/admin/actions/create-content-request'
import type { SelectableSite } from '@/lib/admin/sites'

// ─── Props ────────────────────────────────────────────────────────────────────

interface NewRequestFormProps {
  /** Active sites from Supabase — rendered as checkboxes in the target selector. */
  sites: SelectableSite[]
}

// ─── Component ────────────────────────────────────────────────────────────────

export function NewRequestForm({ sites }: NewRequestFormProps) {
  const router = useRouter()
  const [isPending, startTransition] = useTransition()

  // ── Form state ──────────────────────────────────────────────────────────
  const [title, setTitle] = useState('')
  const [topic, setTopic] = useState('')
  const [contentGoal, setContentGoal] = useState('')
  const [priority, setPriority] = useState<CreateContentRequestInput['priority']>('normal')
  const [selectedSiteIds, setSelectedSiteIds] = useState<string[]>([])
  const [notes, setNotes] = useState('')

  // ── Feedback state ──────────────────────────────────────────────────────
  const [topError, setTopError] = useState<string | null>(null)
  const [fieldErrors, setFieldErrors] = useState<
    Partial<Record<keyof CreateContentRequestInput, string>>
  >({})

  // ── Site toggle ─────────────────────────────────────────────────────────
  function toggleSite(siteId: string) {
    setSelectedSiteIds((prev) =>
      prev.includes(siteId) ? prev.filter((id) => id !== siteId) : [...prev, siteId],
    )
  }

  // ── Submit handler ──────────────────────────────────────────────────────
  function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setTopError(null)
    setFieldErrors({})

    const input: CreateContentRequestInput = {
      title,
      topic,
      content_goal: contentGoal,
      priority,
      site_ids: selectedSiteIds,
      notes,
    }

    startTransition(async () => {
      const result = await createContentRequest(input)

      if (result.ok) {
        router.push(`/admin/content-requests/${result.contentRequestId}`)
        return
      }

      const failure = result as CreateRequestFailure
      setTopError(failure.error)
      if (failure.fieldErrors) {
        setFieldErrors(failure.fieldErrors)
      }
    })
  }

  // ── Render ──────────────────────────────────────────────────────────────

  const activeSites = sites.filter((s) => s.status === 'active')

  return (
    <form onSubmit={handleSubmit} className="nrf" noValidate aria-label="New Writing Request">

      {/* Top-level error banner */}
      {topError && (
        <div className="nrf__error-banner" role="alert" aria-live="assertive">
          <strong>Error: </strong>{topError}
        </div>
      )}

      {/* ── Title ─────────────────────────────────────────────────────────── */}
      <div className={`nrf__field${fieldErrors.title ? ' nrf__field--error' : ''}`}>
        <label htmlFor="nrf-title" className="nrf__label">
          Working Title <span className="nrf__required" aria-hidden="true">*</span>
        </label>
        <p className="nrf__hint">A short internal label for this request. Editable later.</p>
        <input
          id="nrf-title"
          type="text"
          className="nrf__input"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          maxLength={500}
          placeholder="e.g. Guide to intermittent fasting for beginners"
          required
          aria-describedby={fieldErrors.title ? 'nrf-title-err' : undefined}
          disabled={isPending}
        />
        {fieldErrors.title && (
          <p id="nrf-title-err" className="nrf__field-error" role="alert">{fieldErrors.title}</p>
        )}
      </div>

      {/* ── Topic ─────────────────────────────────────────────────────────── */}
      <div className={`nrf__field${fieldErrors.topic ? ' nrf__field--error' : ''}`}>
        <label htmlFor="nrf-topic" className="nrf__label">
          Topic / Research Brief <span className="nrf__required" aria-hidden="true">*</span>
        </label>
        <p className="nrf__hint">
          This is the primary input passed to GPT 1. Be specific: include the subject, angle,
          target audience, and any key constraints or keywords.
        </p>
        <textarea
          id="nrf-topic"
          className="nrf__textarea"
          value={topic}
          onChange={(e) => setTopic(e.target.value)}
          maxLength={5000}
          rows={6}
          placeholder={
            'e.g. Write a research brief for an evidence-based guide on intermittent fasting ' +
            'targeting adults aged 30–50 who want to lose weight sustainably. ' +
            'Focus on 16:8 and 5:2 methods. Primary keyword: intermittent fasting for beginners.'
          }
          required
          aria-describedby={fieldErrors.topic ? 'nrf-topic-err' : undefined}
          disabled={isPending}
        />
        {fieldErrors.topic && (
          <p id="nrf-topic-err" className="nrf__field-error" role="alert">{fieldErrors.topic}</p>
        )}
      </div>

      {/* ── Content Goal ──────────────────────────────────────────────────── */}
      <div className={`nrf__field${fieldErrors.content_goal ? ' nrf__field--error' : ''}`}>
        <label htmlFor="nrf-content-goal" className="nrf__label">
          Content Goal
        </label>
        <p className="nrf__hint">
          Editorial intent: what should the article achieve? (e.g. inform, convert, educate, compare)
        </p>
        <input
          id="nrf-content-goal"
          type="text"
          className="nrf__input"
          value={contentGoal}
          onChange={(e) => setContentGoal(e.target.value)}
          maxLength={1000}
          placeholder="e.g. Educate and convert — build trust and drive newsletter sign-ups"
          disabled={isPending}
          aria-describedby={fieldErrors.content_goal ? 'nrf-content-goal-err' : undefined}
        />
        {fieldErrors.content_goal && (
          <p id="nrf-content-goal-err" className="nrf__field-error" role="alert">
            {fieldErrors.content_goal}
          </p>
        )}
      </div>

      {/* ── Priority ──────────────────────────────────────────────────────── */}
      <div className={`nrf__field${fieldErrors.priority ? ' nrf__field--error' : ''}`}>
        <label htmlFor="nrf-priority" className="nrf__label">
          Priority
        </label>
        <select
          id="nrf-priority"
          className="nrf__select"
          value={priority}
          onChange={(e) =>
            setPriority(e.target.value as CreateContentRequestInput['priority'])
          }
          disabled={isPending}
        >
          <option value="low">Low</option>
          <option value="normal">Normal</option>
          <option value="high">High</option>
          <option value="urgent">Urgent</option>
        </select>
        {fieldErrors.priority && (
          <p className="nrf__field-error" role="alert">{fieldErrors.priority}</p>
        )}
      </div>

      {/* ── Target Sites ──────────────────────────────────────────────────── */}
      <div className={`nrf__field${fieldErrors.site_ids ? ' nrf__field--error' : ''}`}>
        <fieldset className="nrf__fieldset">
          <legend className="nrf__label">
            Target Site(s) <span className="nrf__required" aria-hidden="true">*</span>
          </legend>
          <p className="nrf__hint">Select at least one site this article will be published on.</p>

          {activeSites.length === 0 ? (
            <p className="nrf__no-sites">
              No active sites found. Add a site in Supabase before creating a request.
            </p>
          ) : (
            <div className="nrf__site-list">
              {activeSites.map((site) => (
                <label key={site.id} className="nrf__site-option">
                  <input
                    type="checkbox"
                    className="nrf__checkbox"
                    value={site.id}
                    checked={selectedSiteIds.includes(site.id)}
                    onChange={() => toggleSite(site.id)}
                    disabled={isPending}
                  />
                  <span className="nrf__site-option__name">{site.name}</span>
                  {site.domain && (
                    <span className="nrf__site-option__domain">{site.domain}</span>
                  )}
                  <span className="nrf__site-option__locale">({site.default_locale})</span>
                </label>
              ))}
            </div>
          )}

          {fieldErrors.site_ids && (
            <p className="nrf__field-error" role="alert">{fieldErrors.site_ids}</p>
          )}
        </fieldset>
      </div>

      {/* ── Notes ─────────────────────────────────────────────────────────── */}
      <div className={`nrf__field${fieldErrors.notes ? ' nrf__field--error' : ''}`}>
        <label htmlFor="nrf-notes" className="nrf__label">
          Internal Notes
        </label>
        <p className="nrf__hint">
          Business context, audience details, primary keyword, or any other notes for editors.
          Not passed to GPT 1 directly.
        </p>
        <textarea
          id="nrf-notes"
          className="nrf__textarea nrf__textarea--short"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          maxLength={5000}
          rows={3}
          placeholder="e.g. Target audience: women 35–50 in the UK. Primary keyword: intermittent fasting UK. Avoid medical claims."
          disabled={isPending}
          aria-describedby={fieldErrors.notes ? 'nrf-notes-err' : undefined}
        />
        {fieldErrors.notes && (
          <p id="nrf-notes-err" className="nrf__field-error" role="alert">{fieldErrors.notes}</p>
        )}
      </div>

      {/* ── Actions ───────────────────────────────────────────────────────── */}
      <div className="nrf__actions">
        <button type="submit" className="nrf__submit" disabled={isPending} aria-busy={isPending}>
          {isPending ? (
            <>
              <span className="nrf__spinner" aria-hidden="true" />
              Saving request…
            </>
          ) : (
            'Create Writing Request'
          )}
        </button>
        <a href="/admin/content-requests" className="nrf__cancel">
          Cancel
        </a>
      </div>

      <style>{`
        /* ── New Request Form styles ─────────────────────────────────────── */

        .nrf {
          max-width: 680px;
        }

        .nrf__error-banner {
          padding: 0.875rem 1rem;
          margin-bottom: 1.5rem;
          background: #fff3f3;
          border: 1px solid #f5a0a0;
          border-radius: 6px;
          color: #c0392b;
          font-size: 0.9rem;
        }

        .nrf__field {
          margin-bottom: 1.5rem;
        }

        .nrf__field--error .nrf__input,
        .nrf__field--error .nrf__textarea,
        .nrf__field--error .nrf__select {
          border-color: #e74c3c;
          background: #fff8f8;
        }

        .nrf__label {
          display: block;
          font-weight: 600;
          font-size: 0.875rem;
          color: var(--shelly-color-primary, #1a1a2e);
          margin-bottom: 0.25rem;
        }

        .nrf__required {
          color: #e74c3c;
          margin-left: 2px;
        }

        .nrf__hint {
          font-size: 0.8rem;
          color: #666;
          margin: 0 0 0.5rem;
          line-height: 1.4;
        }

        .nrf__input,
        .nrf__select {
          width: 100%;
          padding: 0.5rem 0.75rem;
          border: 1px solid var(--shelly-color-border, #d0d0d0);
          border-radius: 6px;
          font-size: 0.9rem;
          color: #1a1a2e;
          background: #fff;
          transition: border-color 0.15s;
          box-sizing: border-box;
        }

        .nrf__input:focus,
        .nrf__textarea:focus,
        .nrf__select:focus {
          outline: none;
          border-color: var(--shelly-color-primary, #3a86ff);
          box-shadow: 0 0 0 3px rgba(58, 134, 255, 0.12);
        }

        .nrf__input:disabled,
        .nrf__textarea:disabled,
        .nrf__select:disabled {
          opacity: 0.6;
          cursor: not-allowed;
        }

        .nrf__textarea {
          width: 100%;
          padding: 0.5rem 0.75rem;
          border: 1px solid var(--shelly-color-border, #d0d0d0);
          border-radius: 6px;
          font-size: 0.9rem;
          color: #1a1a2e;
          background: #fff;
          resize: vertical;
          font-family: inherit;
          line-height: 1.5;
          transition: border-color 0.15s;
          box-sizing: border-box;
        }

        .nrf__textarea--short {
          min-height: 80px;
        }

        .nrf__field-error {
          margin: 0.35rem 0 0;
          font-size: 0.8rem;
          color: #c0392b;
        }

        .nrf__fieldset {
          border: none;
          padding: 0;
          margin: 0;
        }

        .nrf__no-sites {
          padding: 0.75rem 1rem;
          background: #fffbe6;
          border: 1px solid #f0c040;
          border-radius: 6px;
          font-size: 0.85rem;
          color: #7a5a00;
        }

        .nrf__site-list {
          display: flex;
          flex-direction: column;
          gap: 0.5rem;
          padding: 0.75rem;
          background: var(--shelly-color-surface, #f5f5f5);
          border-radius: 6px;
          border: 1px solid var(--shelly-color-border, #e0e0e0);
        }

        .nrf__site-option {
          display: flex;
          align-items: center;
          gap: 0.5rem;
          font-size: 0.875rem;
          cursor: pointer;
          padding: 0.25rem;
          border-radius: 4px;
        }

        .nrf__site-option:hover {
          background: rgba(0,0,0,0.03);
        }

        .nrf__checkbox {
          flex-shrink: 0;
          width: 16px;
          height: 16px;
          cursor: pointer;
        }

        .nrf__site-option__name {
          font-weight: 500;
          color: #1a1a2e;
        }

        .nrf__site-option__domain {
          color: #666;
          font-size: 0.8rem;
        }

        .nrf__site-option__locale {
          color: #999;
          font-size: 0.75rem;
        }

        .nrf__actions {
          display: flex;
          align-items: center;
          gap: 1rem;
          padding-top: 0.5rem;
          border-top: 1px solid var(--shelly-color-border, #e0e0e0);
          margin-top: 1rem;
        }

        .nrf__submit {
          display: inline-flex;
          align-items: center;
          gap: 0.5rem;
          padding: 0.625rem 1.25rem;
          background: var(--shelly-color-primary, #1a1a2e);
          color: #fff;
          border: none;
          border-radius: 6px;
          font-size: 0.9rem;
          font-weight: 600;
          cursor: pointer;
          transition: opacity 0.15s;
        }

        .nrf__submit:hover:not(:disabled) {
          opacity: 0.85;
        }

        .nrf__submit:disabled {
          opacity: 0.6;
          cursor: not-allowed;
        }

        .nrf__cancel {
          font-size: 0.875rem;
          color: #555;
          text-decoration: none;
          padding: 0.375rem 0.5rem;
          border-radius: 4px;
          transition: color 0.15s;
        }

        .nrf__cancel:hover {
          color: #1a1a2e;
          text-decoration: underline;
        }

        .nrf__spinner {
          display: inline-block;
          width: 14px;
          height: 14px;
          border: 2px solid rgba(255,255,255,0.4);
          border-top-color: #fff;
          border-radius: 50%;
          animation: nrf-spin 0.6s linear infinite;
          flex-shrink: 0;
        }

        @keyframes nrf-spin {
          to { transform: rotate(360deg); }
        }
      `}</style>
    </form>
  )
}
