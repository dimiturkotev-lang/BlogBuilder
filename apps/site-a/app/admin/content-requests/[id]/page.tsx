/**
 * app/admin/content-requests/[id]/page.tsx
 *
 * Admin вЂ” Content Request Workflow Dashboard
 *
 * React Server Component. Compact workflow hub for a single content request.
 * Full GPT content details live in dedicated review pages вЂ” this page shows
 * status, key stats, and primary action buttons only.
 *
 * SECTION STRUCTURE:
 *   В§ 1  Request details
 *   В§ 2  Target sites
 *   В§ 3  GPT 1 вЂ” Research & Brief     (compact card в†’ /[id]/brief)
 *   В§ 4  GPT 2 вЂ” Article Draft        (compact card в†’ /article-versions/[vid]/proofread)
 *   В§ 6  Approval & Editorial History в†ђ TODO: later Phase 6 step
 *
 * LAYOUT ASSIGNMENT ATTACHMENT POINT (Phase 7):
 *   Each target site card in В§ 2 will gain an "Assign Layout" action linking to
 *   /admin/content-requests/[id]/layout?target=[target_id] when that page is
 *   built. layout_key and slot assignments are stored in content_request_targets
 *   and layout_slot_assignments tables.
 *
 * ASSET / IMAGE SLOT ATTACHMENT POINT:
 *   Image slot assignments are reviewed and edited on the GPT 2 review page
 *   (/admin/article-versions/[versionId]/proofread) in a dedicated В§C panel.
 *   The card in В§ 4 shows only whether a featured_image_plan is present.
 */

import Link from 'next/link'
import { redirect } from 'next/navigation'
import { requireAdminSession, AdminAuthError } from '@/lib/admin/require-admin-session'
import { fetchRequestDetail } from '@/lib/admin/request-detail'
import type {
  ContentRequestDetail,
  BriefDetail,
  HandoffDetail,
  DraftDetail,
  VersionDetail,
} from '@/lib/admin/request-detail'
import { RunGpt1Button } from '../_components/RunGpt1Button'
import { RunGpt2Button } from '../_components/RunGpt2Button'
import {
  EditorialWorkflowHeader,
  type EditorialWorkflowNextAction,
  type EditorialWorkflowStep,
} from '../../_components/EditorialWorkflowHeader'
import { AdminPageHeader, type AdminPageHeaderAction } from '../../_components/AdminPageHeader'

// в”Ђв”Ђв”Ђ Route config в”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђ

export const dynamic = 'force-dynamic'

// в”Ђв”Ђв”Ђ Formatting helpers в”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђ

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

function getCurrentStep(detail: ContentRequestDetail): EditorialWorkflowStep {
  if (!detail.brief || detail.brief.brief_status !== 'ready' || !detail.handoff) {
    return 'GPT1 Brief'
  }
  if (!detail.draft) return 'GPT2 Draft'
  if (!detail.latestVersion) return 'Layout & Assets'

  const approvalStatus = detail.latestVersion.final_approval_status
  const publishStatus = detail.latestVersion.publish_job_status
  if (publishStatus === 'completed') return 'Publish'
  if (approvalStatus === 'approved') return 'Publish'
  if (approvalStatus) return 'Approval'

  return 'Layout & Assets'
}

function getCompletionByStep(detail: ContentRequestDetail): Partial<Record<EditorialWorkflowStep, boolean>> {
  const gpt1Ready = Boolean(detail.brief && detail.brief.brief_status === 'ready' && detail.handoff)
  const hasDraft = Boolean(detail.draft)
  const hasVersion = Boolean(detail.latestVersion)
  const hasApproval = Boolean(detail.latestVersion?.final_approval_status)
  const approvalComplete = detail.latestVersion?.final_approval_status === 'approved'

  return {
    Request: true,
    'GPT1 Brief': gpt1Ready,
    'GPT2 Draft': hasDraft,
    'Layout & Assets': hasVersion,
    Preview: hasApproval,
    Approval: approvalComplete,
    Publish: detail.latestVersion?.publish_job_status === 'completed',
  }
}

