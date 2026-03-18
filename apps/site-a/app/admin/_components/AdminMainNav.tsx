'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'

interface AdminMainNavItem {
  label: string
  href: string
}

const MAIN_NAV_ITEMS: AdminMainNavItem[] = [
  { label: 'Content Requests', href: '/admin/content-requests' },
  { label: 'Asset Library', href: '/admin/assets' },
  { label: 'Publish Jobs', href: '/admin/publish-jobs' },
  { label: 'Site Health', href: '/admin/site-health' },
]

function normalizePath(path: string): string {
  if (path.length <= 1) return path
  return path.endsWith('/') ? path.slice(0, -1) : path
}

function isActiveNavItem(pathname: string, href: string): boolean {
  const path = normalizePath(pathname)
  const target = normalizePath(href)

  if (target === '/admin/content-requests') {
    return path === target
      || path.startsWith('/admin/content-requests/')
      || path.startsWith('/admin/article-versions/')
  }

  return path === target || path.startsWith(`${target}/`)
}

export function AdminMainNav() {
  const pathname = usePathname() ?? ''

  return (
    <ul className="admin-nav-main__links">
      {MAIN_NAV_ITEMS.map((item) => {
        const active = isActiveNavItem(pathname, item.href)
        return (
          <li key={item.href}>
            <Link
              href={item.href}
              className={`admin-nav-main__link${active ? ' admin-nav-main__link--active' : ''}`}
              aria-current={active ? 'page' : undefined}
            >
              {item.label}
            </Link>
          </li>
        )
      })}

      <style>{`
        .admin-nav-main__links {
          list-style: none;
          margin: 0;
          padding: 0;
          display: flex;
          gap: 0.5rem;
          align-items: center;
          flex-wrap: wrap;
        }

        .admin-nav-main__link {
          color: rgba(255, 255, 255, 0.86);
          text-decoration: none;
          font-size: 0.84rem;
          font-weight: 600;
          padding: 0.32rem 0.58rem;
          border-radius: 6px;
          border: 1px solid transparent;
          transition: background 0.15s, color 0.15s, border-color 0.15s;
        }

        .admin-nav-main__link:hover {
          background: rgba(255, 255, 255, 0.12);
          color: #fff;
        }

        .admin-nav-main__link--active {
          color: #fff;
          background: rgba(255, 255, 255, 0.2);
          border-color: rgba(255, 255, 255, 0.28);
        }
      `}</style>
    </ul>
  )
}
