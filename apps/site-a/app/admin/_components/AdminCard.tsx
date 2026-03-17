import type { ReactNode } from 'react'

export type AdminCardTone = 'default' | 'subtle' | 'warning'

interface AdminCardProps {
  title?: ReactNode
  description?: ReactNode
  children: ReactNode
  footer?: ReactNode
  tone?: AdminCardTone
  className?: string
  headingLevel?: 'h2' | 'h3'
}

function toClassName(parts: Array<string | undefined | false>): string {
  return parts.filter(Boolean).join(' ')
}

/**
 * Reusable section/card container for admin workflows.
 */
export function AdminCard({
  title,
  description,
  children,
  footer,
  tone = 'default',
  className,
  headingLevel = 'h2',
}: AdminCardProps) {
  const HeadingTag = headingLevel

  return (
    <section className={toClassName(['admin-card', `admin-card--${tone}`, className])}>
      {(title || description) && (
        <header className="admin-card__header">
          {title && <HeadingTag className="admin-card__title">{title}</HeadingTag>}
          {description && <p className="admin-card__description">{description}</p>}
        </header>
      )}

      <div className="admin-card__body">{children}</div>
      {footer ? <footer className="admin-card__footer">{footer}</footer> : null}

      <style>{`
        .admin-card {
          border: 1px solid var(--shelly-color-border, #e0e0e0);
          border-radius: 8px;
          background: #fff;
          padding: 1rem 1.1rem;
          display: flex;
          flex-direction: column;
          gap: 0.9rem;
        }

        .admin-card--subtle {
          background: var(--shelly-color-surface, #f8f8f8);
        }

        .admin-card--warning {
          border-style: dashed;
          background: #fffaf3;
          border-color: #ebd1a7;
        }

        .admin-card__header {
          display: flex;
          flex-direction: column;
          gap: 0.3rem;
          padding-bottom: 0.55rem;
          border-bottom: 1px solid var(--shelly-color-border, #e0e0e0);
        }

        .admin-card__title {
          margin: 0;
          font-size: 0.95rem;
          text-transform: uppercase;
          letter-spacing: 0.04em;
          color: #545454;
        }

        .admin-card__description {
          margin: 0;
          font-size: 0.82rem;
          color: #6d6d6d;
        }

        .admin-card__body {
          display: flex;
          flex-direction: column;
          gap: 0.75rem;
        }

        .admin-card__footer {
          border-top: 1px solid var(--shelly-color-border, #e0e0e0);
          padding-top: 0.7rem;
        }
      `}</style>
    </section>
  )
}
