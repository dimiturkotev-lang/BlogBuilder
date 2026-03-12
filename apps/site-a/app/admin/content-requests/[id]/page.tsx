/**
 * app/admin/content-requests/[id]/page.tsx
 *
 * Admin — Content Request Detail
 *
 * React Server Component. Shows all data for one content request:
 *   - Request metadata (title, topic, priority, status, notes)
 *   - Target sites (content_request_targets + sites join)
 *   - GPT 1: brief summary, sources/claims, handoff, re-run trigger
 *   - GPT 2: writer handoff display, draft generation trigger
 *   - Latest draft & version summary (title, SEO, block count, image plan)
 *
 * SECTION STRUCTURE:
 *   § 1  Request details
 *   § 2  Target sites
 *   § 3  GPT 1 — Research & Brief
 *   § 4  GPT 2 — Article Draft               ← wired in this step
 *   § 5  Latest Draft & Version Summary      ← wired in this step
 *   § 6  Approval & Editorial History        ← TODO: later Phase 6 step
 *   § 7  Layout Assignment                   ← TODO: later Phase 6 step
 *
 * PROOFREADING EDITOR ATTACHMENT:
 *   § 5 contains the mounting comment for /admin/content-requests/[id]/proofread.
 *   When that page is built it will link from the draft summary section using
 *   the latest article_versions row id.
 */

import Link from 'next/link'
import { redirect } from 'next/navigation'
import { requireAdminSession, AdminAuthError } from '@/lib/admin/require-admin-session'
import { fetchRequestDetail } from '@/lib/admin/request-detail'
import type { ContentRequestDetail, BriefDetail, HandoffDetail, DraftDetail, VersionDetail, ClaimStatusCount, SourceItem, ClaimItem } from '@/lib/admin/request-detail'
import { RunGpt1Button } from '../_components/RunGpt1Button'
import { RunGpt2Button } from '../_components/RunGpt2Button'

// ─── Route config ─────────────────────────────────────────────────────────────

export const dynamic = 'force-dynamic'

// ─── Formatting helpers ───────────────────────────────────────────────────────

function formatDate(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString('en-GB', {
      day: '2-digit', month: 'short', year: 'numeric',
    })
  } catch { return iso }
}

function formatDateTime(iso: string): string {
  try {
    return new Date(iso).toLocaleString('en-GB', {
      day: '2-digit', month: 'short', year: 'numeric',
      hour: '2-digit', minute: '2-digit',
    })
  } catch { return iso }
}

const PRIORITY_LABELS: Record<ContentRequestDetail['priority'], string> = {
  low: 'Low', normal: 'Normal', high: 'High', urgent: 'Urgent',
}
const STATUS_LABELS: Record<ContentRequestDetail['status'], string> = {
  draft: 'Draft', submitted: 'Submitted', in_review: 'In Review',
  approved: 'Approved', rejected: 'Rejected', cancelled: 'Cancelled',
}
const VERIFICATION_LABELS: Record<string, string> = {
  verified: 'Verified', unverified: 'Unverified',
  disputed: 'Disputed', excluded: 'Excluded',
}

/** Derive a pipeline stage label from the brief + handoff presence. */
function pipelineStage(brief: BriefDetail | null, handoff: HandoffDetail | null): string {
  if (!brief) return 'Not started'
  if (brief.brief_status === 'ready' && handoff) return 'Brief + Handoff ready'
  if (brief.brief_status === 'ready') return 'Brief ready'
  return `Brief (${brief.brief_status})`
}

// ─── Page ─────────────────────────────────────────────────────────────────────

interface PageProps {
  params: Promise<{ id: string }>
}

