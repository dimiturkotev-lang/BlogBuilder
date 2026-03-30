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
 * WORKFLOW HUB POLISH NOTES (March 2026):
 *   - Top-of-page now prioritizes a workflow dashboard card with stage snapshots
 *     and one clear primary CTA for the current bottleneck.
 *   - Primary controls (GPT1 + GPT2 cards) sit above contextual/supporting data.
 *   - Request context and target metadata remain available, but shifted lower and
 *     toned down to reduce cognitive load during daily orchestration.
 *   - Reuse this pattern on future hub pages: identity/progress first, workflow
 *     actions second, supporting/reference information last.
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
import type { ReactElement, ReactNode } from 'react'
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
import { StatusBadge } from '../../_components/StatusBadge'
import { AdminCard } from '../../_components/AdminCard'
import { PageActionBar, PageActionLink } from '../../_components/PageActionBar'
import { AdminContextSubnav } from '../../_components/AdminContextSubnav'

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
  if (!detail.latestVersion) return 'Translation'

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
    Translation: hasDraft,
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
      label: 'Translate article',
      href: `/admin/article-versions/${detail.latestVersion.id}/translate`,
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

interface WorkflowSnapshot {
  key: string
  title: string
  status: string
  summary: string
}

function getWorkflowSnapshots(detail: ContentRequestDetail): WorkflowSnapshot[] {
  const gpt1 = !detail.brief
    ? { status: 'pending', summary: 'Not started. Run GPT1 to generate the brief.' }
    : detail.brief.brief_status === 'ready' && detail.handoff
      ? { status: 'ready', summary: `Ready with handoff (${detail.handoff.handoff_status}).` }
      : { status: detail.brief.brief_status, summary: detail.handoff ? `Handoff: ${detail.handoff.handoff_status}.` : 'Brief exists, handoff missing.' }

  const gpt2 = !detail.handoff
    ? { status: 'pending', summary: 'Waiting for GPT1 handoff.' }
    : !detail.draft
      ? { status: 'pending', summary: 'Ready to run GPT2 draft generation.' }
      : { status: detail.draft.draft_status, summary: detail.latestVersion ? `Version ${detail.latestVersion.version_number} is available.` : 'Draft exists, version pending.' }

  const layoutAssets = !detail.latestVersion
    ? { status: 'pending', summary: 'Available after GPT2 creates a version.' }
    : {
        status: detail.latestVersion.version_status,
        summary: `${detail.latestVersion.body_block_count ?? 0} block${detail.latestVersion.body_block_count === 1 ? '' : 's'}${detail.latestVersion.has_featured_image_plan ? ' with featured image plan' : ''}.`,
      }

  const publish = !detail.latestVersion
    ? { status: 'pending', summary: 'Preview, approval, and publish are not started.' }
    : detail.latestVersion.publish_job_status === 'completed'
      ? { status: 'completed', summary: 'Publish completed successfully.' }
      : detail.latestVersion.publish_job_status
        ? { status: detail.latestVersion.publish_job_status, summary: `Publish job is ${detail.latestVersion.publish_job_status}.` }
        : detail.latestVersion.final_approval_status
          ? { status: detail.latestVersion.final_approval_status, summary: `Final approval is ${detail.latestVersion.final_approval_status}.` }
          : { status: 'pending', summary: 'Preview and approval are pending.' }

  return [
    { key: 'gpt1', title: 'GPT1 Brief', status: gpt1.status, summary: gpt1.summary },
    { key: 'gpt2', title: 'GPT2 Draft', status: gpt2.status, summary: gpt2.summary },
    { key: 'layout', title: 'Layout and Assets', status: layoutAssets.status, summary: layoutAssets.summary },
    { key: 'publish', title: 'Preview, Approval, Publish', status: publish.status, summary: publish.summary },
  ]
}

