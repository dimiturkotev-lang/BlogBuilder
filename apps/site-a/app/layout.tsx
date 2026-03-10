/**
 * app/layout.tsx — Root layout for Site A
 *
 * This is a React Server Component (default in App Router).
 * It runs server-side at build time (static) or request time (dynamic).
 *
 * The root layout:
 *   - Sets HTML lang, charset, viewport
 *   - Provides base metadata (site name, Open Graph defaults)
 *   - Injects CSS custom properties for the site's brand tokens
 *   - Wraps all pages in a consistent <main> container
 *
 * Extending for branding:
 *   Add a CSS file to this directory (e.g. globals.css) and import it here.
 *   Do not import CSS from shared packages — each site owns its own styles.
 *   The @shelly/rendering package exports unstyled structural components only.
 */
import type { Metadata, Viewport } from 'next'
import { siteConfig } from '@/lib/site-config'

// ── Metadata ──────────────────────────────────────────────────────────────╮
// Next.js merges leaf-level `metadata` exports with this root definition.   │
// Page-level generateMetadata() overrides per-field (not replaces entirely).│

export const metadata: Metadata = {
  title: {
    default:  siteConfig.name,
    template: `%s | ${siteConfig.name}`
  },
  description: `Content published by ${siteConfig.name}.`,
  metadataBase: new URL(`https://${siteConfig.domain}`),
  openGraph: {
    siteName: siteConfig.name,
    locale:   'en_US',
    type:     'website'
  },
  robots: {
    index:  true,
    follow: true
  }
}

export const viewport: Viewport = {
  width:        'device-width',
  initialScale: 1
}

// ── Root layout ───────────────────────────────────────────────────────────╮

interface RootLayoutProps {
  children: React.ReactNode
}

export default function RootLayout({ children }: RootLayoutProps) {
  return (
    <html lang="en">
      <body>
        {/* Site header — extend with nav, logo etc. */}
        <header className="site-header">
          <div className="container">
            <a href="/" className="site-logo">
              {siteConfig.name}
            </a>
          </div>
        </header>

        {/* Main content — pages render here */}
        <main className="site-main">
          <div className="container">
            {children}
          </div>
        </main>

        {/* Site footer — extend with links, copyright etc. */}
        <footer className="site-footer">
          <div className="container">
            <p>
              &copy; {new Date().getFullYear()} {siteConfig.name}
            </p>
          </div>
        </footer>
      </body>
    </html>
  )
}