export default async function ContentRequestDetailPage({ params }: PageProps) {
  const { id } = await params

  // ── 1. Auth ───────────────────────────────────────────────────────────────
  try {
    await requireAdminSession()
  } catch (err) {
    if (err instanceof AdminAuthError) redirect('/admin/sign-in')
    throw err
  }

  // ── 2. Data ───────────────────────────────────────────────────────────────
  const result = await fetchRequestDetail(id)

  if (!result.ok) {
    return (
      <AdminError
        title={result.notFound ? 'Not Found' : 'Load Error'}
        message={result.notFound
          ? 'This content request does not exist or has been deleted.'
          : 'Failed to load the content request. Try refreshing the page.'}
      />
    )
  }

  const { detail } = result

  return (
    <>
      {/* ── Breadcrumb ──────────────────────────────────────────────────── */}
      <nav className="detail-breadcrumb" aria-label="Breadcrumb">
        <Link href="/admin/content-requests" className="detail-breadcrumb__link">
          ← Content Requests
        </Link>
      </nav>

      {/* ── Page header ─────────────────────────────────────────────────── */}
      <div className="detail-header">
        <div className="detail-header__main">
          <h1 className="detail-title">{detail.title}</h1>
          <div className="detail-header__badges">
            <span className={`detail-badge detail-badge--priority-${detail.priority}`}>
              {PRIORITY_LABELS[detail.priority]}
            </span>
            <span className={`detail-badge detail-badge--status-${detail.status}`}>
              {STATUS_LABELS[detail.status]}
            </span>
            <span className="detail-badge detail-badge--pipeline">
              {pipelineStage(detail.brief, detail.handoff)}
            </span>
          </div>
        </div>
        <p className="detail-header__meta">
          Created {formatDate(detail.created_at)} · Updated {formatDate(detail.updated_at)}
        </p>
      </div>

      {/* ══ § 1: REQUEST DETAILS ════════════════════════════════════════════ */}
      <section className="detail-section">
        <h2 className="detail-section__heading">Request Details</h2>
        <dl className="detail-dl">
          <div className="detail-dl__row">
            <dt>Topic</dt>
            <dd>{detail.topic}</dd>
          </div>
          {detail.content_goal && (
            <div className="detail-dl__row">
              <dt>Content Goal</dt>
              <dd>{detail.content_goal}</dd>
            </div>
          )}
          {detail.notes && (
            <div className="detail-dl__row">
              <dt>Notes</dt>
              <dd className="detail-dl__notes">{detail.notes}</dd>
            </div>
          )}
          <div className="detail-dl__row">
            <dt>Request ID</dt>
            <dd><code className="detail-code">{detail.id}</code></dd>
          </div>
        </dl>
      </section>

      {/* ══ § 2: TARGET SITES ═══════════════════════════════════════════════ */}
      <section className="detail-section">
        <h2 className="detail-section__heading">Target Sites</h2>
        {detail.targets.length === 0 ? (
          <p className="detail-empty">No target sites assigned yet.</p>
        ) : (
          <div className="detail-targets">
            {detail.targets.map((t) => (
              <div key={t.id} className="detail-target-card">
                <span className="detail-target-card__name">
                  {t.site_name ?? t.site_slug ?? t.site_id}
                </span>
                {t.target_locale && (
                  <span className="detail-target-card__locale">{t.target_locale}</span>
                )}
                <span className={`detail-badge detail-badge--target-${t.target_status}`}>
                  {t.target_status.replace('_', ' ')}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* ══ § 3: GPT 1 — RESEARCH & BRIEF ══════════════════════════════════ */}
      <section className="detail-section">
        <h2 className="detail-section__heading">GPT 1 — Research &amp; Brief</h2>

        {detail.brief ? (
          <Gpt1Summary brief={detail.brief} handoff={detail.handoff} />
        ) : (
          <p className="detail-empty">
            GPT 1 has not been run for this request yet.
            Use the button below to run it.
          </p>
        )}

        {/* GPT 1 actions — re-run + review brief editor */}
        <div className="detail-action-row">
          <RunGpt1Button
            contentRequestId={detail.id}
            pipelineStage={
              !detail.brief ? 'no_brief'
              : detail.brief.brief_status === 'ready' ? 'brief_ready'
              : 'brief_draft'
            }
          />
          {/* Review GPT 1 — opens the editorial brief/handoff review page.
              Complete GPT 1 review before running GPT 2. */}
          {detail.brief && (
            <Link
              href={`/admin/content-requests/${detail.id}/brief`}
              className="detail-action-btn detail-action-btn--secondary"
            >
              Review GPT 1 brief
            </Link>
          )}
          {detail.brief && (
            <p className="detail-action-row__hint">
              Re-running will overwrite the existing brief, sources, claims, and handoff.
            </p>
          )}
        </div>
      </section>

      {/* ══ § 4: GPT 2 — ARTICLE DRAFT ═══════════════════════════════════════
          Shows all three states:
            A) No writer handoff → tell user to run GPT 1 first.
            B) Handoff exists, no draft → show handoff summary + GPT 2 trigger.
            C) Draft (and optionally version) exists → full draft/version summary
               + proofread link + re-run button.
          After a successful run, RunGpt2Button calls router.refresh() so RSC
          data re-fetches and this section updates without a full browser reload.

          PROOFREADING EDITOR ATTACHMENT:
          § 4C links to /admin/content-requests/[id]/proofread once a draft exists.
          The proofread page reads the latest article_versions row for editing. */}
      <section className="detail-section">
        <h2 className="detail-section__heading">GPT 2 — Article Draft</h2>
        <Gpt2Panel
          handoff={detail.handoff}
          draft={detail.draft}
          latestVersion={detail.latestVersion}
          contentRequestId={detail.id}
        />
      </section>

      {/* ══ § 6: APPROVAL & EDITORIAL HISTORY (placeholder) ════════════════════
          Phase 6: wire up approval_logs and editorial action functions here.
          Sits below the draft summary so editors can act after reviewing. */}
      <section className="detail-section detail-section--placeholder">
        <h2 className="detail-section__heading">Approval &amp; Editorial History</h2>
        <p className="detail-empty">Approval workflow coming in a later Phase 6 step.</p>
      </section>

      {/* ══ Scoped styles ═════════════════════════════════════════════════════ */}
      <style>{STYLES}</style>
    </>
  )
}

// ─── GPT 1 Summary sub-component ─────────────────────────────────────────────

function Gpt1Summary({
  brief,
  handoff,
}: {
  brief: BriefDetail
  handoff: HandoffDetail | null
}) {
  const totalClaims = brief.claim_counts.reduce((sum, c) => sum + c.count, 0)

  return (
    <div className="gpt1-summary">
      {/* Brief metadata row */}
      <div className="gpt1-summary__meta">
        <span className={`detail-badge detail-badge--brief-${brief.brief_status}`}>
          Brief: {brief.brief_status}
        </span>
        <span className="gpt1-summary__counts">
          {brief.source_count} source{brief.source_count !== 1 ? 's' : ''} ·{' '}
          {totalClaims} claim{totalClaims !== 1 ? 's' : ''}
        </span>
        <span className="gpt1-summary__date">Generated {formatDateTime(brief.created_at)}</span>
      </div>

      {/* Brief summary text */}
      {brief.brief_summary && (
        <div className="gpt1-summary__field">
          <h3 className="gpt1-summary__label">Brief Summary</h3>
          <p className="gpt1-summary__text">{brief.brief_summary}</p>
        </div>
      )}

      {/* Structured brief fields */}
      {(brief.angle || brief.audience || brief.search_intent || brief.seo_direction) && (
        <dl className="detail-dl detail-dl--compact">
          {brief.angle && (
            <div className="detail-dl__row">
              <dt>Angle</dt>
              <dd>{brief.angle}</dd>
            </div>
          )}
          {brief.audience && (
            <div className="detail-dl__row">
              <dt>Audience</dt>
              <dd>{brief.audience}</dd>
            </div>
          )}
          {brief.search_intent && (
            <div className="detail-dl__row">
              <dt>Search Intent</dt>
              <dd>{brief.search_intent}</dd>
            </div>
          )}
          {brief.seo_direction && (
            <div className="detail-dl__row">
              <dt>SEO Direction</dt>
              <dd>{brief.seo_direction}</dd>
            </div>
          )}
        </dl>
      )}

      {/* Sources list */}
      <div className="gpt1-summary__sources-section">
        <h3 className="gpt1-summary__label">
          Sources
          {brief.source_count > 0 && (
            <span className="gpt1-summary__label-count">{brief.source_count}</span>
          )}
        </h3>
        {brief.sources.length === 0 ? (
          <p className="gpt1-summary__text gpt1-summary__text--muted">No sources recorded.</p>
        ) : (
          <ul className="gpt1-source-list">
            {brief.sources.map((src) => (
              <SourceRow key={src.id} source={src} />
            ))}
            {brief.source_count > brief.sources.length && (
              <li className="gpt1-source-list__more">
                + {brief.source_count - brief.sources.length} more source{brief.source_count - brief.sources.length !== 1 ? 's' : ''} in database
              </li>
            )}
          </ul>
        )}
      </div>

      {/* Claims breakdown + list */}
      {(brief.claim_counts.length > 0 || brief.topClaims.length > 0) && (
        <div className="gpt1-summary__claims">
          <h3 className="gpt1-summary__label">
            Claims
            {totalClaims > 0 && (
              <span className="gpt1-summary__label-count">{totalClaims}</span>
            )}
          </h3>

          {/* Status summary pills */}
          {brief.claim_counts.length > 0 && (
            <div className="gpt1-summary__claim-pills">
              {brief.claim_counts.map((c) => (
                <span key={c.verification_status} className={`detail-badge detail-badge--claim-${c.verification_status}`}>
                  {VERIFICATION_LABELS[c.verification_status] ?? c.verification_status}: {c.count}
                </span>
              ))}
            </div>
          )}

          {/* Individual claim texts */}
          {brief.topClaims.length > 0 && (
            <ol className="gpt1-claim-list">
              {brief.topClaims.map((claim) => (
                <ClaimRow key={claim.id} claim={claim} />
              ))}
              {totalClaims > brief.topClaims.length && (
                <li className="gpt1-claim-list__more">
                  … {totalClaims - brief.topClaims.length} more claim{totalClaims - brief.topClaims.length !== 1 ? 's' : ''} in database
                </li>
              )}
            </ol>
          )}
        </div>
      )}

      {/* Writer handoff */}
      {handoff && (
        <div className="gpt1-summary__handoff">
          <h3 className="gpt1-summary__label">Writer Handoff</h3>
          <div className="gpt1-summary__meta gpt1-summary__meta--sub">
            <span className={`detail-badge detail-badge--brief-${handoff.handoff_status}`}>
              {handoff.handoff_status}
            </span>
            <span className="gpt1-summary__date">{formatDateTime(handoff.created_at)}</span>
          </div>
          {handoff.handoff_summary && (
            <p className="gpt1-summary__text">{handoff.handoff_summary}</p>
          )}
          {handoff.writing_instructions && handoff.writing_instructions !== handoff.handoff_summary && (
            <div className="gpt1-summary__field">
              <h4 className="gpt1-summary__sublabel">Writing Instructions</h4>
              <p className="gpt1-summary__text gpt1-summary__text--muted">
                {handoff.writing_instructions}
              </p>
            </div>
          )}
          {handoff.image_direction && (
            <div className="gpt1-summary__field">
              <h4 className="gpt1-summary__sublabel">Image Direction</h4>
              <p className="gpt1-summary__text gpt1-summary__text--muted">
                {handoff.image_direction}
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

// ─── Source row ───────────────────────────────────────────────────────────────

function SourceRow({ source }: { source: SourceItem }) {
  const displayTitle = source.title ?? source.url ?? 'Untitled source'
  const domain = (() => {
    if (!source.url) return null
    try { return new URL(source.url).hostname.replace(/^www\./, '') } catch { return null }
  })()

  return (
    <li className="gpt1-source-item">
      <div className="gpt1-source-item__main">
        {source.url ? (
          <a
            href={source.url}
            target="_blank"
            rel="noopener noreferrer"
            className="gpt1-source-item__title"
          >
            {displayTitle}
          </a>
        ) : (
          <span className="gpt1-source-item__title gpt1-source-item__title--no-link">
            {displayTitle}
          </span>
        )}
        <div className="gpt1-source-item__meta">
          {domain && <span className="gpt1-source-item__domain">{domain}</span>}
          {source.publisher && source.publisher !== domain && (
            <span className="gpt1-source-item__publisher">{source.publisher}</span>
          )}
          {source.source_type && (
            <span className="gpt1-source-item__type">{source.source_type}</span>
          )}
          {source.credibility_status && (
            <span className={`gpt1-source-item__cred gpt1-source-item__cred--${source.credibility_status}`}>
              {source.credibility_status}
            </span>
          )}
        </div>
      </div>
    </li>
  )
}

// ─── Claim row ────────────────────────────────────────────────────────────────

function ClaimRow({ claim }: { claim: ClaimItem }) {
  return (
    <li className="gpt1-claim-item">
      <span className={`gpt1-claim-item__badge gpt1-claim-item__badge--${claim.verification_status}`}>
        {VERIFICATION_LABELS[claim.verification_status] ?? claim.verification_status}
      </span>
      <span className="gpt1-claim-item__text">{claim.claim_text}</span>
      {claim.claim_type && (
        <span className="gpt1-claim-item__type">{claim.claim_type}</span>
      )}
    </li>
  )
}

// ─── GPT 2 Panel ─────────────────────────────────────────────────────────────

/**
 * Server component. Unified GPT 2 section covering all three states:
 *   A) No writer handoff yet   → prompt user to run GPT 1 first.
 *   B) Handoff ready, no draft → show handoff summary + GPT 2 trigger.
 *   C) Draft (and version) exists → full human-readable draft/version digest
 *      + proofread navigation links + re-run button.
 *
 * SCALING NOTE: data is fetched once in fetchRequestDetail and passed down.
 * No additional DB round-trip. Safe for future multi-site contexts because
 * all IDs are scoped to a single content_request row.
 *
 * PROOFREADING EDITOR ATTACHMENT:
 * When draft + version exist, a prominent "Open Proofreading Editor" link
 * appears at the top of the draft block. This links to
 * /admin/content-requests/[id]/proofread which loads the latest version.
 */
function Gpt2Panel({
  handoff,
  draft,
  latestVersion,
  contentRequestId,
}: {
  handoff: HandoffDetail | null
  draft: DraftDetail | null
  latestVersion: VersionDetail | null
  contentRequestId: string
}) {
  // ── State A: GPT 1 hasn't produced a handoff yet ──────────────────────────
  if (!handoff) {
    return (
      <div className="gpt2-panel">
        <div className="gpt2-panel__empty-state">
          <span className="gpt2-panel__empty-icon" aria-hidden="true">✎</span>
          <div>
            <p className="gpt2-panel__empty-title">No writer handoff yet</p>
            <p className="gpt2-panel__empty-hint">
              GPT 1 must complete and produce a writer handoff before GPT 2 can be
              triggered. Use the <strong>GPT 1 — Research &amp; Brief</strong> section
              above to run the research pipeline first.
            </p>
          </div>
        </div>
      </div>
    )
  }

  // ── State B: Handoff ready, GPT 2 not run yet ─────────────────────────────
  if (!draft) {
    return (
      <div className="gpt2-panel">
        <div className="gpt2-panel__handoff">
          <span className="gpt2-panel__handoff-label">Writer handoff</span>
          <span className={`detail-badge detail-badge--brief-${handoff.handoff_status}`}>
            {handoff.handoff_status}
          </span>
          <span className="gpt1-summary__date">{formatDateTime(handoff.created_at)}</span>
        </div>

        <div className="gpt2-panel__empty-state gpt2-panel__empty-state--inline">
          <span className="gpt2-panel__empty-icon" aria-hidden="true">○</span>
          <p className="gpt2-panel__empty-title">
            GPT 2 has not been run yet for this request.
          </p>
        </div>

        <div className="detail-action-row">
          <RunGpt2Button
            writerHandoffId={handoff.id}
            hasExistingDraft={false}
            contentRequestId={contentRequestId}
          />
        </div>
      </div>
    )
  }

  // ── State C: Draft (and optionally version) exists ────────────────────────
  return (
    <div className="gpt2-panel">
      {/* Compact handoff reference row */}
      <div className="gpt2-panel__handoff">
        <span className="gpt2-panel__handoff-label">Writer handoff</span>
        <span className={`detail-badge detail-badge--brief-${handoff.handoff_status}`}>
          {handoff.handoff_status}
        </span>
        <span className="gpt1-summary__date">{formatDateTime(handoff.created_at)}</span>
      </div>

      <hr className="gpt2-panel__divider" />

      {/* Full draft + version digest — no raw JSON, block counts only */}
      <DraftSummary
        draft={draft}
        latestVersion={latestVersion}
        contentRequestId={contentRequestId}
      />

      {/* Primary navigation into proofreading — visible once a draft exists.
          PROOFREADING EDITOR ATTACHMENT: target page reads the latest version row. */}
      <div className="detail-action-row gpt2-panel__proofread-row">
        <Link
          href={`/admin/content-requests/${contentRequestId}/proofread`}
          className="detail-proofread-link"
        >
          Open Proofreading Editor →
        </Link>
        <p className="detail-action-row__hint">
          Review and edit the draft title, slug, SEO fields, body, and notes before approval.
        </p>
      </div>

      {/* Re-run trigger */}
      <div className="detail-action-row">
        <RunGpt2Button
          writerHandoffId={handoff.id}
          hasExistingDraft={true}
          contentRequestId={contentRequestId}
        />
        <p className="detail-action-row__hint">
          Re-running creates a new draft version. The previous draft row is preserved in the database.
        </p>
      </div>
    </div>
  )
}

// ─── Draft & Version Summary ──────────────────────────────────────────────────

/**
 * Server component. Read-only digest of the latest article_drafts row and
 * its most recent version. Shows body block count rather than raw JSON to
 * keep the page fast and editors focused on meaningful metadata.
 *
 * SCALING NOTE: uses data already fetched server-side in fetchRequestDetail.
 * No additional DB round-trip. Safe for future multi-site contexts because
 * draft data is scoped to a single content_request_id.
 *
 * PROOFREADING EDITOR ATTACHMENT:
 * "Edit this version →" inside the version block links to the proofread page.
 * The proofread page uses the content_request id to locate the latest version.
 */
function DraftSummary({
  draft,
  latestVersion,
  contentRequestId,
}: {
  draft: DraftDetail
  latestVersion: VersionDetail | null
  /** UUID of the parent content_requests row — used to link to the proofread page. */
  contentRequestId: string
}) {
  return (
    <div className="draft-summary">

      {/* ── Draft meta row ─────────────────────────────────────────────── */}
      <div className="draft-summary__meta">
        <span className={`detail-badge detail-badge--draft-${draft.draft_status}`}>
          Draft: {draft.draft_status.replace('_', ' ')}
        </span>
        <span className="gpt1-summary__counts">v{draft.current_version_number}</span>
        <span className="gpt1-summary__date">
          Created {formatDateTime(draft.created_at)}
          {draft.updated_at !== draft.created_at && (
            <> · Updated {formatDateTime(draft.updated_at)}</>
          )}
        </span>
      </div>

      {/* ── Core draft content fields ───────────────────────────────────── */}
      <dl className="detail-dl draft-summary__core-dl">
        <div className="detail-dl__row">
          <dt>Headline</dt>
          <dd className="draft-summary__headline">{draft.title}</dd>
        </div>
        <div className="detail-dl__row">
          <dt>Slug</dt>
          <dd><code className="detail-code">{draft.slug}</code></dd>
        </div>
        {draft.excerpt && (
          <div className="detail-dl__row">
            <dt>Excerpt</dt>
            <dd className="draft-summary__excerpt">{draft.excerpt}</dd>
          </div>
        )}
      </dl>

      {/* ── SEO fields ─────────────────────────────────────────────────── */}
      {(draft.seo_title || draft.seo_description || (draft.seo_keywords && draft.seo_keywords.length > 0)) && (
        <div className="draft-summary__seo">
          <h3 className="gpt1-summary__label">SEO</h3>
          <dl className="detail-dl detail-dl--compact">
            {draft.seo_title && (
              <div className="detail-dl__row">
                <dt>SEO Title</dt>
                <dd>{draft.seo_title}</dd>
              </div>
            )}
            {draft.seo_description && (
              <div className="detail-dl__row">
                <dt>Meta Description</dt>
                <dd>{draft.seo_description}</dd>
              </div>
            )}
            {draft.seo_keywords && draft.seo_keywords.length > 0 && (
              <div className="detail-dl__row">
                <dt>Keywords</dt>
                <dd className="draft-summary__keywords">{draft.seo_keywords.join(', ')}</dd>
              </div>
            )}
          </dl>
        </div>
      )}

      {/* ── Body structure pills ────────────────────────────────────────── */}
      <div className="draft-summary__structure">
        {draft.body_block_count !== null ? (
          <span className="draft-summary__struct-pill">
            {draft.body_block_count} content block{draft.body_block_count !== 1 ? 's' : ''}
          </span>
        ) : (
          <span className="draft-summary__struct-pill draft-summary__struct-pill--unknown">
            Body structure: unrecognised shape
          </span>
        )}
        {draft.has_featured_image_plan && (
          <span className="draft-summary__struct-pill draft-summary__struct-pill--image">
            Featured image plan ✓
          </span>
        )}
      </div>

      {/* ── Latest version block ────────────────────────────────────────── */}
      {latestVersion ? (
        <div className="draft-summary__version">
          <h3 className="gpt1-summary__label">
            Latest Version — v{latestVersion.version_number}
          </h3>

          {/* Version status + timestamp */}
          <div className="draft-summary__version-meta">
            <span className={`detail-badge detail-badge--version-${latestVersion.version_status}`}>
              {latestVersion.version_status}
            </span>
            <span className="gpt1-summary__date">{formatDateTime(latestVersion.created_at)}</span>
          </div>

          {/* Version fields that differ from the draft — show only deltas */}
          {(() => {
            const titleDiff = latestVersion.title !== draft.title
            const slugDiff  = latestVersion.slug  !== draft.slug
            const excerptDiff = latestVersion.excerpt && latestVersion.excerpt !== draft.excerpt
            const seoTitleDiff = latestVersion.seo_title && latestVersion.seo_title !== draft.seo_title
            const seoDescDiff  = latestVersion.seo_description && latestVersion.seo_description !== draft.seo_description
            const hasDiff = titleDiff || slugDiff || excerptDiff || seoTitleDiff || seoDescDiff
            if (!hasDiff) return null
            return (
              <dl className="detail-dl detail-dl--compact">
                {titleDiff && (
                  <div className="detail-dl__row">
                    <dt>Headline</dt>
                    <dd className="draft-summary__headline">{latestVersion.title}</dd>
                  </div>
                )}
                {slugDiff && (
                  <div className="detail-dl__row">
                    <dt>Slug</dt>
                    <dd><code className="detail-code">{latestVersion.slug}</code></dd>
                  </div>
                )}
                {excerptDiff && (
                  <div className="detail-dl__row">
                    <dt>Excerpt</dt>
                    <dd className="draft-summary__excerpt">{latestVersion.excerpt}</dd>
                  </div>
                )}
                {seoTitleDiff && (
                  <div className="detail-dl__row">
                    <dt>SEO Title</dt>
                    <dd>{latestVersion.seo_title}</dd>
                  </div>
                )}
                {seoDescDiff && (
                  <div className="detail-dl__row">
                    <dt>Meta Desc</dt>
                    <dd>{latestVersion.seo_description}</dd>
                  </div>
                )}
              </dl>
            )
          })()}

          {/* Version body structure */}
          <div className="draft-summary__structure" style={{ marginTop: '0.4rem' }}>
            {latestVersion.body_block_count !== null ? (
              <span className="draft-summary__struct-pill">
                {latestVersion.body_block_count} block{latestVersion.body_block_count !== 1 ? 's' : ''}
              </span>
            ) : (
              <span className="draft-summary__struct-pill draft-summary__struct-pill--unknown">
                Body structure: unrecognised shape
              </span>
            )}
            {latestVersion.has_featured_image_plan && (
              <span className="draft-summary__struct-pill draft-summary__struct-pill--image">
                Featured image plan ✓
              </span>
            )}
          </div>

          {latestVersion.version_notes && (
            <p className="gpt1-summary__text gpt1-summary__text--muted draft-summary__version-notes">
              {latestVersion.version_notes}
            </p>
          )}

          {/* Secondary proofread shortcut — version-level quick jump */}
          <div className="draft-summary__version-actions">
            <Link
              href={`/admin/content-requests/${contentRequestId}/proofread`}
              className="detail-proofread-link detail-proofread-link--small"
            >
              Edit this version →
            </Link>
          </div>
        </div>
      ) : (
        /* Draft exists but no version record yet — explicit labeled empty state */
        <div className="draft-summary__no-version">
          <span className="draft-summary__no-version-icon" aria-hidden="true">⚠</span>
          <p className="draft-summary__no-version-text">
            Draft saved but no version record found. The GPT 2 pipeline may have
            completed partially — check the database or re-run GPT 2.
          </p>
        </div>
      )}
    </div>
  )
}

// ─── Error screen ─────────────────────────────────────────────────────────────

function AdminError({ title, message }: { title: string; message: string }) {
  return (
    <div className="admin-screen-error">
      <h2>{title}</h2>
      <p>{message}</p>
      <Link href="/admin/content-requests" className="admin-screen-error__back">
        ← Back to queue
      </Link>
    </div>
  )
}

// ─── Styles ───────────────────────────────────────────────────────────────────

const STYLES = `
  /* ── Breadcrumb ─────────────────────────────────────────────────────────── */
  .detail-breadcrumb { margin-bottom: 1rem; }
  .detail-breadcrumb__link {
    font-size: 0.85rem;
    color: var(--shelly-color-accent, #0066cc);
    text-decoration: none;
  }
  .detail-breadcrumb__link:hover { text-decoration: underline; }

  /* ── Page header ────────────────────────────────────────────────────────── */
  .detail-header {
    margin-bottom: 1.75rem;
    padding-bottom: 1rem;
    border-bottom: 2px solid var(--shelly-color-border, #e0e0e0);
  }
  .detail-header__main {
    display: flex;
    align-items: flex-start;
    gap: 1rem;
    flex-wrap: wrap;
    margin-bottom: 0.4rem;
  }
  .detail-title {
    margin: 0;
    font-size: 1.5rem;
    font-weight: 700;
    color: var(--shelly-color-primary, #1a1a2e);
    flex: 1 1 auto;
  }
  .detail-header__badges {
    display: flex;
    gap: 0.4rem;
    flex-wrap: wrap;
    align-items: center;
    padding-top: 0.3rem;
  }
  .detail-header__meta {
    margin: 0;
    font-size: 0.8rem;
    color: #888;
  }

  /* ── Sections ───────────────────────────────────────────────────────────── */
  .detail-section {
    margin-bottom: 2rem;
    padding: 1.25rem 1.5rem;
    background: #fff;
    border: 1px solid var(--shelly-color-border, #e0e0e0);
    border-radius: 8px;
  }
  .detail-section--placeholder {
    background: var(--shelly-color-surface, #f5f5f5);
    border-style: dashed;
  }
  .detail-section__heading {
    margin: 0 0 1rem;
    font-size: 1rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    color: #555;
    padding-bottom: 0.5rem;
    border-bottom: 1px solid var(--shelly-color-border, #e0e0e0);
  }
  .detail-section--placeholder .detail-section__heading {
    color: #aaa;
  }

  /* ── Definition list ────────────────────────────────────────────────────── */
  .detail-dl {
    display: grid;
    grid-template-columns: max-content 1fr;
    gap: 0.4rem 1.5rem;
    margin: 0;
  }
  .detail-dl--compact { margin-top: 0.75rem; }
  .detail-dl__row { display: contents; }
  .detail-dl dt {
    font-size: 0.78rem;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    color: #888;
    padding-top: 0.1rem;
    white-space: nowrap;
  }
  .detail-dl dd {
    margin: 0;
    font-size: 0.875rem;
    color: var(--shelly-color-text, #2d2d2d);
    line-height: 1.5;
  }
  .detail-dl__notes {
    white-space: pre-wrap;
    color: #555;
  }

  /* ── Code span ──────────────────────────────────────────────────────────── */
  .detail-code {
    font-family: var(--shelly-font-mono, monospace);
    font-size: 0.78rem;
    background: var(--shelly-color-surface, #f5f5f5);
    padding: 0.1rem 0.35rem;
    border-radius: 3px;
    color: #555;
  }

  /* ── Badges ─────────────────────────────────────────────────────────────── */
  .detail-badge {
    display: inline-block;
    padding: 0.15rem 0.5rem;
    border-radius: 3px;
    font-size: 0.72rem;
    font-weight: 700;
    white-space: nowrap;
    text-transform: capitalize;
  }

  .detail-badge--priority-low     { background: #e8f5e9; color: #2e7d32; }
  .detail-badge--priority-normal  { background: #e3f2fd; color: #1565c0; }
  .detail-badge--priority-high    { background: #fff3e0; color: #e65100; }
  .detail-badge--priority-urgent  { background: #fce4ec; color: #880e4f; }

  .detail-badge--status-draft     { background: #fafafa; color: #555; border: 1px solid #ddd; }
  .detail-badge--status-submitted { background: #e3f2fd; color: #1565c0; }
  .detail-badge--status-in_review { background: #fff3e0; color: #e65100; }
  .detail-badge--status-approved  { background: #e8f5e9; color: #2e7d32; }
  .detail-badge--status-rejected  { background: #fce4ec; color: #880e4f; }
  .detail-badge--status-cancelled { background: #f3e5f5; color: #6a1b9a; }

  .detail-badge--pipeline         { background: #f0f4ff; color: #1a1a2e; border: 1px solid #c0cbf0; }

  .detail-badge--brief-ready      { background: #e8f5e9; color: #2e7d32; }
  .detail-badge--brief-draft      { background: #fff8e1; color: #795548; }

  .detail-badge--target-pending     { background: #fafafa; color: #555; border: 1px solid #ddd; }
  .detail-badge--target-in_progress { background: #fff3e0; color: #e65100; }
  .detail-badge--target-complete    { background: #e8f5e9; color: #2e7d32; }
  .detail-badge--target-skipped     { background: #f3e5f5; color: #6a1b9a; }

  .detail-badge--claim-verified   { background: #e8f5e9; color: #2e7d32; }
  .detail-badge--claim-unverified { background: #fff8e1; color: #795548; }
  .detail-badge--claim-disputed   { background: #fce4ec; color: #880e4f; }
  .detail-badge--claim-excluded   { background: #f5f5f5; color: #888; }

  /* draft_status badges */
  .detail-badge--draft-ai_draft   { background: #e3f2fd; color: #1565c0; }
  .detail-badge--draft-in_review  { background: #fff3e0; color: #e65100; }
  .detail-badge--draft-approved   { background: #e8f5e9; color: #2e7d32; }
  .detail-badge--draft-rejected   { background: #fce4ec; color: #880e4f; }
  .detail-badge--draft-published  { background: #e0f7fa; color: #006064; }

  /* version_status badges */
  .detail-badge--version-draft    { background: #fafafa; color: #555; border: 1px solid #ddd; }
  .detail-badge--version-current  { background: #e8f5e9; color: #2e7d32; }
  .detail-badge--version-archived { background: #f5f5f5; color: #888; }

  /* ── Target sites ───────────────────────────────────────────────────────── */
  .detail-targets { display: flex; flex-direction: column; gap: 0.5rem; }
  .detail-target-card {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    padding: 0.5rem 0.75rem;
    background: var(--shelly-color-surface, #f5f5f5);
    border-radius: 6px;
    font-size: 0.85rem;
  }
  .detail-target-card__name { font-weight: 600; color: var(--shelly-color-primary, #1a1a2e); }
  .detail-target-card__locale {
    font-size: 0.75rem;
    color: #888;
    font-family: var(--shelly-font-mono, monospace);
  }
  /* ── GPT 2 panel ──────────────────────────────────────────────────────────── */
  .gpt2-panel { display: flex; flex-direction: column; gap: 0.75rem; }

  .gpt2-panel__empty-state {
    display: flex;
    align-items: flex-start;
    gap: 0.75rem;
    padding: 0.9rem 1rem;
    background: var(--shelly-color-surface, #f5f5f5);
    border-radius: 6px;
    border: 1px dashed #d0d0d0;
  }
  .gpt2-panel__empty-state--inline {
    padding: 0.5rem 0.75rem;
    border: none;
    background: transparent;
  }
  .gpt2-panel__empty-icon {
    flex-shrink: 0;
    font-size: 1.1rem;
    color: #bbb;
    line-height: 1;
    margin-top: 0.1rem;
  }
  .gpt2-panel__empty-title {
    margin: 0 0 0.2rem;
    font-size: 0.875rem;
    font-weight: 600;
    color: var(--shelly-color-primary, #1a1a2e);
  }
  .gpt2-panel__empty-hint {
    margin: 0;
    font-size: 0.8rem;
    color: #666;
    line-height: 1.5;
  }

  .gpt2-panel__divider {
    border: none;
    border-top: 1px solid var(--shelly-color-border, #e0e0e0);
    margin: 0;
  }

  .gpt2-panel__proofread-row {
    border-top: 1px solid var(--shelly-color-border, #e0e0e0);
    padding-top: 0.75rem;
    margin-top: 0.25rem;
  }

  .gpt2-panel__handoff {
    display: flex;
    align-items: center;
    gap: 0.6rem;
    flex-wrap: wrap;
    font-size: 0.85rem;
  }
  .gpt2-panel__handoff-label {
    font-size: 0.75rem;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    color: #888;
    white-space: nowrap;
  }

  /* ── Draft & Version summary ──────────────────────────────────────────────── */
  .draft-summary { display: flex; flex-direction: column; gap: 0.9rem; }
  .draft-summary__meta {
    display: flex;
    align-items: center;
    gap: 0.6rem;
    flex-wrap: wrap;
  }
  .draft-summary__core-dl { margin-top: 0.5rem; }
  .draft-summary__headline {
    font-weight: 600;
    font-size: 0.9rem;
    color: var(--shelly-color-primary, #1a1a2e);
  }
  .draft-summary__excerpt {
    font-size: 0.85rem;
    color: #555;
    line-height: 1.5;
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 3;
    overflow: hidden;
  }
  .draft-summary__seo { display: flex; flex-direction: column; gap: 0.3rem; }
  .draft-summary__keywords {
    font-size: 0.85rem;
    color: #555;
    word-break: break-word;
  }
  .draft-summary__structure {
    display: flex;
    gap: 0.4rem;
    flex-wrap: wrap;
    align-items: center;
  }
  .draft-summary__struct-pill {
    display: inline-block;
    padding: 0.15rem 0.5rem;
    border-radius: 3px;
    font-size: 0.72rem;
    font-weight: 600;
    background: #e3f2fd;
    color: #1565c0;
  }
  .draft-summary__struct-pill--unknown {
    background: #f5f5f5;
    color: #888;
  }
  .draft-summary__struct-pill--image {
    background: #e8f5e9;
    color: #2e7d32;
  }
  .draft-summary__version {
    padding: 0.9rem 1rem;
    background: var(--shelly-color-surface, #f5f5f5);
    border-radius: 6px;
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }
  .draft-summary__version-meta {
    display: flex;
    align-items: center;
    gap: 0.6rem;
    flex-wrap: wrap;
  }
  .draft-summary__version-notes {
    margin-top: 0.2rem;
  }
  .draft-summary__version-actions {
    margin-top: 0.4rem;
  }

  /* Empty state when draft exists but version record is missing */
  .draft-summary__no-version {
    display: flex;
    align-items: flex-start;
    gap: 0.5rem;
    padding: 0.65rem 0.85rem;
    background: #fff8e1;
    border: 1px solid #ffe082;
    border-radius: 5px;
  }
  .draft-summary__no-version-icon {
    flex-shrink: 0;
    font-size: 0.9rem;
    color: #f9a825;
    line-height: 1.4;
  }
  .draft-summary__no-version-text {
    margin: 0;
    font-size: 0.8rem;
    color: #7c5e00;
    line-height: 1.5;
  }
  /* ── GPT 1 summary ──────────────────────────────────────────────────────── */
  .gpt1-summary { display: flex; flex-direction: column; gap: 1rem; }

  .gpt1-summary__meta {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    flex-wrap: wrap;
  }
  .gpt1-summary__meta--sub { margin-top: 0.25rem; }

  .gpt1-summary__counts {
    font-size: 0.8rem;
    color: #666;
  }
  .gpt1-summary__date {
    font-size: 0.75rem;
    color: #aaa;
    margin-left: auto;
  }

  .gpt1-summary__label {
    margin: 0 0 0.35rem;
    font-size: 0.75rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    color: #888;
  }
  .gpt1-summary__sublabel {
    margin: 0.5rem 0 0.2rem;
    font-size: 0.72rem;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    color: #aaa;
  }

  .gpt1-summary__field { display: flex; flex-direction: column; }

  .gpt1-summary__text {
    margin: 0;
    font-size: 0.875rem;
    line-height: 1.6;
    color: var(--shelly-color-text, #2d2d2d);
    white-space: pre-wrap;
  }
  .gpt1-summary__text--muted { color: #666; }

  .gpt1-summary__claim-pills { display: flex; gap: 0.4rem; flex-wrap: wrap; margin-top: 0.3rem; }

  .gpt1-summary__handoff {
    padding: 0.9rem 1rem;
    background: var(--shelly-color-surface, #f5f5f5);
    border-radius: 6px;
    display: flex;
    flex-direction: column;
    gap: 0.4rem;
  }

  .gpt1-summary__label-count {
    display: inline-block;
    margin-left: 0.4rem;
    background: #e3f2fd;
    color: #1565c0;
    font-size: 0.68rem;
    font-weight: 700;
    border-radius: 10px;
    padding: 0 0.4rem;
    vertical-align: middle;
  }

  .gpt1-summary__sources-section,
  .gpt1-summary__claims { display: flex; flex-direction: column; gap: 0.35rem; }

  /* ── Sources list ───────────────────────────────────────────────────────── */
  .gpt1-source-list {
    margin: 0;
    padding: 0;
    list-style: none;
    display: flex;
    flex-direction: column;
    gap: 0.4rem;
  }
  .gpt1-source-list__more {
    font-size: 0.75rem;
    color: #aaa;
    font-style: italic;
    padding: 0.1rem 0;
  }
  .gpt1-source-item {
    padding: 0.5rem 0.75rem;
    background: var(--shelly-color-surface, #f5f5f5);
    border-radius: 5px;
    display: flex;
    flex-direction: column;
    gap: 0.2rem;
  }
  .gpt1-source-item__title {
    font-size: 0.875rem;
    font-weight: 600;
    color: var(--shelly-color-accent, #0066cc);
    text-decoration: none;
    word-break: break-word;
  }
  .gpt1-source-item__title:hover { text-decoration: underline; }
  .gpt1-source-item__title--no-link {
    color: var(--shelly-color-text, #2d2d2d);
  }
  .gpt1-source-item__meta {
    display: flex;
    gap: 0.35rem;
    flex-wrap: wrap;
    align-items: center;
  }
  .gpt1-source-item__domain,
  .gpt1-source-item__publisher {
    font-size: 0.72rem;
    color: #888;
  }
  .gpt1-source-item__type {
    font-size: 0.68rem;
    font-weight: 600;
    padding: 0.1rem 0.35rem;
    border-radius: 3px;
    background: #e3f2fd;
    color: #1565c0;
    text-transform: capitalize;
  }
  .gpt1-source-item__cred {
    font-size: 0.68rem;
    font-weight: 700;
    padding: 0.1rem 0.35rem;
    border-radius: 3px;
    text-transform: capitalize;
  }
  .gpt1-source-item__cred--verified     { background: #e8f5e9; color: #2e7d32; }
  .gpt1-source-item__cred--unverified   { background: #fff8e1; color: #795548; }
  .gpt1-source-item__cred--disputed     { background: #fce4ec; color: #880e4f; }
  .gpt1-source-item__cred--excluded     { background: #f5f5f5; color: #888; }
  .gpt1-source-item__cred--credible     { background: #e8f5e9; color: #2e7d32; }
  .gpt1-source-item__cred--questionable { background: #fff3e0; color: #e65100; }

  /* ── Claims list ────────────────────────────────────────────────────────── */
  .gpt1-claim-list {
    margin: 0.3rem 0 0;
    padding: 0 0 0 1.1rem;
    display: flex;
    flex-direction: column;
    gap: 0.4rem;
  }
  .gpt1-claim-list__more {
    font-size: 0.75rem;
    color: #aaa;
    font-style: italic;
    list-style: none;
    padding: 0.1rem 0;
  }
  .gpt1-claim-item {
    display: flex;
    align-items: baseline;
    gap: 0.45rem;
    flex-wrap: wrap;
    font-size: 0.875rem;
    line-height: 1.55;
  }
  .gpt1-claim-item__badge {
    flex-shrink: 0;
    font-size: 0.65rem;
    font-weight: 700;
    padding: 0.1rem 0.35rem;
    border-radius: 3px;
    text-transform: capitalize;
  }
  .gpt1-claim-item__badge--verified     { background: #e8f5e9; color: #2e7d32; }
  .gpt1-claim-item__badge--unverified   { background: #fff8e1; color: #795548; }
  .gpt1-claim-item__badge--disputed     { background: #fce4ec; color: #880e4f; }
  .gpt1-claim-item__badge--excluded     { background: #f5f5f5; color: #888; }
  .gpt1-claim-item__text {
    color: var(--shelly-color-text, #2d2d2d);
    flex: 1 1 200px;
  }
  .gpt1-claim-item__type {
    flex-shrink: 0;
    font-size: 0.68rem;
    color: #aaa;
    font-style: italic;
  }

  /* ── Action row ─────────────────────────────────────────────────────────── */
  .detail-action-row {
    display: flex;
    align-items: center;
    gap: 1rem;
    margin-top: 1.25rem;
    padding-top: 1rem;
    border-top: 1px solid var(--shelly-color-border, #e0e0e0);
    flex-wrap: wrap;
  }
  .detail-action-row__hint {
    margin: 0;
    font-size: 0.75rem;
    color: #999;
    font-style: italic;
  }

  /* ── Generic action button (link-styled) ─────────────────────────────────── */
  .detail-action-btn {
    display: inline-flex;
    align-items: center;
    padding: 0.45rem 0.9rem;
    border-radius: 5px;
    font-size: 0.85rem;
    font-weight: 600;
    text-decoration: none;
    transition: opacity 0.15s;
    white-space: nowrap;
  }
  .detail-action-btn--secondary {
    background: var(--shelly-color-surface, #f0f0f0);
    color: var(--shelly-color-primary, #1a1a2e);
    border: 1px solid var(--shelly-color-border, #ccc);
  }
  .detail-action-btn--secondary:hover { opacity: 0.8; }

  /* ── Proofread link ─────────────────────────────────────────────────────── */
  .detail-proofread-link {
    display: inline-flex;
    align-items: center;
    padding: 0.45rem 0.9rem;
    border-radius: 5px;
    background: var(--shelly-color-primary, #1a1a2e);
    color: #fff;
    font-size: 0.85rem;
    font-weight: 600;
    text-decoration: none;
    transition: opacity 0.15s;
  }
  .detail-proofread-link:hover { opacity: 0.85; }
  .detail-proofread-link--small {
    background: transparent;
    color: var(--shelly-color-accent, #0066cc);
    border: 1px solid var(--shelly-color-accent, #0066cc);
    padding: 0.3rem 0.65rem;
    font-size: 0.78rem;
  }
  .detail-proofread-link--small:hover { background: rgba(0,102,204,0.06); opacity: 1; }

  /* ── Empty / placeholder ────────────────────────────────────────────────── */
  .detail-empty {
    margin: 0;
    font-size: 0.875rem;
    color: #888;
  }

  /* ── Error screen ───────────────────────────────────────────────────────── */
  .admin-screen-error {
    padding: 2rem;
    text-align: center;
    border-radius: 8px;
    background: var(--shelly-color-surface, #f5f5f5);
  }
  .admin-screen-error h2 { margin: 0 0 0.5rem; }
  .admin-screen-error p  { margin: 0 0 1rem; font-size: 0.9rem; color: #666; }
  .admin-screen-error__back {
    font-size: 0.85rem;
    color: var(--shelly-color-accent, #0066cc);
    text-decoration: none;
  }
  .admin-screen-error__back:hover { text-decoration: underline; }
`
