/**
 * lib/admin/brief-review.ts
 *
 * Server-side data access helper for the GPT 1 brief review page.
 *
 * Loads the full article_briefs row, related writer_handoffs row,
 * all sources, and all claims for the latest brief of a given content request.
 * This is the only admin query that ships the full source/claim lists to a
 * page — intentional so editors can verify every item before approving GPT 1.
 *
 * SERVER-ONLY:
 *   Uses the service-role key. Import only from RSC pages or server-only modules.
 *   Never import in client components.
 *
 * PHASE 6 EXTENSION POINTS:
 *   - When GPT 1 produces multiple briefs (re-runs), this loader always returns
 *     the latest one. Add version history when needed.
 *   - For multi-site support, the brief is still scoped per content_request_id —
 *     this is site-agnostic at the brief level; site targeting happens later.
 *
 * WORKFLOW NOTE:
 *   GPT 2 should only be run after the editor has reviewed and approved
 *   the brief and handoff on this page.
 */

import 'server-only'
import { createClient } from '@supabase/supabase-js'

// ─── Types ────────────────────────────────────────────────────────────────────

/** Full editable brief data for the GPT 1 review page. */
export interface BriefReviewData {
  // IDs — needed for save action and navigation
  briefId: string
  contentRequestId: string
  contentRequestTitle: string

  // Brief metadata
  briefStatus: string
  createdAt: string
  updatedAt: string

  // Editable brief fields
  briefSummary: string | null
  angle: string | null
  audience: string | null
  searchIntent: string | null
  seoDirection: string | null

  /**
   * Structured editorial brief content stored as JSONB in article_briefs.key_takeaways.
   * Populated by GPT 1 V2 contract. Null for briefs generated before contract V2.
    * Contains rich fields: article_goal, recommended_outline, questions_to_answer,
    * facts_to_include, cautions_or_evidence_gaps, source_summary,
    * claim_verification_summary.
   */
  keyTakeaways: BriefReviewKeyTakeaways | null

  // Writer handoff (optional — may be absent if GPT 1 skipped it)
  handoff: BriefReviewHandoff | null

  // Sources (all rows for this brief — readable only in MVP)
  sources: BriefReviewSource[]

  // Claims (all rows for this brief — readable only in MVP)
  claims: BriefReviewClaim[]
}

/**
 * Structured editorial content from article_briefs.key_takeaways (JSONB).
 * Populated from GPT 1 V2 contract brief fields that don't have dedicated columns.
 */
export interface BriefReviewKeyTakeaways {
  article_goal: string | null
  recommended_outline: Array<{ heading: string; description: string | null }>
  questions_to_answer?: string[]
  facts_to_include?: string[]
  cautions_or_evidence_gaps?: string[]
  // Legacy keys kept for previously-generated briefs.
  key_questions?: string[]
  important_facts?: string[]
  cautions?: string[]
  source_summary: string | null
  claim_verification_summary: string | null
}

export interface BriefReviewHandoff {
  id: string
  handoffStatus: string
  handoffSummary: string | null
  writingInstructions: string | null
  imageDirection: string | null
  createdAt: string
  updatedAt: string
}

export interface BriefReviewSource {
  id: string
  title: string | null
  url: string | null
  publisher: string | null
  sourceType: string | null
  credibilityStatus: string | null
}

export interface BriefReviewClaim {
  id: string
  claimText: string
  claimType: string | null
  verificationStatus: string
  displayOrder: number | null
}

export type BriefReviewFetchResult =
  | { ok: true; data: BriefReviewData }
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
 * Load the latest article_briefs row for a content request, plus all
 * related writer_handoffs, sources, and claims.
 *
 * Query sequence:
 *   1. content_requests  → title + existence check
 *   2. article_briefs    → latest brief for this request
 *   3. writer_handoffs + sources + claims in parallel (brief-dependent)
 *
 * @param contentRequestId  UUID of the content_requests row.
 */
