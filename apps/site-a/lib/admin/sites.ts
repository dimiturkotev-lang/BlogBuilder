/**
 * lib/admin/sites.ts
 *
 * Server-side data helper for loading selectable sites in admin forms.
 *
 * Used by the "New Writing Request" form to populate the target site selector.
 * Returns only active sites so editors cannot accidentally target inactive or
 * archived sites from the creation form.
 *
 * SERVER-ONLY:
 *   Uses the service-role key. Import only from React Server Components,
 *   server actions, or other server-only modules. Never import from client components.
 *
 * PHASE 6 EXTENSION POINTS:
 *   - Add role-based filtering if some sites should be restricted to specific
 *     editors (e.g. by site_membership table in a later migration).
 *   - Expose inactive/archived sites in a separate admin-only management page.
 */

import 'server-only'
import { createClient } from '@supabase/supabase-js'

// ─── Types ────────────────────────────────────────────────────────────────────

/** A selectable site as shown in admin forms. */
export interface SelectableSite {
  id: string
  slug: string
  name: string
  domain: string | null
  status: 'active' | 'inactive' | 'archived'
  default_locale: string
}

export type FetchSitesResult =
  | { ok: true; sites: SelectableSite[] }
  | { ok: false; error: string }

// ─── Main fetch function ──────────────────────────────────────────────────────

/**
 * Fetch all sites available for selection in admin forms.
 *
 * Returns all sites ordered by name. The caller decides whether to filter
 * by status (e.g. show only 'active' sites in the creation form dropdown).
 *
 * @returns FetchSitesResult — discriminate on `result.ok`.
 */
export async function fetchSelectableSites(): Promise<FetchSitesResult> {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY

  if (!supabaseUrl || !serviceRoleKey) {
    return { ok: false, error: 'Server configuration error: missing Supabase credentials.' }
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  })

  const { data, error } = await supabase
    .from('sites')
    .select('id, slug, name, domain, status, default_locale')
    .order('name', { ascending: true })

  if (error) {
    console.error('[fetchSelectableSites] Supabase error:', error.message)
    return { ok: false, error: 'Failed to load sites. Please try again.' }
  }

  return {
    ok: true,
    sites: (data ?? []) as SelectableSite[],
  }
}
