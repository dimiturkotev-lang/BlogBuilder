/**
 * lib/admin/version-proofread.ts
 *
 * Server-side data access helper for the proofreading editor page.
 *
 * Loads the full article_versions row (including raw body_structured) for
 * the latest version belonging to the latest draft of a given content request.
 * This is the only admin query that ships raw body_structured to the server
 * component — it is intentional so editors can review and patch it.
 *
 * SERVER-ONLY:
 *   Uses the service-role key. Import only from RSC pages or server-only modules.
 *   Never import in client components.
 *
 * PHASE 6 EXTENSION POINTS:
 *   - Add editorial_notes / approval_log query once the approval layer is built.
 *   - When multi-version history is added, expose a `versionHistory` array so
 *     editors can compare or revert to a previous version.
 *   - For multi-site context, filter by site_id when content_request_targets are
 *     differentiated per site.
 */

import 'server-only'
import { createClient } from '@supabase/supabase-js'

// ─── Types ────────────────────────────────────────────────────────────────────

/** Full editable content of an article_versions row for the proofreader. */
export interface ProofreadVersionData {
  // IDs — needed for save action and navigation
  versionId: string
  draftId: string
  contentRequestId: string
  contentRequestTitle: string

  // Version metadata
  versionNumber: number
  versionStatus: string
  draftStatus: string

  // Editable article metadata
  title: string
  slug: string
  excerpt: string | null

  // Editable SEO fields
  seoTitle: string | null
  seoDescription: string | null
  seoKeywords: string[] | null

  /**
   * Raw body_structured JSONB value from the database.
   * Delivered as a parsed unknown value (never serialised to string here).
   * The proofreading UI is responsible for rendering and re-serialising it.
   *
   * Shape produced by GPT 2 (see lib/ai/gpt2-schema.ts):
   *   Array of block objects, each with at minimum { type: string }.
   *   Common types: "intro", "section", "conclusion" — each may contain
   *   { heading?: string, paragraphs?: string[], bullet_points?: string[] }.
   */
  bodyStructured: unknown

  // Editable editorial note
  versionNotes: string | null

  // Timestamps
  createdAt: string
  updatedAt: string | null
}

export type ProofreadFetchResult =
  | { ok: true; data: ProofreadVersionData }
  | { ok: false; error: string; notFound?: boolean }

// ─── Helpers ─────────────────────────────────────────────────────────────────

function makeClient() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!supabaseUrl || !serviceKey) return null
  return createClient(supabaseUrl, serviceKey)
}

// ─── Main query ───────────────────────────────────────────────────────────────

/**
 * Load the latest article_versions row for a given content request, including
 * the full raw body_structured JSONB so editors can review and patch it.
 *
 * Query sequence (sequential — each step depends on the previous):
 *   1. content_requests → title + confirm the request exists
 *   2. article_drafts   → latest draft for this request
 *   3. article_versions → latest version for that draft (full body_structured)
 *
 * @param contentRequestId  UUID of the content_requests row.
 */
export async function fetchVersionForProofread(
  contentRequestId: string,
): Promise<ProofreadFetchResult> {
  const supabase = makeClient()
  if (!supabase) {
    return { ok: false, error: 'Missing server environment variables.' }
  }

  // ── 1. Load content request (title + existence check) ─────────────────────
  const { data: requestRow, error: requestError } = await supabase
    .from('content_requests')
    .select('id, title')
    .eq('id', contentRequestId)
    .single()

  if (requestError) {
    return {
      ok: false,
      error: requestError.code === 'PGRST116'
        ? 'Content request not found.'
        : `Failed to load content request: ${requestError.message}`,
      notFound: requestError.code === 'PGRST116',
    }
  }

  // ── 2. Load latest article_draft for this request ─────────────────────────
  const { data: draftRows, error: draftError } = await supabase
    .from('article_drafts')
    .select('id, draft_status')
    .eq('content_request_id', contentRequestId)
    .order('created_at', { ascending: false })
    .limit(1)

  if (draftError) {
    return { ok: false, error: `Failed to load draft: ${draftError.message}` }
  }

  const draftRow = draftRows?.[0] ?? null
  if (!draftRow) {
    return {
      ok: false,
      error: 'No article draft found for this content request. Run GPT 2 first.',
      notFound: false,
    }
  }

  // ── 3. Load latest article_version for that draft (full body_structured) ──
  const { data: versionRows, error: versionError } = await supabase
    .from('article_versions')
    .select(`
      id,
      version_number,
      version_status,
      title,
      slug,
      excerpt,
      seo_title,
      seo_description,
      seo_keywords,
      body_structured,
      version_notes,
      created_at,
      updated_at
    `)
    .eq('article_draft_id', draftRow.id)
    .order('version_number', { ascending: false })
    .limit(1)

  if (versionError) {
    return { ok: false, error: `Failed to load article version: ${versionError.message}` }
  }

  const v = versionRows?.[0] ?? null
  if (!v) {
    return {
      ok: false,
      error: 'No version record found for this draft. The GPT 2 run may not have completed.',
      notFound: false,
    }
  }

  return {
    ok: true,
    data: {
      versionId: v.id as string,
      draftId: draftRow.id as string,
      contentRequestId,
      contentRequestTitle: requestRow.title as string,
      versionNumber: v.version_number as number,
      versionStatus: v.version_status as string,
      draftStatus: draftRow.draft_status as string,
      title: v.title as string,
      slug: v.slug as string,
      excerpt: v.excerpt as string | null,
      seoTitle: v.seo_title as string | null,
      seoDescription: v.seo_description as string | null,
      seoKeywords: v.seo_keywords as string[] | null,
      bodyStructured: v.body_structured ?? null,
      versionNotes: v.version_notes as string | null,
      createdAt: v.created_at as string,
      updatedAt: (v as unknown as Record<string, unknown>).updated_at as string | null,
    },
  }
}
