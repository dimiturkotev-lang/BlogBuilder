import Link from 'next/link'
import { AdminBreadcrumbs, type AdminBreadcrumbItem } from './AdminBreadcrumbs'

export interface AdminPageHeaderAction {
  label: string
  href?: string
  actionTarget?: string
  tone?: 'primary' | 'secondary' | 'ghost'
}

export interface AdminPageHeaderChip {
  label: string
  tone?: 'neutral' | 'info' | 'warning' | 'success'
}

export interface AdminPageHeaderProps {
  title: string
  description?: string
  breadcrumbs?: AdminBreadcrumbItem[]
  primaryAction?: AdminPageHeaderAction
  secondaryActions?: AdminPageHeaderAction[]
  statusChips?: AdminPageHeaderChip[]
}

/**
 * Adoption notes:
 * - Keep page identity in `title`/`description` and place route context in `breadcrumbs`.
 * - Pass one clear `primaryAction`; place all other links in `secondaryActions`.
 * - Derive chips/actions from existing page data instead of introducing duplicate UI state.
 */
export function AdminPageHeader({
  title,
  description,
  breadcrumbs = [],
  primaryAction,
  secondaryActions = [],
  statusChips = [],
}: AdminPageHeaderProps) {
  const hasAnyActions = Boolean(primaryAction) || secondaryActions.length > 0

  return (
    <header className="aph">
      {breadcrumbs.length > 0 && <AdminBreadcrumbs items={breadcrumbs} />}

      <div className="aph__row">
        <div className="aph__identity">
          <h1 className="aph__title">{title}</h1>
          {description && <p className="aph__description">{description}</p>}
          {statusChips.length > 0 && (
            <div className="aph__chips" aria-label="Page status">
              {statusChips.map((chip) => (
                <span
                  key={chip.label}
                  className={`aph-chip aph-chip--${chip.tone ?? 'neutral'}`}
                >
                  {chip.label}
                </span>
              ))}
            </div>
          )}
        </div>

        {hasAnyActions && (
          <div className="aph__actions" aria-label="Page actions">
            {secondaryActions.map((action) => (
              <AdminHeaderAction key={`${action.label}-${action.href ?? action.actionTarget ?? 'target'}`} action={action} defaultTone="secondary" />
            ))}
            {primaryAction && <AdminHeaderAction action={primaryAction} defaultTone="primary" />}
          </div>
        )}
      </div>

      <style>{`
        .aph {
          margin-bottom: 1rem;
          padding-bottom: 0.8rem;
          border-bottom: 1px solid var(--shelly-color-border, #e0e0e0);
        }

        .aph__row {
          display: flex;
          justify-content: space-between;
          align-items: flex-start;
          gap: 0.9rem;
          flex-wrap: wrap;
        }

        .aph__identity {
          display: flex;
          flex-direction: column;
          gap: 0.35rem;
          min-width: 220px;
        }

        .aph__title {
          margin: 0;
          font-size: 1.35rem;
          line-height: 1.2;
          color: var(--shelly-color-primary, #1a1a2e);
        }

        .aph__description {
          margin: 0;
          font-size: 0.88rem;
          color: #5f5f5f;
          max-width: 88ch;
        }

        .aph__chips {
          display: flex;
          flex-wrap: wrap;
          gap: 0.35rem;
        }

        .aph-chip {
          display: inline-flex;
          align-items: center;
          border-radius: 999px;
          padding: 0.15rem 0.52rem;
          font-size: 0.7rem;
          font-weight: 600;
          border: 1px solid transparent;
        }

        .aph-chip--neutral { background: #f5f5f5; color: #666; border-color: #ddd; }
        .aph-chip--info { background: #e3f2fd; color: #1565c0; }
        .aph-chip--warning { background: #fff3e0; color: #8d5a0a; }
        .aph-chip--success { background: #e8f5e9; color: #2e7d32; }

        .aph__actions {
          display: flex;
          flex-wrap: wrap;
          gap: 0.45rem;
          justify-content: flex-end;
          align-items: center;
          margin-left: auto;
        }

        .aph-btn {
          display: inline-flex;
          align-items: center;
          text-decoration: none;
          font-size: 0.8rem;
          font-weight: 600;
          border-radius: 6px;
          padding: 0.34rem 0.68rem;
          border: 1px solid transparent;
          white-space: nowrap;
        }

        .aph-btn--primary {
          background: var(--shelly-color-accent, #0066cc);
          border-color: var(--shelly-color-accent, #0066cc);
          color: #fff;
        }

        .aph-btn--primary:hover {
          background: #035ab3;
          border-color: #035ab3;
        }

        .aph-btn--secondary {
          background: #fff;
          border-color: var(--shelly-color-accent, #0066cc);
          color: var(--shelly-color-accent, #0066cc);
        }

        .aph-btn--secondary:hover {
          background: rgba(0, 102, 204, 0.06);
        }

        .aph-btn--ghost {
          background: #f6f8fb;
          border-color: #d8dfeb;
          color: #435269;
        }

        .aph-btn--ghost:hover {
          background: #ecf1f8;
        }

        .aph-target {
          border-radius: 6px;
          border: 1px dashed #c6ceda;
          background: #f8fafc;
          color: #5d6b80;
          font-size: 0.76rem;
          padding: 0.32rem 0.6rem;
        }
      `}</style>
    </header>
  )
}

function AdminHeaderAction({
  action,
  defaultTone,
}: {
  action: AdminPageHeaderAction
  defaultTone: 'primary' | 'secondary'
}) {
  const tone = action.tone ?? defaultTone
  if (action.href) {
    return (
      <Link href={action.href} className={`aph-btn aph-btn--${tone}`}>
        {action.label}
      </Link>
    )
  }

  return (
    <span className="aph-target" title={action.actionTarget}>
      {action.label}{action.actionTarget ? `: ${action.actionTarget}` : ''}
    </span>
  )
}
