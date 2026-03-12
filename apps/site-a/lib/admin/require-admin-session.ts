/**
 * lib/admin/require-admin-session.ts
 *
 * Shared admin authentication helper for Phase 6 server actions.
 *
 * Reads the Supabase auth cookie set by the browser-side Supabase client after
 * sign-in, extracts the JWT access token, and verifies it server-side using the
 * service-role Supabase client. Returns the authenticated admin's user ID and
 * email, or throws `AdminAuthError` if the session is absent or invalid.
 *
 * USAGE (in a 'use server' action file):
 *   import { requireAdminSession, AdminAuthError } from '@/lib/admin/require-admin-session'
 *
 *   try {
 *     const session = await requireAdminSession()
 *     // session.actorId — UUID to pass to backend action modules as actorId
 *     // session.email   — for logging / display
 *   } catch (err) {
 *     if (err instanceof AdminAuthError) return { ok: false, error: err.message, phase: 'auth' }
 *     throw err
 *   }
 *
 * COOKIE MECHANICS:
 *   Supabase Auth JS stores the active session in a cookie named
 *   `sb-<project-ref>-auth-token`. The value is a JSON-encoded object
 *   containing `access_token` and `refresh_token`. The project ref is
 *   the subdomain of `NEXT_PUBLIC_SUPABASE_URL` (e.g. "abcdefgh").
 *   This module derives the cookie name from the URL at runtime so it
 *   works across development, staging, and production environments without
 *   hardcoding a project ref.
 *
 * SERVER-ONLY:
 *   This module reads from `next/headers` (cookies) and uses the service-role
 *   key. It must only be imported from 'use server' action files or other
 *   server-only modules. Never import it in client components.
 *
 * PHASE 6 EXTENSION POINTS:
 *   - To enforce admin-role restrictions beyond authentication, query
 *     a `profiles` or `admin_users` table after `getUser()` succeeds and
 *     throw `AdminAuthError` with "Insufficient permissions." if the user
 *     is not in the allowed set.
 *   - To redirect on unauthenticated access (for page layouts), call
 *     `redirect('/admin/login')` from Next.js in the page component instead
 *     of catching `AdminAuthError` in the server action.
 */

import 'server-only'
import { cookies } from 'next/headers'
import { createClient } from '@supabase/supabase-js'

// ─── Types ────────────────────────────────────────────────────────────────────

/** The resolved admin session returned on a successful auth check. */
export interface AdminSession {
  /** UUID of the authenticated admin user — pass this as `actorId` to action modules. */
  actorId: string
  /** Email address of the authenticated user, if available. */
  email: string | null
}

// ─── Error class ─────────────────────────────────────────────────────────────

/**
 * Thrown by `requireAdminSession` when authentication fails.
 * Catch this in server actions and return an `{ ok: false, phase: 'auth' }` result.
 * Do NOT let it propagate to the browser — Next.js would surface a generic error page.
 */
export class AdminAuthError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'AdminAuthError'
  }
}

// ─── Implementation ───────────────────────────────────────────────────────────

/**
 * Derive the Supabase project ref from the project URL environment variable.
 * `https://abcdefgh.supabase.co` → `abcdefgh`
 */
function extractProjectRef(supabaseUrl: string): string {
  try {
    return new URL(supabaseUrl).hostname.split('.')[0]
  } catch {
    throw new AdminAuthError(
      'Admin auth: NEXT_PUBLIC_SUPABASE_URL is not a valid URL. Check environment variables.',
    )
  }
}

/**
 * Require an authenticated admin session.
 *
 * Reads the Supabase auth cookie, verifies the JWT with `supabase.auth.getUser()`,
 * and returns the session on success. Throws `AdminAuthError` on any failure.
 *
 * @throws {AdminAuthError} Missing cookie, invalid JSON, bad JWT, or expired token.
 */
export async function requireAdminSession(): Promise<AdminSession> {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY

  if (!supabaseUrl || !serviceKey) {
    throw new AdminAuthError(
      'Admin auth: missing server environment variables (NEXT_PUBLIC_SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY).',
    )
  }

  // ── Read auth cookie ───────────────────────────────────────────────────────
  // Supabase Auth JS writes `sb-<project-ref>-auth-token` after sign-in.
  // The cookie value is a JSON string with { access_token, refresh_token, ... }.
  const projectRef = extractProjectRef(supabaseUrl)
  const cookieStore = await cookies()
  const authCookieRaw = cookieStore.get(`sb-${projectRef}-auth-token`)?.value

  if (!authCookieRaw) {
    throw new AdminAuthError('No admin session found. Please sign in.')
  }

  // ── Extract access token ───────────────────────────────────────────────────
  let accessToken: string | null = null
  try {
    const parsed: unknown = JSON.parse(authCookieRaw)
    if (parsed && typeof parsed === 'object' && 'access_token' in parsed) {
      accessToken = (parsed as { access_token?: unknown }).access_token as string ?? null
    }
  } catch {
    throw new AdminAuthError('Admin session cookie is malformed. Please sign in again.')
  }

  if (!accessToken || typeof accessToken !== 'string') {
    throw new AdminAuthError('No access token in admin session cookie. Please sign in again.')
  }

  // ── Verify the JWT with Supabase ───────────────────────────────────────────
  // `getUser(token)` validates the JWT signature server-side without trusting
  // the cookie value blindly. This is the recommended pattern from Supabase docs.
  const supabase = createClient(supabaseUrl, serviceKey)
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser(accessToken)

  if (authError || !user) {
    throw new AdminAuthError(
      'Admin session is invalid or expired. Please sign in again.',
    )
  }

  return {
    actorId: user.id,
    email: user.email ?? null,
  }
}
