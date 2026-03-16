/**
 * lib/admin/request-detail.ts
 *
 * Server-side data access helper for the content request detail page.
 *
 * Runs a set of parallel Supabase queries to load all sections of the detail
 * view without chaining sequential round-trips:
 *   - The content request row itself + target sites
 *   - The latest article_brief row for that request
 *   - Source count for the brief
 *   - Claims grouped by verification_status for the brief
 *   - The associated writer_handoff row (if GPT 1 has been run)
 *
 * SERVER-ONLY:
 *   Uses the service-role key. Import only from RSC pages or server-only modules.
 *
 * PHASE 6 EXTENSION POINTS:
 *   - Add article_drafts / article_versions query for the GPT 2 panel.
 *   - Add editorial approval log query for the approval history panel.
 *   - Add layout assignment for the layout selection panel.
 */

import 'server-only'
import { createClient } from '@supabase/supabase-js'

// ─── Types ────────────────────────────────────────────────────────────────────

export interface RequestTarget {
  id: string
  site_id: string
  target_locale: string | null
  target_status: 'pending' | 'in_progress' | 'complete' | 'skipped'
  /** Site slug — populated if the sites join succeeds. */
  site_slug: string | null
  site_name: string | null
}

export interface ClaimStatusCount {
  verification_status: string
  count: number
}

/** A single source row fetched for human-readable display in the brief panel. */
export interface SourceItem {
  id: string
  title: string | null
  url: string | null
  publisher: string | null
  source_type: string | null
  credibility_status: string | null
}

/** A single claim fetched for human-readable display in the brief panel. */
export interface ClaimItem {
  id: string
  claim_text: string
  claim_type: string | null
  verification_status: string
}

export interface BriefDetail {
  id: string
  brief_status: string
  brief_summary: string | null
  angle: string | null
  audience: string | null
  search_intent: string | null
  seo_direction: string | null
  created_at: string
  source_count: number
  /** Up to 5 source rows for human-readable display. */
  sources: SourceItem[]
  claim_counts: ClaimStatusCount[]
  /** Up to 10 claim rows for human-readable display, ordered by display_order. */
  topClaims: ClaimItem[]
}

export interface HandoffDetail {
  id: string
  handoff_status: string
  handoff_summary: string | null
  writing_instructions: string | null
  image_direction: string | null
  created_at: string
}

export interface DraftDetail {
  id: string
  draft_status: string
  title: string
  slug: string
  excerpt: string | null
  seo_title: string | null
  seo_description: string | null
  seo_keywords: string[] | null
  /**
   * Count of top-level blocks or sections in body_structured.
   * Null if the shape is unrecognised (e.g. a bare object with neither a
   * `blocks` nor a `sections` array at the root).
   * We compute this server-side so we never ship raw JSON to the UI.
   */
  body_block_count: number | null
  /** True when featured_image_plan is present and non-empty. */
  has_featured_image_plan: boolean
  current_version_number: number
  /** UUID of the writer_handoffs row used to generate this draft. */
  writer_handoff_id: string | null
  created_at: string
  updated_at: string
}

export interface VersionDetail {
  id: string
  version_number: number
  version_status: string
  title: string
  slug: string
  excerpt: string | null
  seo_title: string | null
  seo_description: string | null
  seo_keywords: string[] | null
  body_block_count: number | null
  has_featured_image_plan: boolean
  version_notes: string | null
  final_approval_status: 'pending' | 'approved' | 'rejected' | 'revision_requested' | null
  final_approval_at: string | null
  publish_job_id: string | null
  publish_job_status: 'queued' | 'running' | 'completed' | 'failed' | 'cancelled' | 'skipped' | null
  publish_job_created_at: string | null
  created_at: string
}

interface FinalApprovalRow {
  approval_status: 'pending' | 'approved' | 'rejected' | 'revision_requested'
  approved_at: string | null
  rejected_at: string | null
  created_at: string
}

interface PublishJobRow {
  id: string
  job_status: 'queued' | 'running' | 'completed' | 'failed' | 'cancelled' | 'skipped'
  created_at: string
}

export interface ContentRequestDetail {
  id: string
  title: string
  topic: string
  content_goal: string | null
  priority: 'low' | 'normal' | 'high' | 'urgent'
  status: 'draft' | 'submitted' | 'in_review' | 'approved' | 'rejected' | 'cancelled'
  notes: string | null
  created_at: string
  updated_at: string
  targets: RequestTarget[]
  /** Latest GPT 1 brief — null if GPT 1 has never been run. */
  brief: BriefDetail | null
  /** Latest writer handoff — null if GPT 1 output didn't include one or it was cleared. */
  handoff: HandoffDetail | null
  /** Latest article_drafts row — null if GPT 2 has never been run. */
  draft: DraftDetail | null
  /**
   * Latest article_versions row belonging to the latest draft.
   * Null when no draft exists or no version has been persisted yet.
   */
  latestVersion: VersionDetail | null
}

export type RequestDetailResult =
  | { ok: true; detail: ContentRequestDetail }
  | { ok: false; error: string; notFound?: boolean }

