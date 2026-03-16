/**
 * lib/admin/draft-review.ts
 *
 * Server-side data access helper for the GPT 2 draft review page.
 *
 * Loads a single `article_versions` row by its own UUID — the version-ID-based
 * route pattern is intentional so each editorial review session is anchored
 * to a specific version. This makes it safe to link to a known version from
 * the detail page while still supporting future version history navigation.
 *
 * Compared with `version-proofread.ts` (which looks up via content_request_id):
 *   - This fetcher accepts a direct versionId UUID.
 *   - It also retrieves featured_image_plan and body_raw for display.
 *   - The parent draft and content request are loaded to populate breadcrumbs.
 *
 * SERVER-ONLY:
 *   Uses the service-role key. Import only from RSC pages or server-only modules.
 *   Never import in client components.
 *
 * PHASE 6 EXTENSION POINTS:
 *   - When version history navigation is added (Phase 7+), expose a
 *     `siblingVersions` array so editors can compare or revert.
 *   - When layout assignment is wired, include `layout_id` and `layout_key_snap`
 *     from the version row for display in the review page header.
 *   - For multi-site scoping, add a join on content_request_targets to surface
 *     which site(s) this draft is being prepared for.
 *
 * WORKFLOW NOTE:
 *   Run GPT 2 first (on the request detail page), then open this page to review
 *   and edit the output before moving to approval and layout assignment.
 */

import 'server-only'
import { createClient } from '@supabase/supabase-js'

// ─── Types ────────────────────────────────────────────────────────────────────

/** Full editable draft data for the GPT 2 review page. */
export interface DraftReviewData {
  // IDs — needed for save action, navigation, and cross-references
  versionId: string
  draftId: string
  contentRequestId: string
  contentRequestTitle: string

  // Version metadata
  versionNumber: number
  versionStatus: string
  draftStatus: string

  // Layout assignment (informational — editing via Phase 7 layout picker)
  layoutKeySnap: string | null

  // Editable article fields
  title: string
  slug: string
  excerpt: string | null

  // Editable SEO fields
  seoTitle: string | null
  seoDescription: string | null
  seoKeywords: string[] | null

  /**
   * Raw body_structured JSONB value from the database.
   * Delivered as a parsed unknown value. The review form renders a human-readable
   * block-by-block preview and exposes a JSON textarea fallback for direct edits.
   *
   * GPT 2 output shape (see packages/ai or lib/ai/gpt2-schema.ts):
   *   Array of block objects, each with { type: string, heading?, paragraphs?,
   *   bullet_points? }. Common types: "intro", "section", "conclusion".
   */
  bodyStructured: unknown

  /**
   * Featured image plan JSONB — described by GPT 2 as a recommendation for
   * the featured image. Shape varies; rendered read-only in Phase 6.
   * Null when GPT 2 did not produce an image plan.
   *
   * PHASE 7 EXTENSION: Add an editable image plan UI when the image planning
   * workflow is formalised. Do not edit raw JSONB here.
   */
  featuredImagePlan: unknown

  // Editable editorial note
  versionNotes: string | null

  // Timestamps
  createdAt: string
}

export type DraftReviewFetchResult =
  | { ok: true; data: DraftReviewData }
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
 * Load a single article_versions row by its UUID, along with parent draft
 * and content request data for breadcrumb and navigation context.
 *
 * Query sequence:
 *   1. article_versions → version row (full fields including body / image plan)
 *   2. article_drafts   → parent draft (draft_status, content_request_id)
 *   3. content_requests → title for breadcrumb (parallel with step 2 once
 *                          content_request_id is known)
 *
 * @param versionId  UUID of the article_versions row to load.
 */
export async function fetchDraftForReview(
  versionId: string,
): Promise<DraftReviewFetchResult> {
  const supabase = makeClient()
  if (!supabase) {
    return { ok: false, error: 'Missing server environment variables.' }
  }

  // ── 1. Load version row ────────────────────────────────────────────────────
  const { data: versionRow, error: versionError } = await supabase
    .from('article_versions')
    .select(`
      id,
      article_draft_id,
      version_number,
      version_status,
      title,
      slug,
      excerpt,
      body_structured,
      seo_title,
      seo_description,
      seo_keywords,
      featured_image_plan,
      version_notes,
      layout_key_snap,
      created_at
    `)
    .eq('id', versionId)
    .single()

  if (versionError) {
    return {
      ok: false,
      error: versionError.code === 'PGRST116'
        ? 'Article version not found.'
        : `Failed to load article version: ${versionError.message}`,
      notFound: versionError.code === 'PGRST116',
    }
  }

  const draftId = versionRow.article_draft_id as string

  // ── 2. Load parent draft ───────────────────────────────────────────────────
  const { data: draftRow, error: draftError } = await supabase
    .from('article_drafts')
    .select('id, draft_status, content_request_id')
    .eq('id', draftId)
    .single()

  if (draftError || !draftRow) {
    return {
      ok: false,
      error: 'Failed to load parent draft. The version may be orphaned.',
    }
  }

  const contentRequestId = draftRow.content_request_id as string

  // ── 3. Load content request title ─────────────────────────────────────────
  const { data: requestRow, error: requestError } = await supabase
    .from('content_requests')
    .select('id, title')
    .eq('id', contentRequestId)
    .single()

  if (requestError || !requestRow) {
    return {
      ok: false,
      error: 'Failed to load content request. Data may be inconsistent.',
    }
  }

  // ── 4. Return assembled data ───────────────────────────────────────────────
  return {
    ok: true,
    data: {
      versionId: versionRow.id as string,
      draftId,
      contentRequestId,
      contentRequestTitle: requestRow.title as string,
      versionNumber: versionRow.version_number as number,
      versionStatus: versionRow.version_status as string,
      draftStatus: draftRow.draft_status as string,
      layoutKeySnap: versionRow.layout_key_snap as string | null,
      title: versionRow.title as string,
      slug: versionRow.slug as string,
      excerpt: versionRow.excerpt as string | null,
      seoTitle: versionRow.seo_title as string | null,
      seoDescription: versionRow.seo_description as string | null,
      seoKeywords: versionRow.seo_keywords as string[] | null,
      bodyStructured: versionRow.body_structured ?? null,
      featuredImagePlan: versionRow.featured_image_plan ?? null,
      versionNotes: versionRow.version_notes as string | null,
      createdAt: versionRow.created_at as string,
    },
  }
}