function getDashboardPrimaryAction(detail: ContentRequestDetail, nextAction: EditorialWorkflowNextAction): ReactNode {
  if ('href' in nextAction) {
    return <PageActionLink href={nextAction.href} label={nextAction.label} tone="primary" />
  }

  if (!detail.brief) {
    return <RunGpt1Button contentRequestId={detail.id} pipelineStage="no_brief" />
  }

  if (detail.handoff && !detail.draft) {
    return (
      <RunGpt2Button
        writerHandoffId={detail.handoff.id}
        hasExistingDraft={false}
        contentRequestId={detail.id}
      />
    )
  }

  return (
    <span className="detail-next-target" title={nextAction.actionTarget}>
      {nextAction.label}: {nextAction.actionTarget}
    </span>
  )
}

function WorkflowSnapshotCard({ title, status, summary }: WorkflowSnapshot) {
  return (
    <article className="detail-snapshot-card">
      <header className="detail-snapshot-card__header">
        <h3 className="detail-snapshot-card__title">{title}</h3>
        <StatusBadge status={status} />
      </header>
      <p className="detail-snapshot-card__summary">{summary}</p>
    </article>
  )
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
  const workflowSnapshots = getWorkflowSnapshots(detail)
  const workflowNavItems = [
    { label: 'Queue', href: '/admin/content-requests', match: 'exact' as const },
    { label: 'Request Overview', href: `/admin/content-requests/${detail.id}`, match: 'exact' as const },
    { label: 'GPT1 Brief', href: `/admin/content-requests/${detail.id}/brief`, match: 'prefix' as const },
  ]

  if (detail.latestVersion) {
    workflowNavItems.push(
      {
        label: 'GPT2 Draft',
        href: `/admin/article-versions/${detail.latestVersion.id}/proofread`,
        match: 'prefix' as const,
      },
      {
        label: 'Translations',
        href: `/admin/article-versions/${detail.latestVersion.id}/translate`,
        match: 'prefix' as const,
      },
      {
        label: 'Layout & Assets',
        href: `/admin/article-versions/${detail.latestVersion.id}/layout-assets`,
        match: 'prefix' as const,
      },
      {
        label: 'Preview',
        href: `/admin/article-versions/${detail.latestVersion.id}/preview`,
        match: 'prefix' as const,
      },
    )
  }

  const primaryHeaderAction: AdminPageHeaderAction = 'href' in nextAction
    ? { label: nextAction.label, href: nextAction.href }
    : { label: nextAction.label, actionTarget: nextAction.actionTarget, tone: 'ghost' }

  const hubSecondaryActions: ReactElement[] = [
    <PageActionLink key="queue" href="/admin/content-requests" label="Back to queue" tone="ghost" />,
    <PageActionLink key="brief" href={`/admin/content-requests/${detail.id}/brief`} label="Open GPT1 brief" />,
  ]
  if (detail.latestVersion) {
    hubSecondaryActions.push(
      <PageActionLink
        key="proofread"
        href={`/admin/article-versions/${detail.latestVersion.id}/proofread`}
        label="Open GPT2 draft"
      />,
      <PageActionLink
        key="layout"
        href={`/admin/article-versions/${detail.latestVersion.id}/layout-assets`}
        label="Layout and assets"
        tone="ghost"
      />,
    )
  }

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

      <AdminContextSubnav
        ariaLabel="Editorial workflow navigation"
        items={workflowNavItems}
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

      <div className="detail-stack">
        <AdminCard
          title="Workflow Hub"
          description="Use this dashboard to assess pipeline state and move the request forward."
        >
          <div className="detail-snapshot-grid">
            {workflowSnapshots.map((snapshot) => (
              <WorkflowSnapshotCard
                key={snapshot.key}
                title={snapshot.title}
                status={snapshot.status}
                summary={snapshot.summary}
              />
            ))}
          </div>
          <PageActionBar
            className="detail-hub-actions"
            primary={getDashboardPrimaryAction(detail, nextAction)}
            secondary={hubSecondaryActions}
            hint="Primary action reflects the current workflow bottleneck. Use supporting links for quick navigation to adjacent stages."
          />
        </AdminCard>

        <div className="detail-main-grid">
          <AdminCard title="GPT 1 - Research and Brief" className="detail-main-grid__card">
            <Gpt1Card
              brief={detail.brief}
              handoff={detail.handoff}
              contentRequestId={detail.id}
            />
          </AdminCard>

          <AdminCard title="GPT2 - Article Draft" className="detail-main-grid__card">
            <Gpt2Card
              handoff={detail.handoff}
              draft={detail.draft}
              latestVersion={detail.latestVersion}
              contentRequestId={detail.id}
            />
          </AdminCard>
        </div>

        <div className="detail-support-grid">
          <AdminCard
            title="Request Context"
            tone="subtle"
            description="Identity and editorial framing for this request."
          >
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
          </AdminCard>

          <AdminCard
            title="Target Sites"
            tone="subtle"
            description="Site and locale targeting used for downstream publish routing."
          >
            {detail.targets.length === 0 ? (
              <p className="detail-empty">No target sites assigned yet.</p>
            ) : (
              <div className="detail-targets">
                {detail.targets.map((target) => (
                  <div key={target.id} className="detail-target-card">
                    <span className="detail-target-card__name">
                      {target.site_name ?? target.site_slug ?? target.site_id}
                    </span>
                    {target.target_locale && (
                      <span className="detail-target-card__locale">{target.target_locale}</span>
                    )}
                    <StatusBadge status={target.target_status} />
                  </div>
                ))}
              </div>
            )}
          </AdminCard>
        </div>
      </div>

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
        <PageActionBar
          primary={<RunGpt1Button contentRequestId={contentRequestId} pipelineStage="no_brief" />}
        />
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
          <StatusBadge status={brief.brief_status} />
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
            <StatusBadge status={handoff.handoff_status} />
          </div>
        )}
      </div>

      {/* Claim verification breakdown pills */}
      {brief.claim_counts.length > 0 && (
        <div className="wf-pills">
          {brief.claim_counts.map((c) => (
            <StatusBadge
              key={c.verification_status}
              status={c.verification_status}
              label={`${VERIFICATION_LABELS[c.verification_status] ?? c.verification_status}: ${c.count}`}
            />
          ))}
        </div>
      )}

      <PageActionBar
        primary={<PageActionLink href={`/admin/content-requests/${contentRequestId}/brief`} label="Review GPT1 brief" tone="primary" />}
        secondary={[
          <RunGpt1Button
            key="rerun-gpt1"
            contentRequestId={contentRequestId}
            pipelineStage={brief.brief_status === 'ready' ? 'brief_ready' : 'brief_draft'}
          />,
        ]}
        hint="Re-running will overwrite the existing brief, sources, claims, and handoff."
      />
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
        GPT1 must produce a writer handoff before GPT2 can be triggered.
        Complete the <strong>GPT 1 - Research and Brief</strong> step above first.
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
            <StatusBadge status={handoff.handoff_status} />
          </div>
          <div className="wf-stat">
            <span className="wf-stat__label">Handoff date</span>
            <span className="wf-stat__value">{formatDateTime(handoff.created_at)}</span>
          </div>
        </div>
        <p className="detail-empty" style={{ marginTop: '0.75rem' }}>
          GPT2 has not been run yet for this request.
        </p>
        <PageActionBar
          primary={(
            <RunGpt2Button
              writerHandoffId={handoff.id}
              hasExistingDraft={false}
              contentRequestId={contentRequestId}
            />
          )}
        />
      </>
    )
  }

  // в”Ђв”Ђ State C: draft (and optionally version) exists в”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђ
  const reviewHref = latestVersion
    ? `/admin/article-versions/${latestVersion.id}/proofread`
    : `/admin/content-requests/${contentRequestId}/proofread`

  const blockCount = latestVersion?.body_block_count ?? draft.body_block_count
  const hasImagePlan = latestVersion?.has_featured_image_plan ?? draft.has_featured_image_plan
  const secondaryActions = [
    latestVersion ? (
      <PageActionLink
        key="layout"
        href={`/admin/article-versions/${latestVersion.id}/layout-assets`}
        label="Layout & Assets"
      />
    ) : null,
    latestVersion ? (
      <PageActionLink
        key="preview"
        href={`/admin/article-versions/${latestVersion.id}/preview`}
        label="Preview"
        tone="ghost"
      />
    ) : null,
    <RunGpt2Button
      key="rerun"
      writerHandoffId={handoff.id}
      hasExistingDraft={true}
      contentRequestId={contentRequestId}
    />,
  ].filter((item): item is ReactElement => Boolean(item))

  return (
    <>
      {/* Draft stat row */}
      <div className="wf-stat-row">
        <div className="wf-stat">
          <span className="wf-stat__label">Draft status</span>
          <StatusBadge status={draft.draft_status} />
        </div>
        {latestVersion && (
          <div className="wf-stat">
            <span className="wf-stat__label">Version</span>
            <StatusBadge
              status={latestVersion.version_status}
              label={`v${latestVersion.version_number} - ${latestVersion.version_status}`}
            />
          </div>
        )}
        {latestVersion?.final_approval_status && (
          <div className="wf-stat">
            <span className="wf-stat__label">Final approval</span>
            <StatusBadge status={latestVersion.final_approval_status} />
          </div>
        )}
        {latestVersion?.publish_job_status && (
          <div className="wf-stat">
            <span className="wf-stat__label">Publish queue</span>
            <StatusBadge status={latestVersion.publish_job_status} />
          </div>
        )}
        <div className="wf-stat">
          <span className="wf-stat__label">Created</span>
          <span className="wf-stat__value">{formatDateTime(draft.created_at)}</span>
        </div>
        <div className="wf-stat">
          <span className="wf-stat__label">Handoff</span>
          <StatusBadge status={handoff.handoff_status} />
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
          <span className="wf-pill wf-pill--image">Featured image plan</span>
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

      <PageActionBar
        primary={<PageActionLink href={reviewHref} label="Review draft" tone="primary" />}
        secondary={secondaryActions}
        hint="Review draft content, then assign layout/slot assets before preview approval and queueing. Re-running creates a new draft version."
      />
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
        Back to queue
      </Link>
    </div>
  )
}