// ─── Helpers ─────────────────────────────────────────────────────────────────

/**
 * Count top-level content blocks in a body_structured JSONB value.
 *
 * The GPT 2 pipeline persists `body_structured` as either:
 *   - An array of block objects (root-level blocks)
 *   - An object with a `sections` or `blocks` array property
 *
 * We count on the server and expose only the number to the UI so
 * we never ship large raw JSON blobs to client components.
 */
function countBodyBlocks(bodyStructured: unknown): number | null {
  if (!bodyStructured || typeof bodyStructured !== 'object') return null
  if (Array.isArray(bodyStructured)) return bodyStructured.length
  const obj = bodyStructured as Record<string, unknown>
  if (Array.isArray(obj.sections)) return (obj.sections as unknown[]).length
  if (Array.isArray(obj.blocks)) return (obj.blocks as unknown[]).length
  return null
}

function makeClient() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!supabaseUrl || !serviceKey) return null
  return createClient(supabaseUrl, serviceKey)
}

// ─── Main fetch ───────────────────────────────────────────────────────────────

/**
 * Fetch all data required for the content request detail page.
 *
 * Runs the core queries in parallel where there are no FK dependencies,
 * then sequences brief-dependent queries (sources/claims/handoff).
 *
 * @param id  UUID of the content_request row.
 */
