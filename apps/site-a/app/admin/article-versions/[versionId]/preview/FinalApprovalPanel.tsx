'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { finalizePreviewDecision } from '@/app/admin/actions/finalize-preview'
import type { FinalizePreviewResult } from '@/app/admin/actions/finalize-preview'
import { StatusBadge } from '@/app/admin/_components/StatusBadge'
import { PageActionBar } from '@/app/admin/_components/PageActionBar'

interface FinalApprovalPanelProps {
  versionId: string
  draftStatus: string
  finalApprovalStatus: 'pending' | 'approved' | 'rejected' | 'revision_requested' | null
  finalApprovalAt: string | null
  finalApprovalNotes: string | null
  publishJobId: string | null
  publishJobStatus: 'queued' | 'running' | 'completed' | 'failed' | 'cancelled' | 'skipped' | null
  publishJobCreatedAt: string | null
}

type Decision = 'approve_and_queue' | 'revision_requested' | 'rejected'

function formatDateTime(value: string | null): string {
  if (!value) return 'Not set'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleString()
}

const PHASE_MESSAGE: Record<string, string> = {
  auth: 'Your admin session is no longer valid. Sign in again and retry.',
  validation: 'The approval action was invalid. Refresh the page and try again.',
  db: 'The decision could not be saved. Retry in a moment.',
}

function buttonLabel(decision: Decision, pendingDecision: Decision | null, isPending: boolean): string {
  if (pendingDecision === decision && isPending) return 'Saving...'
  if (decision === 'approve_and_queue') return 'Approve and queue for publishing'
  if (decision === 'revision_requested') return 'Send back for revision'
  return 'Reject draft'
}

export function FinalApprovalPanel(props: FinalApprovalPanelProps) {
  const router = useRouter()
  const [isPending, startTransition] = useTransition()
  const [pendingDecision, setPendingDecision] = useState<Decision | null>(null)
  const [decisionNotes, setDecisionNotes] = useState('')
  const [result, setResult] = useState<FinalizePreviewResult | null>(null)

  function submit(decision: Decision) {
    setPendingDecision(decision)
    setResult(null)

    startTransition(async () => {
      const response = await finalizePreviewDecision({
        versionId: props.versionId,
        decision,
        decisionNotes,
      })
      setResult(response)
      setPendingDecision(null)
      if (response.ok) {
        router.refresh()
      }
    })
  }

  const latestApprovalStatus = result?.ok ? result.approval.status : props.finalApprovalStatus
  const latestApprovalAt = result?.ok ? result.approval.createdAt : props.finalApprovalAt
  const latestPublishJob = result?.ok ? result.publishJob : null
  const latestPublishJobs = result?.ok ? result.publishJobs : []

  return (
    <section className="fp-approval" aria-live="polite">
      <h2>Final Editorial Handoff</h2>
      <p>
        Confirm the previewed version, then either queue it for publishing or return it for revision.
        This step records editorial approval and queue intent only.
      </p>

      <div className="fp-approval__status-grid">
        <div>
          <span className="fp-approval__label">Draft status</span>
          <span className="fp-approval__value"><StatusBadge status={props.draftStatus} /></span>
        </div>
        <div>
          <span className="fp-approval__label">Final approval</span>
          <span className="fp-approval__value">
            {latestApprovalStatus ? <StatusBadge status={latestApprovalStatus} /> : 'none'}
          </span>
        </div>
        <div>
          <span className="fp-approval__label">Approved/reviewed at</span>
          <span className="fp-approval__value">{formatDateTime(latestApprovalAt)}</span>
        </div>
        <div>
          <span className="fp-approval__label">Publish queue status</span>
          <span className="fp-approval__value">
            {latestPublishJob?.status || props.publishJobStatus
              ? <StatusBadge status={latestPublishJob?.status ?? props.publishJobStatus} />
              : 'not queued'}
          </span>
        </div>
        <div>
          <span className="fp-approval__label">Publish job ID</span>
          <code className="fp-approval__code">{latestPublishJob?.id ?? props.publishJobId ?? 'none'}</code>
        </div>
        <div>
          <span className="fp-approval__label">Publish job created</span>
          <span className="fp-approval__value">{formatDateTime(latestPublishJob?.createdAt ?? props.publishJobCreatedAt)}</span>
        </div>
      </div>

      {(props.finalApprovalNotes ?? '').trim().length > 0 && (
        <p className="fp-approval__previous-note">
          Last decision note: {props.finalApprovalNotes}
        </p>
      )}

      <label htmlFor="fp-decision-notes" className="fp-approval__label">Decision notes</label>
      <textarea
        id="fp-decision-notes"
        className="fp-approval__notes"
        value={decisionNotes}
        onChange={(event) => setDecisionNotes(event.target.value)}
        placeholder="Optional. Add final notes or revision reasons for the editorial trail."
        disabled={isPending}
        rows={4}
      />

      <PageActionBar
        primary={(
          <button
            type="button"
            className="fp-btn fp-btn--approve"
            onClick={() => submit('approve_and_queue')}
            disabled={isPending}
          >
            {buttonLabel('approve_and_queue', pendingDecision, isPending)}
          </button>
        )}
        secondary={[
          <button
            type="button"
            className="fp-btn fp-btn--revise"
            onClick={() => submit('revision_requested')}
            disabled={isPending}
            key="revise"
          >
            {buttonLabel('revision_requested', pendingDecision, isPending)}
          </button>,
        ]}
        caution={[
          <button
            type="button"
            className="fp-btn fp-btn--reject"
            onClick={() => submit('rejected')}
            disabled={isPending}
            key="reject"
          >
            {buttonLabel('rejected', pendingDecision, isPending)}
          </button>,
        ]}
      />

      {result && !isPending && (
        result.ok ? (
          <p className="fp-approval__message fp-approval__message--ok">
            {result.approval.status === 'approved'
              ? (() => {
                const createdCount = latestPublishJobs.filter((job) => !job.alreadyExisted).length
                const reusedCount = latestPublishJobs.filter((job) => job.alreadyExisted).length

                if (latestPublishJobs.length === 0) {
                  return 'Approved, but no publish jobs were created because no targets were resolved.'
                }

                if (createdCount > 0 && reusedCount > 0) {
                  return `Approved. Queued ${createdCount} new site job(s) and reused ${reusedCount} existing job(s).`
                }

                if (createdCount > 0) {
                  return `Approved and queued ${createdCount} site publish job(s).`
                }

                return `Approved. Reused ${reusedCount} existing site publish job(s).`
              })()
              : result.approval.status === 'revision_requested'
                ? 'Revision requested. Draft returned to revision-needed state. No publish job was created.'
                : 'Draft rejected. No publish job was created.'}
          </p>
        ) : (
          <p className="fp-approval__message fp-approval__message--error">
            {PHASE_MESSAGE[result.phase] ?? result.error}
            {result.phase === 'db' ? ` (${result.error})` : ''}
          </p>
        )
      )}
    </section>
  )
}