function getNextAction(detail: ContentRequestDetail): EditorialWorkflowNextAction {
  const gpt1Ready = Boolean(detail.brief && detail.brief.brief_status === 'ready' && detail.handoff)

  if (!detail.brief) {
    return {
      label: 'Run GPT1 Brief generation',
      actionTarget: 'Use the "Run GPT1" button in the GPT 1 section below.',
    }
  }

  if (!gpt1Ready) {
    return {
      label: 'Review and finalize GPT1 brief',
      href: `/admin/content-requests/${detail.id}/brief`,
    }
  }

  if (!detail.draft) {
    return {
      label: 'Run GPT2 Draft generation',
      actionTarget: 'Use the "Run GPT2" button in the GPT 2 section below.',
    }
  }

  if (!detail.latestVersion) {
    return {
      label: 'Open latest draft review',
      href: `/admin/content-requests/${detail.id}/proofread`,
    }
  }

  if (!detail.latestVersion.final_approval_status) {
    return {
      label: 'Assign layout and assets',
      href: `/admin/article-versions/${detail.latestVersion.id}/layout-assets`,
    }
  }

  if (detail.latestVersion.final_approval_status !== 'approved') {
    return {
      label: 'Open final preview for approval',
      href: `/admin/article-versions/${detail.latestVersion.id}/preview`,
    }
  }

  if (detail.latestVersion.publish_job_status !== 'completed') {
    return {
      label: 'Queue or monitor publish job',
      href: '/admin/publish-jobs/validation',
    }
  }

  return {
    label: 'Review publish job history',
    href: '/admin/publish-jobs',
  }
}

// в”Ђв”Ђв”Ђ Page в”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђ

interface PageProps {
  params: Promise<{ id: string }>
}