export async function fetchRequestDetail(id: string): Promise<RequestDetailResult> {
  const supabase = makeClient()
  if (!supabase) {
    return { ok: false, error: 'Missing server environment variables.' }
  }

  // ── 1. Load content request + targets (one query, parallel with nothing else yet) ───
  const { data: requestData, error: requestError } = await supabase
    .from('content_requests')
    .select(`
      id,
      title,
      topic,
      content_goal,
      priority,
      status,
      notes,
      created_at,
      updated_at,
      content_request_targets (
        id,
        site_id,
        target_locale,
        target_status,
        sites ( slug, name )
      )
    `)
    .eq('id', id)
    .single()

  if (requestError) {
    const notFound = requestError.code === 'PGRST116'
    return {
      ok: false,
      error: notFound
        ? 'Content request not found.'
        : `Failed to load content request: ${requestError.message}`,
      notFound,
    }
  }

  // ── 2. Load article_brief + handoff + latest draft in parallel ─────────────
  const [briefResult, handoffResult, draftResult] = await Promise.all([
    supabase
      .from('article_briefs')
      .select('id, brief_status, brief_summary, angle, audience, search_intent, seo_direction, created_at')
      .eq('content_request_id', id)
      .maybeSingle(),

    supabase
      .from('writer_handoffs')
      .select('id, handoff_status, handoff_summary, writing_instructions, image_direction, created_at')
      .eq('content_request_id', id)
      .maybeSingle(),

    supabase
      .from('article_drafts')
      .select('id, draft_status, title, slug, excerpt, seo_title, seo_description, seo_keywords, body_structured, featured_image_plan, current_version_number, writer_handoff_id, created_at, updated_at')
      .eq('content_request_id', id)
      .order('created_at', { ascending: false })
      .limit(1),
  ])

  let brief: BriefDetail | null = null

  if (briefResult.data) {
    const briefRow = briefResult.data
    const briefId = briefRow.id as string

    // ── 3. Load sources + claims in parallel (brief-dependent) ─────────────
    const [sourcesResult, claimsResult] = await Promise.all([
      supabase
        .from('sources')
        .select('id, title, url, publisher, source_type, credibility_status')
        .eq('article_brief_id', briefId)
        .order('created_at', { ascending: true })
        .limit(5),

      supabase
        .from('claims')
        .select('id, claim_text, claim_type, verification_status')
        .eq('article_brief_id', briefId)
        .order('display_order', { ascending: true, nullsFirst: false })
        .limit(10),
    ])

    // Tally claim verification statuses.
    const claimCountMap: Record<string, number> = {}
    for (const claim of claimsResult.data ?? []) {
      const vs = (claim.verification_status as string) ?? 'unknown'
      claimCountMap[vs] = (claimCountMap[vs] ?? 0) + 1
    }
    const claim_counts: ClaimStatusCount[] = Object.entries(claimCountMap).map(
      ([verification_status, count]) => ({ verification_status, count }),
    )

    const sources: SourceItem[] = (sourcesResult.data ?? []).map((s) => ({
      id: s.id as string,
      title: s.title as string | null,
      url: s.url as string | null,
      publisher: s.publisher as string | null,
      source_type: s.source_type as string | null,
      credibility_status: s.credibility_status as string | null,
    }))

    const topClaims: ClaimItem[] = (claimsResult.data ?? []).map((c) => ({
      id: c.id as string,
      claim_text: c.claim_text as string,
      claim_type: c.claim_type as string | null,
      verification_status: (c.verification_status as string) ?? 'unknown',
    }))

    brief = {
      id: briefId,
      brief_status: briefRow.brief_status as string,
      brief_summary: briefRow.brief_summary as string | null,
      angle: briefRow.angle as string | null,
      audience: briefRow.audience as string | null,
      search_intent: briefRow.search_intent as string | null,
      seo_direction: briefRow.seo_direction as string | null,
      created_at: briefRow.created_at as string,
      source_count: sourcesResult.data?.length ?? 0,
      sources,
      claim_counts,
      topClaims,
    }
  }

  // ── 4. Load latest article_version (draft-dependent) ─────────────────────
  let latestVersion: VersionDetail | null = null
  const draftRow = draftResult.data?.[0] ?? null
  if (draftRow) {
    const [versionResult, approvalResult, publishResult] = await Promise.all([
      supabase
        .from('article_versions')
        .select('id, version_number, version_status, title, slug, excerpt, seo_title, seo_description, seo_keywords, body_structured, featured_image_plan, version_notes, created_at')
        .eq('article_draft_id', draftRow.id)
        .order('version_number', { ascending: false })
        .limit(1),
      supabase
        .from('approvals')
        .select('approval_status, approved_at, rejected_at, created_at')
        .eq('article_draft_id', draftRow.id)
        .eq('approval_stage', 'final')
        .order('created_at', { ascending: false })
        .limit(1),
      supabase
        .from('publish_jobs')
        .select('id, job_status, created_at')
        .eq('article_draft_id', draftRow.id)
        .order('created_at', { ascending: false })
        .limit(1),
    ])

    const versionRows = versionResult.data
    const latestApproval = (approvalResult.data?.[0] ?? null) as FinalApprovalRow | null
    const latestPublish = (publishResult.data?.[0] ?? null) as PublishJobRow | null

    const versionData = versionRows?.[0] ?? null
    if (versionData) {
      latestVersion = {
        id: versionData.id as string,
        version_number: versionData.version_number as number,
        version_status: versionData.version_status as string,
        title: versionData.title as string,
        slug: versionData.slug as string,
        excerpt: versionData.excerpt as string | null,
        seo_title: versionData.seo_title as string | null,
        seo_description: versionData.seo_description as string | null,
        seo_keywords: versionData.seo_keywords as string[] | null,
        body_block_count: countBodyBlocks(versionData.body_structured),
        has_featured_image_plan: !!versionData.featured_image_plan,
        version_notes: versionData.version_notes as string | null,
        final_approval_status: latestApproval?.approval_status ?? null,
        final_approval_at: latestApproval?.approved_at ?? latestApproval?.rejected_at ?? latestApproval?.created_at ?? null,
        publish_job_id: latestPublish?.id ?? null,
        publish_job_status: latestPublish?.job_status ?? null,
        publish_job_created_at: latestPublish?.created_at ?? null,
        created_at: versionData.created_at as string,
      }
    }
  }

  // ── 5. Map targets ────────────────────────────────────────────────────────
  const rawTargets = (requestData.content_request_targets ?? []) as Array<{
    id: string
    site_id: string
    target_locale: string | null
    target_status: string
    sites: { slug?: string; name?: string } | null
  }>

  const targets: RequestTarget[] = rawTargets.map((t) => ({
    id: t.id,
    site_id: t.site_id,
    target_locale: t.target_locale,
    target_status: t.target_status as RequestTarget['target_status'],
    site_slug: t.sites?.slug ?? null,
    site_name: t.sites?.name ?? null,
  }))

  // ── 6. Map handoff ────────────────────────────────────────────────────────
  let handoff: HandoffDetail | null = null
  if (handoffResult.data) {
    const h = handoffResult.data
    handoff = {
      id: h.id as string,
      handoff_status: h.handoff_status as string,
      handoff_summary: h.handoff_summary as string | null,
      writing_instructions: h.writing_instructions as string | null,
      image_direction: h.image_direction as string | null,
      created_at: h.created_at as string,
    }
  }

  // ── 7. Map draft ─────────────────────────────────────────────────────────
  let draft: DraftDetail | null = null
  if (draftRow) {
    draft = {
      id: draftRow.id as string,
      draft_status: draftRow.draft_status as string,
      title: draftRow.title as string,
      slug: draftRow.slug as string,
      excerpt: draftRow.excerpt as string | null,
      seo_title: draftRow.seo_title as string | null,
      seo_description: draftRow.seo_description as string | null,
      seo_keywords: draftRow.seo_keywords as string[] | null,
      body_block_count: countBodyBlocks(draftRow.body_structured),
      has_featured_image_plan: !!draftRow.featured_image_plan,
      current_version_number: draftRow.current_version_number as number,
      writer_handoff_id: draftRow.writer_handoff_id as string | null,
      created_at: draftRow.created_at as string,
      updated_at: draftRow.updated_at as string,
    }
  }

  return {
    ok: true,
    detail: {
      id: requestData.id as string,
      title: requestData.title as string,
      topic: requestData.topic as string,
      content_goal: requestData.content_goal as string | null,
      priority: requestData.priority as ContentRequestDetail['priority'],
      status: requestData.status as ContentRequestDetail['status'],
      notes: requestData.notes as string | null,
      created_at: requestData.created_at as string,
      updated_at: requestData.updated_at as string,
      targets,
      brief,
      handoff,
      draft,
      latestVersion,
    },
  }
}
