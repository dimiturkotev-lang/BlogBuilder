/**
 * app/layout.tsx — Root layout for Site B
 *
 * Responsibilities:
 *   - Imports global CSS (shelly-* class styles + site chrome)
 *   - Exports site-level metadata (title template, OG defaults)
 *   - Injects CSS custom properties from siteConfig.theme so
 *     env-var-driven theming works without a build step
 *   - Wraps all pages in consistent header / main / footer chrome
 *
 * Theme injection:
 *   siteConfig.theme values are injected as an inline <style> block that
 *   sets --shelly-* CSS custom properties on :root. This overrides the
 *   defaults in globals.css. Each site deployment can set different colours
 *   and fonts via NEXT_PUBLIC_THEME_* env vars — no code changes needed.
 *
 * Site C reuse:
 *   Copy this file to apps/site-c/app/layout.tsx — it will automatically
 *   read site-c's siteConfig (different name, domain, theme, locale).
 */
import type { Metadata, Viewport } from 'next'
import Link                        from 'next/link'
import { siteConfig }              from '@/lib/site-config'
import { buildSiteMetadata }       from '@/lib/seo'
import './globals.css'

// ── Metadata (merged with page-level generateMetadata by Next.js) ──────────
export const metadata: Metadata = buildSiteMetadata()

export const viewport: Viewport = {
  width:        'device-width',
  initialScale: 1
}

// ── CSS custom property injection ──────────────────────────────────────────
// Produces a minimal inline <style> with :root overrides.
// Values come from env vars via siteConfig.theme — safe to inline.
function themeStyles(): string {
  const t = siteConfig.theme
  return [
    ':root {',
    `  --shelly-color-primary:    ${t.colorPrimary};`,
    `  --shelly-color-accent:     ${t.colorAccent};`,
    `  --shelly-color-background: ${t.colorBackground};`,
    `  --shelly-color-text:       ${t.colorText};`,
    `  --shelly-color-surface:    ${t.colorSurface};`,
    `  --shelly-color-border:     ${t.colorBorder};`,
    `  --shelly-font-body:        ${t.fontBody};`,
    `  --shelly-font-heading:     ${t.fontHeading};`,
    `  --shelly-font-mono:        ${t.fontMono};`,
    `  --shelly-content-max-width: ${t.contentMaxWidth};`,
    '}'
  ].join('\n')
}

// ── Root layout ────────────────────────────────────────────────────────────

interface RootLayoutProps {
  children: React.ReactNode
}

export default function RootLayout({ children }: RootLayoutProps) {
  return (
    <html lang={siteConfig.seo.locale} data-scroll-behavior="smooth">
      <head>
        {/* Inject theme tokens as CSS custom properties */}
        <style dangerouslySetInnerHTML={{ __html: themeStyles() }} />
      </head>
      <body>
        {/* Site header */}
        <header className="site-header">
          <div className="container">
            <a href="/" className="site-logo">
              {siteConfig.name}
            </a>
            <nav className="site-nav" aria-label="Main navigation">
              <Link href="/articles" className="site-nav__link">
                Articles
              </Link>
            </nav>
          </div>
        </header>

        {/* Page content */}
        <main className="site-main">
          <div className="container">
            {children}
          </div>
        </main>

        {/* Site footer */}
        <footer className="site-footer">
          <div className="container">
            <p>&copy; {new Date().getFullYear()} {siteConfig.name}</p>
          </div>
        </footer>
      </body>
    </html>
  )
}
