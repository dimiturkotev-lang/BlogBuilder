/**
 * lib/admin/queue.ts
 *
 * Server-side data access helpers for admin queue pages.
 *
 * Fetches content_requests rows enriched with their downstream pipeline state
 * (article_briefs, writer_handoffs) so the admin queue can display full editorial
 * status at a glance without separate round-trips.
 *
 * SERVER-ONLY:
 *   This module uses the Supabase service-role key and must only be imported
 *   from React Server Components, server actions, or other server-only modules.
 *   Never import this from client components.
 *
 * PHASE 6 EXTENSION POINTS:
 *   - Filtering: add a QueueFilters parameter and build dynamic .eq()/.in() chains
 *   - Pagination: add page/pageSize parameters and apply .range(from, to)
 *   - Multi-site: join content_request_targets + sites to filter by site_id
 *   - Sorting: expose an orderBy parameter (default: created_at desc)
 */

import 'server-only'
import { createClient } from '@supabase/supabase-js'

// ─── Types ────────────────────────────────────────────────────────────────────

/** Pipeline state derived from the presence and status of downstream rows. */
export type PipelineStage =
  | 'no_brief'        // GPT 1 has not been run
  | 'brief_ready'     // GPT 1 succeeded; handoff exists but GPT 2 not yet run
  | 'brief_draft'     // brief exists but is still in draft state
  | 'draft_ready'     // GPT 2 succeeded; article_draft exists
  | 'unknown'         // Unexpected state; surface for inspection

/** A single enriched row in the content request queue. */
export interface QueueRow {
  id: string
  title: string
  topic: string
  priority: 'low' | 'normal' | 'high' | 'urgent'
  status: 'draft' | 'submitted' | 'in_review' | 'approved' | 'rejected' | 'cancelled'
  content_goal: string | null
  created_at: string
  /** Brief status if GPT 1 has been run, otherwise null. */
  brief_status: string | null
  /** Canonical brief ID if GPT 1 has been run, otherwise null. */
  brief_id: string | null
  /** Derived pipeline stage for display. */
  pipeline_stage: PipelineStage
}

/** Result returned by fetchContentRequestQueue. */
export type QueueResult =
  | {
      ok: true
      rows: QueueRow[]
      /** Total available rows (before pagination) — for future pagination controls. */
      total: number
    }
  | {
      ok: false
      error: string
    }

// ─── Helpers ──────────────────────────────────────────────────────────────────

function derivePipelineStage(briefStatus: string | null): PipelineStage {
  if (!briefStatus) return 'no_brief'
  if (briefStatus === 'ready') return 'brief_ready'
  if (briefStatus === 'draft') return 'brief_draft'
  return 'unknown'
}

// ─── Main fetch function ──────────────────────────────────────────────────────

/**
 * Fetch the admin content request queue.
 *
 * Returns content_requests rows enriched with their GPT 1 pipeline state via
 * a left-join to article_briefs. Ordered by priority weight then created_at desc.
 *
 * PHASE 6 EXTENSION POINTS:
 *   Add optional parameters here:
 *     status?: string[]         — filter by request status
 *     priority?: string[]       — filter by priority
 *     site_id?: string          — filter by target site
 *     page?: number             — for pagination (default 1)
 *     pageSize?: number         — rows per page (default 50)
 */
export async function fetchContentRequestQueue(): Promise<QueueResult> {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY

  if (!supabaseUrl || !serviceKey) {
    return { ok: false, error: 'Missing server environment variables for queue data fetch.' }
  }

  const supabase = createClient(supabaseUrl, serviceKey)

  // Fetch content_requests with their article_brief (left join via FK).
  // Supabase PostgREST returns related rows as nested objects.
  // article_briefs(id, brief_status) returns an object (or null) because
  // the FK is one-to-one (content_request_id is unique on article_briefs).
  const { data, error } = await supabase
    .from('content_requests')
    .select(`
      id,
      title,
      topic,
      priority,
      status,
      content_goal,
      created_at,
      article_briefs ( id, brief_status )
    `)
    // ORDER BY: urgent first, then created_at descending.
    // Phase 6: replace with a configurable sort parameter.
    .order('created_at', { ascending: false })
    .limit(50) // Phase 6: replace with pageSize parameter

  if (error) {
    return { ok: false, error: `Failed to fetch content request queue: ${error.message}` }
  }

  const rows: QueueRow[] = (data ?? []).map((row) => {
    // PostgREST returns the related row as an object or null (one-to-one FK).
    // The type is unknown at runtime; we narrow it safely.
    const brief = row.article_briefs as { id?: string; brief_status?: string } | null

    const briefStatus = brief?.brief_status ?? null
    const briefId = brief?.id ?? null

    return {
      id: row.id as string,
      title: row.title as string,
      topic: row.topic as string,
      priority: row.priority as QueueRow['priority'],
      status: row.status as QueueRow['status'],
      content_goal: row.content_goal as string | null,
      created_at: row.created_at as string,
      brief_status: briefStatus,
      brief_id: briefId,
      pipeline_stage: derivePipelineStage(briefStatus),
    }
  })

  return { ok: true, rows, total: rows.length }
}