export async function fetchBriefForReview(
  contentRequestId: string,
): Promise<BriefReviewFetchResult> {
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

  // ── 2. Load latest article_brief ───────────────────────────────────────────
  const { data: briefRows, error: briefError } = await supabase
    .from('article_briefs')
    .select('id, brief_status, brief_summary, angle, audience, search_intent, seo_direction, key_takeaways, created_at, updated_at')
    .eq('content_request_id', contentRequestId)
    .order('created_at', { ascending: false })
    .limit(1)

  if (briefError) {
    return { ok: false, error: `Failed to load brief: ${briefError.message}` }
  }

  const briefRow = briefRows?.[0] ?? null
  if (!briefRow) {
    return {
      ok: false,
      error: 'No GPT 1 brief found for this content request. Run GPT 1 first.',
      notFound: false,
    }
  }

  const briefId = briefRow.id as string

  // ── 3. Load handoff + sources + claims in parallel ─────────────────────────
  const [handoffResult, sourcesResult, claimsResult] = await Promise.all([
    supabase
      .from('writer_handoffs')
      .select('id, handoff_status, handoff_summary, writing_instructions, image_direction, created_at, updated_at')
      .eq('content_request_id', contentRequestId)
      .order('created_at', { ascending: false })
      .limit(1),

    supabase
      .from('sources')
      .select('id, title, url, publisher, source_type, credibility_status')
      .eq('article_brief_id', briefId)
      .order('created_at', { ascending: true }),

    supabase
      .from('claims')
      .select('id, claim_text, claim_type, verification_status, display_order')
      .eq('article_brief_id', briefId)
      .order('display_order', { ascending: true, nullsFirst: false }),
  ])

  // ── 4. Map handoff ─────────────────────────────────────────────────────────
  const handoffRow = handoffResult.data?.[0] ?? null
  const handoff: BriefReviewHandoff | null = handoffRow
    ? {
        id: handoffRow.id as string,
        handoffStatus: handoffRow.handoff_status as string,
        handoffSummary: handoffRow.handoff_summary as string | null,
        writingInstructions: handoffRow.writing_instructions as string | null,
        imageDirection: handoffRow.image_direction as string | null,
        createdAt: handoffRow.created_at as string,
        updatedAt: handoffRow.updated_at as string,
      }
    : null

  // ── 5. Map sources ─────────────────────────────────────────────────────────
  const sources: BriefReviewSource[] = (sourcesResult.data ?? []).map((s) => ({
    id: s.id as string,
    title: s.title as string | null,
    url: s.url as string | null,
    publisher: s.publisher as string | null,
    sourceType: s.source_type as string | null,
    credibilityStatus: s.credibility_status as string | null,
  }))

  // ── 6. Map claims ──────────────────────────────────────────────────────────
  const claims: BriefReviewClaim[] = (claimsResult.data ?? []).map((c) => ({
    id: c.id as string,
    claimText: c.claim_text as string,
    claimType: c.claim_type as string | null,
    verificationStatus: (c.verification_status as string) ?? 'unverified',
    displayOrder: c.display_order as number | null,
  }))

  // ── 7. Return assembled data ───────────────────────────────────────────────
  return {
    ok: true,
    data: {
      briefId,
      contentRequestId,
      contentRequestTitle: requestRow.title as string,
      briefStatus: briefRow.brief_status as string,
      createdAt: briefRow.created_at as string,
      updatedAt: briefRow.updated_at as string,
      briefSummary: briefRow.brief_summary as string | null,
      angle: briefRow.angle as string | null,
      audience: briefRow.audience as string | null,
      searchIntent: briefRow.search_intent as string | null,
      seoDirection: briefRow.seo_direction as string | null,
      keyTakeaways: (briefRow.key_takeaways as BriefReviewKeyTakeaways | null) ?? null,
      handoff,
      sources,
      claims,
    },
  }
}
