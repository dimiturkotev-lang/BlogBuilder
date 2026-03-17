import Link from 'next/link'
import type { ReactNode } from 'react'

export type ActionTone = 'primary' | 'secondary' | 'caution' | 'ghost'

interface ActionLinkProps {
  href: string
  label: string
  tone?: ActionTone
}

interface PageActionBarProps {
  primary?: ReactNode
  secondary?: ReactNode[]
  caution?: ReactNode[]
  hint?: ReactNode
  className?: string
}

function toClassName(parts: Array<string | undefined | false>): string {
  return parts.filter(Boolean).join(' ')
}

/**
 * Shared action row that keeps primary, secondary, and caution actions aligned.
 */
export function PageActionBar({
  primary,
  secondary = [],
  caution = [],
  hint,
  className,
}: PageActionBarProps) {
  return (
    <div className={toClassName(['page-action-bar', className])}>
      <div className="page-action-bar__groups">
        {primary ? <div className="page-action-bar__group">{primary}</div> : null}
        {secondary.length > 0 ? <div className="page-action-bar__group">{secondary}</div> : null}
        {caution.length > 0 ? <div className="page-action-bar__group page-action-bar__group--caution">{caution}</div> : null}
      </div>
      {hint ? <p className="page-action-bar__hint">{hint}</p> : null}

      <style>{`
        .page-action-bar {
          border-top: 1px solid var(--shelly-color-border, #e0e0e0);
          margin-top: 0.9rem;
          padding-top: 0.9rem;
          display: flex;
          flex-direction: column;
          gap: 0.55rem;
        }

        .page-action-bar__groups {
          display: flex;
          align-items: center;
          flex-wrap: wrap;
          gap: 0.65rem;
        }

        .page-action-bar__group {
          display: inline-flex;
          align-items: center;
          flex-wrap: wrap;
          gap: 0.5rem;
        }

        .page-action-bar__group--caution {
          margin-left: auto;
        }

        .page-action-bar__hint {
          margin: 0;
          font-size: 0.77rem;
          color: #767676;
          font-style: italic;
          line-height: 1.45;
        }

        @media (max-width: 760px) {
          .page-action-bar__group--caution {
            margin-left: 0;
          }
        }
      `}</style>
    </div>
  )
}

export function PageActionLink({ href, label, tone = 'secondary' }: ActionLinkProps) {
  return (
    <Link href={href} className={`page-action-link page-action-link--${tone}`}>
      {label}
      <style>{`
        .page-action-link {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          text-decoration: none;
          border-radius: 6px;
          border: 1px solid transparent;
          font-size: 0.82rem;
          font-weight: 600;
          padding: 0.4rem 0.78rem;
          white-space: nowrap;
        }

        .page-action-link--primary {
          color: #fff;
          background: var(--shelly-color-primary, #1a1a2e);
          border-color: var(--shelly-color-primary, #1a1a2e);
        }

        .page-action-link--secondary {
          color: var(--shelly-color-accent, #0066cc);
          background: #fff;
          border-color: var(--shelly-color-accent, #0066cc);
        }

        .page-action-link--ghost {
          color: #4a5668;
          background: #f7f8fa;
          border-color: #d6dce5;
        }

        .page-action-link--caution {
          color: #9a2f3f;
          background: #fff3f6;
          border-color: #e5b8c0;
        }
      `}</style>
    </Link>
  )
}
