'use client'

/**
 * lib/supabase-browser.ts
 *
 * Browser-side Supabase client for admin auth flows.
 *
 * Uses the public anon key and a custom cookie-based storage adapter so that
 * the session cookie (`sb-<project-ref>-auth-token`) is readable server-side
 * by `requireAdminSession` in lib/admin/require-admin-session.ts.
 *
 * WHY A CUSTOM STORAGE ADAPTER:
 *   The default Supabase JS client uses localStorage, which is not visible
 *   to Next.js Server Components or Server Actions. Our admin session guard
 *   reads the session from the HTTP cookie jar via `next/headers`. Storing
 *   the session token in a browser cookie makes it automatically included in
 *   every request to the Next.js server, so `requireAdminSession` can verify
 *   it without a separate middleware layer.
 *
 * COOKIE FORMAT:
 *   Key:   `sb-<project-ref>-auth-token`  (derived from NEXT_PUBLIC_SUPABASE_URL)
 *   Value: JSON-encoded Supabase Session object  { access_token, refresh_token, … }
 *   This matches exactly what `requireAdminSession` expects to read and parse.
 *
 * SECURITY NOTES:
 *   - The anon key is safe to expose in the browser — it is rate-limited and
 *     row-level-security enforced. All admin DB writes use the service-role key
 *     server-side only.
 *   - The session cookie is SameSite=Lax, scoped to path=/, and expires after
 *     7 days. It is NOT HttpOnly so the Supabase JS client can manage it.
 *     Server-side writes use HttpOnly cookies only for tighter security.
 *   - This client is for internal admin testing only. A production hardening
 *     pass should introduce HttpOnly cookies via @supabase/ssr.
 *
 * PHASE 6 EXTENSION POINTS:
 *   - Replace this custom adapter with @supabase/ssr when a middleware-based
 *     session approach is adopted to get proper HttpOnly cookie handling.
 *   - Add role-checking after getUser() if finer-grained permissions are needed.
 *
 * USAGE:
 *   import { supabaseBrowser } from '@/lib/supabase-browser'
 *   const { error } = await supabaseBrowser.auth.signInWithPassword({ email, password })
 */

import { createClient } from '@supabase/supabase-js'

// ─── Cookie storage adapter ───────────────────────────────────────────────────

/**
 * A minimal Storage-compatible adapter that reads/writes browser cookies.
 * Supabase JS calls setItem/getItem/removeItem with the session key
 * and a JSON-stringified session value. By writing to document.cookie we
 * make the session visible to the Next.js server on subsequent requests.
 */
const cookieStorageAdapter = {
  getItem(key: string): string | null {
    if (typeof document === 'undefined') return null
    const encodedKey = encodeURIComponent(key)
    const match = document.cookie.match(
      new RegExp(`(?:^|;\\s*)${encodedKey}=([^;]*)`)
    )
    return match ? decodeURIComponent(match[1]) : null
  },

  setItem(key: string, value: string): void {
    if (typeof document === 'undefined') return
    const maxAge = 60 * 60 * 24 * 7 // 7 days — matches Supabase default token TTL
    document.cookie = [
      `${encodeURIComponent(key)}=${encodeURIComponent(value)}`,
      `path=/`,
      `max-age=${maxAge}`,
      `SameSite=Lax`,
    ].join('; ')
  },

  removeItem(key: string): void {
    if (typeof document === 'undefined') return
    document.cookie = [
      `${encodeURIComponent(key)}=`,
      `path=/`,
      `max-age=0`,
      `SameSite=Lax`,
    ].join('; ')
  },
}

// ─── Client factory ───────────────────────────────────────────────────────────

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY

if (!supabaseUrl) {
  throw new Error('Missing env var: NEXT_PUBLIC_SUPABASE_URL')
}
if (!supabaseAnonKey) {
  throw new Error('Missing env var: NEXT_PUBLIC_SUPABASE_ANON_KEY')
}

/**
 * Browser Supabase client.
 * Safe to use in 'use client' components only.
 * Sessions are stored as cookies for server-side visibility.
 */
export const supabaseBrowser = createClient(supabaseUrl, supabaseAnonKey, {
  auth: {
    storage: cookieStorageAdapter,
    // autoRefreshToken keeps the session alive while the tab is open
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false,
  },
})
