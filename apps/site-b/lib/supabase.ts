/**
 * lib/supabase.ts
 *
 * Supabase client factory for server-side (RSC / Route Handlers) usage.
 *
 * WHY SERVICE ROLE KEY:
 *   The website read-layer DB functions (get_published_article_raw,
 *   get_site_article_listing_raw, get_all_published_slugs) are SECURITY
 *   DEFINER and have EXECUTE revoked from anon and authenticated roles.
 *   They require the service role key to invoke.
 *
 * WHY SERVER-ONLY:
 *   The service role key bypasses Row Level Security. It must never be
 *   included in client-side JavaScript. This module is imported only from
 *   lib/api.ts, which is imported only from Next.js Server Components and
 *   generateStaticParams — all server-side contexts.
 *
 *   Next.js will throw a build error if a file importing from a "server-only"
 *   module is inadvertently included in a client bundle.
 *
 * SHARED DATABASE:
 *   Site B connects to the same Supabase project as Site A.
 *   Content scoping is enforced at the DB function level via p_domain —
 *   each site only receives content matching its own registered domain.
 *
 * PHASE 5 note:
 *   When Supabase Edge Functions are deployed (get_published_article,
 *   get_site_article_listing), this module can be replaced with a thin
 *   fetch() wrapper. The consuming code in lib/api.ts does not change —
 *   only this module's implementation does.
 */
import 'server-only'
import { createClient } from '@supabase/supabase-js'

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY

if (!supabaseUrl) {
  throw new Error('Missing env var: NEXT_PUBLIC_SUPABASE_URL')
}

if (!serviceRoleKey) {
  throw new Error(
    'Missing env var: SUPABASE_SERVICE_ROLE_KEY. ' +
    'This key is required by the website read-layer DB functions. ' +
    'See .env.local.example for setup instructions.'
  )
}

/**
 * Server-side Supabase client.
 * Uses the service role key. Do not import from client components.
 * Use only in lib/api.ts, server components, and Route Handlers.
 */
export const supabaseServer = createClient(supabaseUrl, serviceRoleKey, {
  auth: {
    // Disable Auth helpers — the website does not manage user sessions.
    // All content is public read-only, scoped by site domain.
    persistSession:      false,
    autoRefreshToken:    false,
    detectSessionInUrl:  false
  }
})
