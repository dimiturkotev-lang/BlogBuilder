'use server'

/**
 * app/admin/actions/create-content-request.ts
 *
 * Phase 6 server action — Create a new content request + target(s).
 *
 * This is the canonical entry point for persisting a new writing request from
 * the admin form. It runs in two sequential DB writes:
 *   1. Insert into `content_requests` (the editorial record itself).
 *   2. Insert into `content_request_targets` (one row per selected site).
 *
 * AUTH:
 *   Requires an active admin session. The authenticated user's UUID is stored
 *   in `requested_by` so the request is attributable for audit purposes.
 *
 * GPT CONNECTION:
 *   This action does NOT trigger GPT 1. It only persists the request record.
 *   After creation the admin is redirected to /admin/content-requests/[id]
 *   where the RunGpt1Button can be used to start the pipeline.
 *
 * RETURN VALUE:
 *   Discriminate on `result.ok`:
 *     result.ok === false && result.phase === 'auth'       → unauthenticated
 *     result.ok === false && result.phase === 'validation' → bad form input
 *     result.ok === false && result.phase === 'persist'    → DB write failure
 *     result.ok === true                                   → success — use result.contentRequestId to redirect
 */

import { createClient } from '@supabase/supabase-js'
import { requireAdminSession, AdminAuthError } from '@/lib/admin/require-admin-session'

// ─── Input type ───────────────────────────────────────────────────────────────

export interface CreateContentRequestInput {
  /** Working title for the article / editorial record. Required. */
  title: string
  /** Research seed / topic instruction passed to GPT 1. Required. */
  topic: string
  /** Editorial intent descriptor (e.g. inform, convert, educate). Optional. */
  content_goal: string
  /** Scheduling priority. Defaults to 'normal'. */
  priority: 'low' | 'normal' | 'high' | 'urgent'
  /**
   * Site UUIDs to attach as targets.
   * At least one site must be selected. Each becomes a `content_request_targets` row.
   */
  site_ids: string[]
  /** Optional internal notes / business intent. Stored in `content_requests.notes`. */
  notes: string
}

// ─── Result types ─────────────────────────────────────────────────────────────

export interface CreateRequestSuccess {
  ok: true
  /** UUID of the newly created content_requests row — redirect to /admin/content-requests/[id]. */
  contentRequestId: string
}

export interface CreateRequestFailure {
  ok: false
  error: string
  /** Field-level validation errors keyed by form field name. */
  fieldErrors?: Partial<Record<keyof CreateContentRequestInput, string>>
  /** Phase where the failure occurred. */
  phase: 'auth' | 'validation' | 'persist'
}

export type CreateContentRequestResult = CreateRequestSuccess | CreateRequestFailure

// ─── Validation ───────────────────────────────────────────────────────────────

function validate(
  input: CreateContentRequestInput,
): { valid: true } | { valid: false; fieldErrors: Partial<Record<keyof CreateContentRequestInput, string>>; error: string } {
  const fieldErrors: Partial<Record<keyof CreateContentRequestInput, string>> = {}

  const title = input.title.trim()
  const topic = input.topic.trim()

  if (!title) {
    fieldErrors.title = 'Title is required.'
  } else if (title.length > 500) {
    fieldErrors.title = 'Title must be 500 characters or fewer.'
  }

  if (!topic) {
    fieldErrors.topic = 'Topic / brief description is required.'
  } else if (topic.length > 5000) {
    fieldErrors.topic = 'Topic must be 5,000 characters or fewer.'
  }

  const validPriorities = ['low', 'normal', 'high', 'urgent'] as const
  if (!validPriorities.includes(input.priority)) {
    fieldErrors.priority = 'Invalid priority value.'
  }

  if (!Array.isArray(input.site_ids) || input.site_ids.length === 0) {
    fieldErrors.site_ids = 'Select at least one target site.'
  }

  if (input.content_goal && input.content_goal.length > 1000) {
    fieldErrors.content_goal = 'Content goal must be 1,000 characters or fewer.'
  }

  if (input.notes && input.notes.length > 5000) {
    fieldErrors.notes = 'Notes must be 5,000 characters or fewer.'
  }

  if (Object.keys(fieldErrors).length > 0) {
    return { valid: false, fieldErrors, error: 'Please fix the highlighted fields.' }
  }

  return { valid: true }
}

// ─── Server action ────────────────────────────────────────────────────────────

/**
 * Create a new content request and one or more target site rows.
 *
 * Requires an active admin session (Supabase Auth cookie). Returns the UUID
 * of the created request on success so the caller can redirect.
 *
 * @param input  Validated form fields from the "New Writing Request" form.
 */
export async function createContentRequest(
  input: CreateContentRequestInput,
): Promise<CreateContentRequestResult> {
  // ── 1. Auth ──────────────────────────────────────────────────────────────
  let actorId: string
  try {
    const session = await requireAdminSession()
    actorId = session.actorId
  } catch (err) {
    if (err instanceof AdminAuthError) {
      return { ok: false, error: 'Session expired or insufficient permissions. Please sign in again.', phase: 'auth' }
    }
    throw err
  }

  // ── 2. Validate ───────────────────────────────────────────────────────────
  const validation = validate(input)
  if (!validation.valid) {
    return {
      ok: false,
      error: validation.error,
      fieldErrors: validation.fieldErrors,
      phase: 'validation',
    }
  }

  // ── 3. Persist ────────────────────────────────────────────────────────────
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY

  if (!supabaseUrl || !serviceRoleKey) {
    return { ok: false, error: 'Server configuration error. Contact the system administrator.', phase: 'persist' }
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  })

  // 3a. Insert the content_requests row --------------------------
  const { data: requestRow, error: requestError } = await supabase
    .from('content_requests')
    .insert({
      requested_by: actorId,
      title: input.title.trim(),
      topic: input.topic.trim(),
      content_goal: input.content_goal.trim() || null,
      priority: input.priority,
      status: 'draft',
      notes: input.notes.trim() || null,
    })
    .select('id')
    .single()

  if (requestError || !requestRow) {
    console.error('[createContentRequest] insert content_requests error:', requestError?.message)
    return {
      ok: false,
      error: 'Failed to save the content request. Please try again.',
      phase: 'persist',
    }
  }

  const contentRequestId: string = requestRow.id

  // 3b. Insert content_request_targets rows ----------------------
  const targetRows = input.site_ids.map((site_id) => ({
    content_request_id: contentRequestId,
    site_id,
    target_status: 'pending' as const,
  }))

  const { error: targetsError } = await supabase
    .from('content_request_targets')
    .insert(targetRows)

  if (targetsError) {
    // The request row was created — log but still return the ID.
    // The admin can add targets manually if needed. This keeps the DB in a
    // usable state rather than attempting a partial rollback.
    console.error('[createContentRequest] insert content_request_targets error:', targetsError.message)
    return {
      ok: false,
      error: 'Request was saved but target sites could not be attached. Please refresh and check the request detail page.',
      phase: 'persist',
    }
  }

  return { ok: true, contentRequestId }
}