export default async function ContentRequestDetailPage({ params }: PageProps) {
  const { id } = await params

  // в”Ђв”Ђ 1. Auth в”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђ
  try {
    await requireAdminSession()
  } catch (err) {
    if (err instanceof AdminAuthError) redirect('/admin/sign-in')
    throw err
  }

  // в”Ђв”Ђ 2. Data в”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђ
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
  const currentWorkflowStep = getCurrentStep(detail)
  const completionByStep = getCompletionByStep(detail)
  const nextAction = getNextAction(detail)
  const primaryHeaderAction: AdminPageHeaderAction = 'href' in nextAction
    ? { label: nextAction.label, href: nextAction.href }
    : { label: nextAction.label, actionTarget: nextAction.actionTarget, tone: 'ghost' }

  return (
    <>
      <AdminPageHeader
        title={detail.title}
        description={`Created ${formatDate(detail.created_at)} · Updated ${formatDate(detail.updated_at)}`}
        breadcrumbs={[
          { label: 'Admin', href: '/admin' },
          { label: 'Content Requests', href: '/admin/content-requests' },
          { label: detail.title, href: `/admin/content-requests/${detail.id}` },
          { label: 'Overview' },
        ]}
        primaryAction={primaryHeaderAction}
        statusChips={[
          { label: `Priority: ${PRIORITY_LABELS[detail.priority]}`, tone: 'info' },
          { label: `Status: ${STATUS_LABELS[detail.status]}`, tone: 'info' },
          { label: pipelineStage(detail.brief, detail.handoff), tone: 'warning' },
        ]}
      />

      <EditorialWorkflowHeader
        currentStep={currentWorkflowStep}
        completionByStep={completionByStep}
        nextAction={nextAction}
        metaChips={[
          { label: `Request: ${STATUS_LABELS[detail.status]}`, tone: 'info' },
          detail.brief
            ? { label: `Brief: ${detail.brief.brief_status}`, tone: 'success' }
            : { label: 'Brief: not started', tone: 'warning' },
          detail.draft
            ? { label: `Draft: ${detail.draft.draft_status.replace('_', ' ')}`, tone: 'info' }
            : { label: 'Draft: not started', tone: 'warning' },
        ]}
      />

      {/* в•ђв•ђ В§ 1: REQUEST DETAILS в•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђ */}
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

      {/* в•ђв•ђ В§ 2: TARGET SITES в•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђ */}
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

      {/* в•ђв•ђ В§ 3: GPT 1 вЂ” RESEARCH & BRIEF в•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђ
          Compact status card. Full brief text, sources, claims, and handoff
          details are shown on the dedicated review page at /[id]/brief. */}
      <section className="detail-section">
        <h2 className="detail-section__heading">GPT 1 вЂ” Research &amp; Brief</h2>
        <Gpt1Card
          brief={detail.brief}
          handoff={detail.handoff}
          contentRequestId={detail.id}
        />
      </section>

      {/* в•ђв•ђ В§ 4: GPT 2 вЂ” ARTICLE DRAFT в•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђ
          Compact status card. Full draft content, SEO fields, body structure,
          and version diff are shown on the dedicated review page at
          /admin/article-versions/[versionId]/proofread.

          ASSET / IMAGE SLOT ATTACHMENT POINT:
          The featured_image_plan field and image slot assignments are reviewed
          and edited on the GPT 2 review page (В§C panel). The card here shows
          only whether a featured_image_plan is present as a quick signal. */}
      <section className="detail-section">
        <h2 className="detail-section__heading">GPT 2 вЂ” Article Draft</h2>
        <Gpt2Card
          handoff={detail.handoff}
          draft={detail.draft}
          latestVersion={detail.latestVersion}
          contentRequestId={detail.id}
        />
      </section>

      {/* в•ђв•ђ В§ 6: APPROVAL & EDITORIAL HISTORY (placeholder) в•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђ
          Phase 6: wire up approval_logs and editorial action functions here.
          Sits below the draft summary so editors can act after reviewing. */}
      <section className="detail-section detail-section--placeholder">
        <h2 className="detail-section__heading">Approval &amp; Editorial History</h2>
        <p className="detail-empty">Approval workflow coming in a later Phase 6 step.</p>
      </section>

      {/* в•ђв•ђ Scoped styles в•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђв•ђ */}
      <style>{STYLES}</style>
    </>
  )
}

// в”Ђв”Ђв”Ђ GPT 1 Compact Card в”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђ

/**
 * Compact status card for the GPT 1 research & brief pipeline stage.
 * Shows: brief status, generation date, source & claim counts, handoff status.
 * Full detail lives at /admin/content-requests/[id]/brief.
 */
function Gpt1Card({
  brief,
  handoff,
  contentRequestId,
}: {
  brief: BriefDetail | null
  handoff: HandoffDetail | null
  contentRequestId: string
}) {
  if (!brief) {
    return (
      <>
        <p className="detail-empty">
          GPT 1 has not been run for this request yet. Use the button below to start.
        </p>
        <div className="detail-action-row">
          <RunGpt1Button contentRequestId={contentRequestId} pipelineStage="no_brief" />
        </div>
      </>
    )
  }

  const totalClaims = brief.claim_counts.reduce((n, c) => n + c.count, 0)

  return (
    <>
      {/* Stat row */}
      <div className="wf-stat-row">
        <div className="wf-stat">
          <span className="wf-stat__label">Status</span>
          <span className={`detail-badge detail-badge--brief-${brief.brief_status}`}>
            {brief.brief_status}
          </span>
        </div>
        <div className="wf-stat">
          <span className="wf-stat__label">Generated</span>
          <span className="wf-stat__value">{formatDateTime(brief.created_at)}</span>
        </div>
        <div className="wf-stat">
          <span className="wf-stat__label">Sources</span>
          <span className="wf-stat__value wf-stat__value--num">{brief.source_count}</span>
        </div>
        <div className="wf-stat">
          <span className="wf-stat__label">Claims</span>
          <span className="wf-stat__value wf-stat__value--num">{totalClaims}</span>
        </div>
        {handoff && (
          <div className="wf-stat">
            <span className="wf-stat__label">Handoff</span>
            <span className={`detail-badge detail-badge--brief-${handoff.handoff_status}`}>
              {handoff.handoff_status}
            </span>
          </div>
        )}
      </div>

      {/* Claim verification breakdown pills */}
      {brief.claim_counts.length > 0 && (
        <div className="wf-pills">
          {brief.claim_counts.map((c) => (
            <span
              key={c.verification_status}
              className={`detail-badge detail-badge--claim-${c.verification_status}`}
            >
              {VERIFICATION_LABELS[c.verification_status] ?? c.verification_status}: {c.count}
            </span>
          ))}
        </div>
      )}

      {/* Actions */}
      <div className="detail-action-row">
        {/* Primary: open the dedicated GPT 1 review/edit page */}
        <Link
          href={`/admin/content-requests/${contentRequestId}/brief`}
          className="detail-proofread-link"
        >
          Review GPT 1 brief
        </Link>

        {/* Secondary: re-run GPT 1 */}
        <RunGpt1Button
          contentRequestId={contentRequestId}
          pipelineStage={brief.brief_status === 'ready' ? 'brief_ready' : 'brief_draft'}
        />

        <p className="detail-action-row__hint">
          Re-running will overwrite the existing brief, sources, claims, and handoff.
        </p>
      </div>
    </>
  )
}

