import Link from 'next/link'

export interface AdminBreadcrumbItem {
  label: string
  href?: string
}

interface AdminBreadcrumbsProps {
  items: AdminBreadcrumbItem[]
}

export function AdminBreadcrumbs({ items }: AdminBreadcrumbsProps) {
  if (items.length === 0) return null

  const lastIndex = items.length - 1

  return (
    <nav className="admin-breadcrumb" aria-label="Breadcrumb">
      {items.map((item, index) => {
        const isCurrent = index === lastIndex
        return (
          <span key={`${item.label}-${index}`} className="admin-breadcrumb__item">
            {item.href && !isCurrent ? (
              <Link href={item.href} className="admin-breadcrumb__link">
                {item.label}
              </Link>
            ) : (
              <span className="admin-breadcrumb__current">{item.label}</span>
            )}
            {!isCurrent && <span className="admin-breadcrumb__sep" aria-hidden>›</span>}
          </span>
        )
      })}

      <style>{`
        .admin-breadcrumb {
          display: flex;
          flex-wrap: wrap;
          align-items: center;
          gap: 0.35rem;
          font-size: 0.78rem;
          color: #8b8b8b;
          margin-bottom: 0.75rem;
        }

        .admin-breadcrumb__item {
          display: inline-flex;
          align-items: center;
          gap: 0.35rem;
        }

        .admin-breadcrumb__link {
          color: var(--shelly-color-accent, #0066cc);
          text-decoration: none;
        }

        .admin-breadcrumb__link:hover {
          text-decoration: underline;
        }

        .admin-breadcrumb__current {
          color: #666;
        }

        .admin-breadcrumb__sep {
          color: #b5b5b5;
        }
      `}</style>
    </nav>
  )
}
