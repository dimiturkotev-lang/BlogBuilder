/**
 * lib/site-config.ts
 *
 * Site identity configuration for this specific website instance.
 *
 * Site identity is driven by environment variables so the same codebase
 * can be deployed as multiple different websites without any code changes.
 * Each deployment sets its own NEXT_PUBLIC_SITE_DOMAIN and the Supabase
 * DB lookup (WHERE site_domain = SITE_DOMAIN) scopes all content to that site.
 *
 * How to add a second site:
 *   1. Copy apps/site-a → apps/site-b
 *   2. Set NEXT_PUBLIC_SITE_DOMAIN to the new site's domain in .env.local
 *   3. Insert a matching row in sites table in Supabase
 *   4. No code changes to shared packages required
 */

if (!process.env.NEXT_PUBLIC_SITE_DOMAIN) {
  throw new Error(
    'NEXT_PUBLIC_SITE_DOMAIN is not set. ' +
    'Copy .env.local.example to .env.local and set the site domain.'
  )
}

export const siteConfig = {
  /**
   * The canonical domain of this website.
   * Must exactly match sites.domain in the Supabase database.
   * Used as the primary site discriminator in all DB lookups.
   */
  domain: process.env.NEXT_PUBLIC_SITE_DOMAIN as string,

  /**
   * Human-readable site name — used in metadata and Open Graph fallbacks.
   */
  name: process.env.NEXT_PUBLIC_SITE_NAME ?? 'Shelly',

  /**
   * Supabase project URL. Public — safe in client bundles.
   * No sensitive data depends on this value.
   */
  supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL as string,
} as const