// в”Ђв”Ђв”Ђ GPT 2 Compact Card в”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђ

/**
 * Compact status card for the GPT 2 article draft pipeline stage.
 * Three states:
 *   A) No writer handoff вЂ” prompt to run GPT 1 first.
 *   B) Handoff ready, no draft вЂ” show handoff status + GPT 2 trigger.
 *   C) Draft (and optionally version) exists вЂ” stat row + primary review link.
 *
 * Full draft detail lives at /admin/article-versions/[versionId]/proofread.
 */
function Gpt2Card({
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
  // в”Ђв”Ђ State A: no handoff yet в”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђ
  if (!handoff) {
    return (
      <p className="detail-empty">
        GPT 1 must produce a writer handoff before GPT 2 can be triggered.
        Complete the <strong>GPT 1 вЂ” Research &amp; Brief</strong> step above first.
      </p>
    )
  }

  // в”Ђв”Ђ State B: handoff ready, GPT 2 not run в”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђ
  if (!draft) {
    return (
      <>
        <div className="wf-stat-row">
          <div className="wf-stat">
            <span className="wf-stat__label">Handoff</span>
            <span className={`detail-badge detail-badge--brief-${handoff.handoff_status}`}>
              {handoff.handoff_status}
            </span>
          </div>
          <div className="wf-stat">
            <span className="wf-stat__label">Handoff date</span>
            <span className="wf-stat__value">{formatDateTime(handoff.created_at)}</span>
          </div>
        </div>
        <p className="detail-empty" style={{ marginTop: '0.75rem' }}>
          GPT 2 has not been run yet for this request.
        </p>
        <div className="detail-action-row">
          <RunGpt2Button
            writerHandoffId={handoff.id}
            hasExistingDraft={false}
            contentRequestId={contentRequestId}
          />
        </div>
      </>
    )
  }

  // в”Ђв”Ђ State C: draft (and optionally version) exists в”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђ
  const reviewHref = latestVersion
    ? `/admin/article-versions/${latestVersion.id}/proofread`
    : `/admin/content-requests/${contentRequestId}/proofread`

  const blockCount = latestVersion?.body_block_count ?? draft.body_block_count
  const hasImagePlan = latestVersion?.has_featured_image_plan ?? draft.has_featured_image_plan

  return (
    <>
      {/* Draft stat row */}
      <div className="wf-stat-row">
        <div className="wf-stat">
          <span className="wf-stat__label">Draft status</span>
          <span className={`detail-badge detail-badge--draft-${draft.draft_status}`}>
            {draft.draft_status.replace('_', ' ')}
          </span>
        </div>
        {latestVersion && (
          <div className="wf-stat">
            <span className="wf-stat__label">Version</span>
            <span className={`detail-badge detail-badge--version-${latestVersion.version_status}`}>
              v{latestVersion.version_number} В· {latestVersion.version_status}
            </span>
          </div>
        )}
        {latestVersion?.final_approval_status && (
          <div className="wf-stat">
            <span className="wf-stat__label">Final approval</span>
            <span className={`detail-badge detail-badge--approval-${latestVersion.final_approval_status}`}>
              {latestVersion.final_approval_status.replace('_', ' ')}
            </span>
          </div>
        )}
        {latestVersion?.publish_job_status && (
          <div className="wf-stat">
            <span className="wf-stat__label">Publish queue</span>
            <span className={`detail-badge detail-badge--publish-${latestVersion.publish_job_status}`}>
              {latestVersion.publish_job_status}
            </span>
          </div>
        )}
        <div className="wf-stat">
          <span className="wf-stat__label">Created</span>
          <span className="wf-stat__value">{formatDateTime(draft.created_at)}</span>
        </div>
        <div className="wf-stat">
          <span className="wf-stat__label">Handoff</span>
          <span className={`detail-badge detail-badge--brief-${handoff.handoff_status}`}>
            {handoff.handoff_status}
          </span>
        </div>
      </div>

      {/* Body structure + image plan pills */}
      <div className="wf-pills">
        {blockCount !== null ? (
          <span className="wf-pill wf-pill--blocks">
            {blockCount} block{blockCount !== 1 ? 's' : ''}
          </span>
        ) : (
          <span className="wf-pill wf-pill--unknown">Body structure: unrecognised</span>
        )}
        {hasImagePlan && (
          <span className="wf-pill wf-pill--image">Featured image plan вњ“</span>
        )}
        {draft.updated_at !== draft.created_at && (
          <span className="wf-pill wf-pill--muted">
            Updated {formatDateTime(draft.updated_at)}
          </span>
        )}
        {latestVersion?.publish_job_id && (
          <span className="wf-pill wf-pill--queue">
            Queue job: {latestVersion.publish_job_id}
          </span>
        )}
      </div>

      {/* Primary action: open the GPT 2 review page */}
      <div className="detail-action-row">
        <Link href={reviewHref} className="detail-proofread-link">
          Review draft в†’
        </Link>
        {latestVersion && (
          <Link
            href={`/admin/article-versions/${latestVersion.id}/layout-assets`}
            className="detail-action-btn"
          >
            Layout &amp; Assets
          </Link>
        )}
        {latestVersion && (
          <Link
            href={`/admin/article-versions/${latestVersion.id}/preview`}
            className="detail-action-btn"
          >
            Preview
          </Link>
        )}
        <p className="detail-action-row__hint">
          Review draft content, then assign layout and slot assets before preview approval and queueing.
        </p>
      </div>

      {/* Secondary action: re-run GPT 2 */}
      <div className="detail-action-row">
        <RunGpt2Button
          writerHandoffId={handoff.id}
          hasExistingDraft={true}
          contentRequestId={contentRequestId}
        />
        <p className="detail-action-row__hint">
          Re-running creates a new draft version. The previous draft row is preserved.
        </p>
      </div>
    </>
  )
}

// в”Ђв”Ђв”Ђ Error screen в”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђ

function AdminError({ title, message }: { title: string; message: string }) {
  return (
    <div className="admin-screen-error">
      <h2>{title}</h2>
      <p>{message}</p>
      <Link href="/admin/content-requests" className="admin-screen-error__back">
        в†ђ Back to queue
      </Link>
    </div>
  )
}

// в”Ђв”Ђв”Ђ Styles в”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђ

const STYLES = `
  /* в”Ђв”Ђ Breadcrumb в”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђ */
  .detail-breadcrumb { margin-bottom: 1rem; }
  .detail-breadcrumb__link {
    font-size: 0.85rem;
    color: var(--shelly-color-accent, #0066cc);
    text-decoration: none;
  }
  .detail-breadcrumb__link:hover { text-decoration: underline; }

  /* в”Ђв”Ђ Page header в”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђ */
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

  /* в”Ђв”Ђ Sections в”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђ */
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

  /* в”Ђв”Ђ Definition list в”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђ */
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

  /* в”Ђв”Ђ Code span в”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђ */
  .detail-code {
    font-family: var(--shelly-font-mono, monospace);
    font-size: 0.78rem;
    background: var(--shelly-color-surface, #f5f5f5);
    padding: 0.1rem 0.35rem;
    border-radius: 3px;
    color: #555;
  }

  /* в”Ђв”Ђ Badges в”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђ */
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

  .detail-badge--approval-approved           { background: #e8f5e9; color: #2e7d32; }
  .detail-badge--approval-revision_requested { background: #fff3e0; color: #e65100; }
  .detail-badge--approval-rejected           { background: #fce4ec; color: #880e4f; }
  .detail-badge--approval-pending            { background: #e3f2fd; color: #1565c0; }

  .detail-badge--publish-queued    { background: #e3f2fd; color: #1565c0; }
  .detail-badge--publish-running   { background: #fff3e0; color: #e65100; }
  .detail-badge--publish-completed { background: #e8f5e9; color: #2e7d32; }
  .detail-badge--publish-failed    { background: #fce4ec; color: #880e4f; }
  .detail-badge--publish-cancelled { background: #f5f5f5; color: #666; }
  .detail-badge--publish-skipped   { background: #f3e5f5; color: #6a1b9a; }

  /* в”Ђв”Ђ Target sites в”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђ */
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

  /* в”Ђв”Ђ Workflow stat row в”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђ */
  /*
   * Used by Gpt1Card and Gpt2Card to show status/count/date stats in a
   * compact horizontal band before the action buttons.
   */
  .wf-stat-row {
    display: flex;
    flex-wrap: wrap;
    gap: 0.75rem 1.5rem;
    margin-bottom: 0.75rem;
    padding: 0.75rem 1rem;
    background: var(--shelly-color-surface, #f5f5f5);
    border-radius: 6px;
  }
  .wf-stat {
    display: flex;
    flex-direction: column;
    gap: 0.2rem;
  }
  .wf-stat__label {
    font-size: 0.68rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: #999;
  }
  .wf-stat__value {
    font-size: 0.8rem;
    color: var(--shelly-color-primary, #1a1a2e);
  }
  .wf-stat__value--num {
    font-size: 1rem;
    font-weight: 700;
    color: var(--shelly-color-primary, #1a1a2e);
  }

  /* в”Ђв”Ђ Workflow pills в”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђ */
  .wf-pills {
    display: flex;
    flex-wrap: wrap;
    gap: 0.35rem;
    margin-bottom: 0.25rem;
  }
  .wf-pill {
    display: inline-block;
    padding: 0.15rem 0.5rem;
    border-radius: 3px;
    font-size: 0.72rem;
    font-weight: 600;
  }
  .wf-pill--blocks  { background: #e3f2fd; color: #1565c0; }
  .wf-pill--image   { background: #e8f5e9; color: #2e7d32; }
  .wf-pill--unknown { background: #f5f5f5; color: #888; }
  .wf-pill--muted   { background: #f5f5f5; color: #999; font-weight: 400; }
  .wf-pill--queue   { background: #ecf4ff; color: #1a4f8a; }

  /* в”Ђв”Ђ Action row в”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђ */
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

  /* в”Ђв”Ђ Generic action button (link-styled) в”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђ */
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

  /* в”Ђв”Ђ Proofread / review link (primary CTA) в”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђ */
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

  /* в”Ђв”Ђ Empty / placeholder в”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђ */
  .detail-empty {
    margin: 0;
    font-size: 0.875rem;
    color: #888;
  }

  /* в”Ђв”Ђ Error screen в”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђ */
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
