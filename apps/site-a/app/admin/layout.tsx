/**
 * app/admin/layout.tsx
 *
 * Admin area layout — nested inside the root app/layout.tsx.
 *
 * Renders inside the root <main class="site-main"><div class="container">
 * inherited from the root layout. Adds an admin-specific navigation bar and
 * structural wrapper so all admin pages share consistent admin chrome without
 * repeating it in every page component.
 *
 * PHASE 6 EXTENSION POINTS:
 *   - Add admin session gate here (redirect to /admin/login if unauthenticated)
 *     so all admin pages are protected at the layout level, not per-page.
 *   - Add role-based nav items (editor vs admin vs reviewer views).
 *   - Add admin notification bar or breadcrumb context.
 */

import Link from 'next/link'

interface AdminLayoutProps {
  children: React.ReactNode
}

export default function AdminLayout({ children }: AdminLayoutProps) {
  return (
    <div className="admin-shell">
      {/* Admin navigation bar */}
      <nav className="admin-nav" aria-label="Admin navigation">
        <div className="admin-nav__brand">
          <Link href="/admin/content-requests" className="admin-nav__logo">
            Admin Panel
          </Link>
        </div>
        <ul className="admin-nav__links">
          {/* Phase 6: add links as admin sections are built */}
          <li>
            <Link href="/admin/content-requests" className="admin-nav__link">
              Content Requests
            </Link>
          </li>
        </ul>
      </nav>

      {/* Admin page content */}
      <div className="admin-content">
        {children}
      </div>

      <style>{`
        .admin-shell {
          min-height: 60vh;
        }

        .admin-nav {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 1rem;
          padding: 0.75rem 1rem;
          background: var(--shelly-color-primary, #1a1a2e);
          color: #fff;
          border-radius: 6px;
          margin-bottom: 1.5rem;
        }

        .admin-nav__brand {
          display: flex;
          align-items: center;
          gap: 0.5rem;
        }

        .admin-nav__logo {
          color: #fff;
          text-decoration: none;
          font-weight: 700;
          font-size: 1rem;
          letter-spacing: 0.02em;
        }

        .admin-nav__links {
          list-style: none;
          margin: 0;
          padding: 0;
          display: flex;
          gap: 1rem;
        }

        .admin-nav__link {
          color: rgba(255, 255, 255, 0.85);
          text-decoration: none;
          font-size: 0.875rem;
          padding: 0.25rem 0.5rem;
          border-radius: 4px;
          transition: background 0.15s;
        }

        .admin-nav__link:hover {
          background: rgba(255, 255, 255, 0.12);
          color: #fff;
        }

        .admin-content {
          width: 100%;
        }
      `}</style>
    </div>
  )
}
