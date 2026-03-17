import type { ReactNode } from 'react'

export type AdminStatusBadgeVariant =
  | 'draft'
  | 'in_review'
  | 'approved'
  | 'needs_changes'
  | 'queued'
  | 'processing'
  | 'published'
  | 'failed'
  | 'submitted'
  | 'rejected'
  | 'cancelled'
  | 'pending'
  | 'ready'
  | 'current'
  | 'archived'
  | 'neutral'

interface StatusBadgeProps {
  status: string | null | undefined
  label?: ReactNode
  variant?: AdminStatusBadgeVariant
  className?: string
}

const STATUS_TO_VARIANT: Record<string, AdminStatusBadgeVariant> = {
  draft: 'draft',
  ai_draft: 'draft',
  submitted: 'submitted',
  in_review: 'in_review',
  approved: 'approved',
  ready: 'ready',
  rejected: 'rejected',
  cancelled: 'cancelled',
  pending: 'pending',
  revision_requested: 'needs_changes',
  needs_changes: 'needs_changes',
  queued: 'queued',
  retry_scheduled: 'queued',
  processing: 'processing',
  running: 'processing',
  published: 'published',
  completed: 'published',
  failed: 'failed',
  error: 'failed',
  current: 'current',
  archived: 'archived',
}

function resolveVariant(status: string | null | undefined, explicitVariant?: AdminStatusBadgeVariant): AdminStatusBadgeVariant {
  if (explicitVariant) return explicitVariant
  const normalized = (status ?? '').trim().toLowerCase().replace(/\s+/g, '_')
  return STATUS_TO_VARIANT[normalized] ?? 'neutral'
}

function toLabel(status: string | null | undefined): string {
  if (!status) return 'Unknown'
  return status.replace(/_/g, ' ')
}

function toClassName(parts: Array<string | undefined | false>): string {
  return parts.filter(Boolean).join(' ')
}

/**
 * Shared editorial status badge that normalizes workflow state tokens to a
 * compact visual language across admin pages.
 */
export function StatusBadge({ status, label, variant, className }: StatusBadgeProps) {
  const resolvedVariant = resolveVariant(status, variant)

  return (
    <span className={toClassName(['admin-status-badge', `admin-status-badge--${resolvedVariant}`, className])}>
      {label ?? toLabel(status)}
      <style>{`
        .admin-status-badge {
          display: inline-flex;
          align-items: center;
          border-radius: 999px;
          padding: 0.15rem 0.55rem;
          border: 1px solid transparent;
          font-size: 0.72rem;
          line-height: 1.2;
          font-weight: 700;
          text-transform: capitalize;
          white-space: nowrap;
        }

        .admin-status-badge--draft { background: #f7f7f7; color: #555; border-color: #d6d6d6; }
        .admin-status-badge--submitted { background: #e8f2ff; color: #1d4f8b; }
        .admin-status-badge--in_review { background: #fff5e8; color: #8a4f00; }
        .admin-status-badge--approved { background: #e9f7ee; color: #217244; }
        .admin-status-badge--ready { background: #e9f7ee; color: #217244; }
        .admin-status-badge--needs_changes { background: #fff2eb; color: #97481f; }
        .admin-status-badge--queued { background: #ecf3ff; color: #1e5699; }
        .admin-status-badge--processing { background: #eaf4ff; color: #0f5f9c; }
        .admin-status-badge--published { background: #e7f8f4; color: #0d5f52; }
        .admin-status-badge--failed { background: #fdecef; color: #91273b; }
        .admin-status-badge--rejected { background: #fdecef; color: #91273b; }
        .admin-status-badge--cancelled { background: #f3f3f3; color: #666; border-color: #ddd; }
        .admin-status-badge--pending { background: #eef2ff; color: #3f4f82; }
        .admin-status-badge--current { background: #e9f7ee; color: #217244; }
        .admin-status-badge--archived { background: #f3f3f3; color: #666; border-color: #ddd; }
        .admin-status-badge--neutral { background: #f3f3f3; color: #666; border-color: #ddd; }
      `}</style>
    </span>
  )
}
