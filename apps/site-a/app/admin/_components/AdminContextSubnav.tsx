'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'

export interface AdminContextSubnavItem {
  label: string
  href: string
  match?: 'exact' | 'prefix'
}

interface AdminContextSubnavProps {
  items: AdminContextSubnavItem[]
  ariaLabel?: string
  className?: string
}

function normalizePath(path: string): string {
  if (path.length <= 1) return path
  return path.endsWith('/') ? path.slice(0, -1) : path
}

function isActive(pathname: string, item: AdminContextSubnavItem): boolean {
  const path = normalizePath(pathname)
  const href = normalizePath(item.href)
  if (item.match === 'exact') return path === href
  return path === href || path.startsWith(`${href}/`)
}

export function AdminContextSubnav({
  items,
  ariaLabel = 'Section navigation',
  className,
}: AdminContextSubnavProps) {
  const pathname = usePathname() ?? ''

  return (
    <nav className={`${className ?? ''} acs-nav`.trim()} aria-label={ariaLabel}>
      <ul className="acs-nav__list">
        {items.map((item) => {
          const active = isActive(pathname, item)
          return (
            <li key={item.href}>
              <Link
                href={item.href}
                className={`acs-nav__link${active ? ' acs-nav__link--active' : ''}`}
                aria-current={active ? 'page' : undefined}
              >
                {item.label}
              </Link>
            </li>
          )
        })}
      </ul>

      <style>{`
        .acs-nav {
          margin: 0.5rem 0 1rem;
          border-bottom: 1px solid var(--shelly-color-border, #e0e0e0);
        }

        .acs-nav__list {
          list-style: none;
          margin: 0;
          padding: 0;
          display: flex;
          flex-wrap: wrap;
          gap: 0.4rem;
        }

        .acs-nav__link {
          display: inline-flex;
          align-items: center;
          text-decoration: none;
          padding: 0.38rem 0.62rem;
          border-radius: 8px 8px 0 0;
          border: 1px solid transparent;
          border-bottom: none;
          color: #57657a;
          background: transparent;
          font-size: 0.8rem;
          font-weight: 600;
        }

        .acs-nav__link:hover {
          color: #2f3c4f;
          background: #f3f6fa;
        }

        .acs-nav__link--active {
          color: #1f2f46;
          background: #f8fafc;
          border-color: var(--shelly-color-border, #e0e0e0);
        }
      `}</style>
    </nav>
  )
}
