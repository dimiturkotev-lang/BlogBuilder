import type { PublishSiteCapabilities } from '@shelly/publishing'

/**
 * lib/site-config.ts
 *
 * Site-level configuration for this website instance.
 *
 * ALL values are driven by environment variables so the same app codebase
 * can be deployed as multiple different sites without code changes.
 * Each deployment sets its own NEXT_PUBLIC_* values.
 *
 * How to add a second site (apps/site-b):
 *   1. Copy apps/site-a → apps/site-b
 *   2. Create apps/site-b/.env.local with site-b values
 *   3. Insert matching row in the sites table in Supabase
 *   4. No code changes to @shelly/rendering are required
 *
 * Theme tokens:
 *   CSS custom properties (--shelly-*) are injected by app/layout.tsx via
 *   an inline <style> tag using siteConfig.theme values. This keeps theming
 *   env-var-driven without requiring a build step or separate CSS generation.
 *   globals.css provides the structural layout; theme colours/fonts can be
 *   overridden per site via NEXT_PUBLIC_THEME_* env vars.
 */

if (!process.env.NEXT_PUBLIC_SITE_DOMAIN) {
  throw new Error(
    'NEXT_PUBLIC_SITE_DOMAIN is not set. ' +
    'Copy .env.local.example to .env.local and set the site domain.'
  )
}

// ── Identity ───────────────────────────────────────────────────────────────

const domain = process.env.NEXT_PUBLIC_SITE_DOMAIN as string
const name   = process.env.NEXT_PUBLIC_SITE_NAME ?? 'Shelly'
const siteKey = process.env.NEXT_PUBLIC_SITE_KEY ?? 'site-a'

// ── Theme tokens ───────────────────────────────────────────────────────────
// Each token maps to a CSS custom property (--shelly-<token>).
// Override per-site by setting NEXT_PUBLIC_THEME_* in .env.local.

const theme = {
  /** Primary brand colour — used for headings, links, site logo */
  colorPrimary:    process.env.NEXT_PUBLIC_THEME_COLOR_PRIMARY    ?? '#1a1a2e',
  /** Accent colour — used for links on hover, callout borders */
  colorAccent:     process.env.NEXT_PUBLIC_THEME_COLOR_ACCENT     ?? '#0066cc',
  /** Page background */
  colorBackground: process.env.NEXT_PUBLIC_THEME_COLOR_BG         ?? '#ffffff',
  /** Default body text colour */
  colorText:       process.env.NEXT_PUBLIC_THEME_COLOR_TEXT       ?? '#2d2d2d',
  /** Subtle surface — used for code blocks, callout backgrounds */
  colorSurface:    process.env.NEXT_PUBLIC_THEME_COLOR_SURFACE    ?? '#f5f5f5',
  /** Border/divider colour */
  colorBorder:     process.env.NEXT_PUBLIC_THEME_COLOR_BORDER     ?? '#e0e0e0',
  /** Body text font stack */
  fontBody:        process.env.NEXT_PUBLIC_THEME_FONT_BODY        ?? 'system-ui, -apple-system, sans-serif',
  /** Heading font stack — defaults to body font for simplicity */
  fontHeading:     process.env.NEXT_PUBLIC_THEME_FONT_HEADING     ?? 'system-ui, -apple-system, sans-serif',
  /** Monospace font stack — used for code/kbd */
  fontMono:        process.env.NEXT_PUBLIC_THEME_FONT_MONO        ?? 'ui-monospace, "Cascadia Code", monospace',
  /** Max content width */
  contentMaxWidth: process.env.NEXT_PUBLIC_THEME_MAX_WIDTH        ?? '760px',
} as const

// ── SEO defaults ───────────────────────────────────────────────────────────

const seo = {
  /** Site-level description for homepage and Open Graph site_name */
  description: process.env.NEXT_PUBLIC_SITE_DESCRIPTION
    ?? `Articles and content published by ${name}.`,
  /** BCP 47 locale tag — used in <html lang> and Open Graph og:locale */
  locale: process.env.NEXT_PUBLIC_SITE_LOCALE ?? 'en',
  /** Open Graph locale format (en_US) — derived from locale */
  ogLocale: (process.env.NEXT_PUBLIC_SITE_LOCALE ?? 'en').replace('-', '_'),
  /** Default OG image URL — shown when no article image is available.
   *  Should be an absolute URL to a 1200×630 image in /public. */
  defaultOgImageUrl: process.env.NEXT_PUBLIC_DEFAULT_OG_IMAGE ?? null as string | null,
  /** Twitter/X card type */
  twitterCard: (process.env.NEXT_PUBLIC_TWITTER_CARD ?? 'summary_large_image') as
    'summary' | 'summary_large_image',
  /** Twitter/X site handle (@username) */
  twitterSite: process.env.NEXT_PUBLIC_TWITTER_SITE ?? null as string | null,
} as const

// ── Articles path ──────────────────────────────────────────────────────────

/** URL path prefix for article pages. Determines canonical URL shape.
 *  Set NEXT_PUBLIC_ARTICLES_PATH_PREFIX to '/blog' for site-b style URLs. */
const articlesPathPrefix = process.env.NEXT_PUBLIC_ARTICLES_PATH_PREFIX ?? '/articles'

const publishCapabilities: PublishSiteCapabilities = {
  layouts: {
    policy: 'all_registered',
  },
  preview: {
    enabled: true,
    mode: 'full',
  },
  publishing: {
    enabled: true,
    targetType: 'site_a_published_pages',
    workerId: 'site-a-publisher-worker',
    claimTtlSecondsDefault: 300,
  },
  assets: {
    enforceSlotMediaAssignments: true,
    allowExternalImages: false,
  },
  workflow: {
    adminWorkflowVisible: true,
    requiresFinalApproval: true,
  },
  featureFlags: {
    admin_assets: true,
  },
}

// ── Supabase ───────────────────────────────────────────────────────────────

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL as string

// ── Export ─────────────────────────────────────────────────────────────────

export const siteConfig = {
  siteKey,
  domain,
  name,
  supabaseUrl,
  articlesPathPrefix,
  publishCapabilities,
  theme,
  seo,
} as const

export type SiteConfig = typeof siteConfig