// в”Ђв”Ђв”Ђ Styles в”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђ

const STYLES = `
  .detail-stack {
    display: flex;
    flex-direction: column;
    gap: 1rem;
  }

  .detail-snapshot-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.7rem;
  }
  .detail-snapshot-card {
    border: 1px solid #e2e7ef;
    border-radius: 8px;
    background: #fafcfe;
    padding: 0.65rem 0.75rem;
    display: flex;
    flex-direction: column;
    gap: 0.45rem;
  }
  .detail-snapshot-card__header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.6rem;
  }
  .detail-snapshot-card__title {
    margin: 0;
    font-size: 0.8rem;
    letter-spacing: 0.02em;
    text-transform: uppercase;
    color: #455166;
  }
  .detail-snapshot-card__summary {
    margin: 0;
    font-size: 0.8rem;
    color: #59667c;
    line-height: 1.45;
  }

  .detail-hub-actions { margin-top: 0.2rem; }
  .detail-next-target {
    display: inline-block;
    border-radius: 6px;
    border: 1px dashed #c6ceda;
    background: #f8fafc;
    color: #5d6b80;
    font-size: 0.76rem;
    padding: 0.35rem 0.6rem;
  }

  .detail-main-grid,
  .detail-support-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 1rem;
  }
  .detail-main-grid__card { height: 100%; }

  .detail-dl {
    display: grid;
    grid-template-columns: max-content 1fr;
    gap: 0.4rem 1.5rem;
    margin: 0;
  }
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
  .detail-code {
    font-family: var(--shelly-font-mono, monospace);
    font-size: 0.78rem;
    background: var(--shelly-color-surface, #f5f5f5);
    padding: 0.1rem 0.35rem;
    border-radius: 3px;
    color: #555;
  }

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

  .detail-empty {
    margin: 0;
    font-size: 0.875rem;
    color: #888;
  }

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

  @media (max-width: 940px) {
    .detail-snapshot-grid,
    .detail-main-grid,
    .detail-support-grid {
      grid-template-columns: 1fr;
    }
  }
`
