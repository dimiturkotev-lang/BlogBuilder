'use server'

/**
 * app/admin/actions/trigger-gpt1.ts
 *
 * Phase 6 server action — GPT 1 Research & Brief pipeline trigger.
 *
 * This is a thin 'use server' wrapper over the stable backend module
 * `lib/actions/gpt1-action.ts`. It adds the admin authentication layer
 * (session check + actorId extraction) that the backend module deliberately
 * omits. No OpenAI calls, no Supabase persistence, and no parsing logic
 * live here — all of that remains in the backend action module.
 *
 * HOW A FUTURE ADMIN PAGE CALLS THIS:
 *
 *   // In a Server Component — call from a <form> action or a button handler:
 *   import { triggerGpt1ForContentRequest } from '@/app/admin/actions/trigger-gpt1'
 *
 *   // From a React Server Component (RSC) page with a form:
 *   <form action={async (formData) => {
 *     'use server'
 *     const result = await triggerGpt1ForContentRequest({
 *       contentRequestId: formData.get('contentRequestId') as string,
 *     })
 *     if (!result.ok) console.error(result.error)
 *   }}>
 *     <input name="contentRequestId" />
 *     <button type="submit">Run GPT 1</button>
 *   </form>
 *
 *   // OR from a Client Component via useTransition / useFormState:
 *   import { useFormState } from 'react-dom'
 *   const [state, action] = useFormState(triggerGpt1ForContentRequest, null)
 *
 * RETURN VALUE:
 *   Discriminate on `result.ok`:
 *     result.ok === false && result.phase === 'auth'       → unauthenticated/unauthorized
 *     result.ok === false && result.phase === 'validation' → bad input
 *     result.ok === false                                  → pipeline failure (see result.error + result.phase)
 *     result.ok === true                                   → success (see result.data)
 */

import { requireAdminSession, AdminAuthError } from '@/lib/admin/require-admin-session'
import { runGpt1ForContentRequest } from '@/lib/actions/gpt1-action'
import type { Gpt1RunResult } from '@/lib/actions/gpt1-action'

// ─── Input type ───────────────────────────────────────────────────────────────

/** Typed input for the GPT 1 server action. */
export interface TriggerGpt1Input {
  /** UUID of the content_requests row to run GPT 1 for. */
  contentRequestId: string
}

// ─── Output type ─────────────────────────────────────────────────────────────

/** Auth or validation failure, added by this wrapper layer. */
interface TriggerGpt1AuthFailure {
  ok: false
  error: string
  phase: 'auth' | 'validation'
}

/**
 * Full result union for the GPT 1 server action.
 * Extends `Gpt1RunResult` with `auth` and `validation` failure phases
 * that are added by this wrapper, not by the backend module.
 */
export type TriggerGpt1Result = Gpt1RunResult | TriggerGpt1AuthFailure

// ─── Server action ────────────────────────────────────────────────────────────

/**
 * Run the GPT 1 Research & Brief pipeline for a content request.
 *
 * Requires an active admin session (Supabase Auth cookie). The authenticated
 * user's UUID is forwarded to the backend as `actorId` for audit logging.
 *
 * @param input  Object containing the `contentRequestId` UUID to process.
 * @returns      `TriggerGpt1Result` — discriminate on `result.ok`.
 */
export async function triggerGpt1ForContentRequest(
  input: TriggerGpt1Input,
): Promise<TriggerGpt1Result> {
  // ── 1. Require admin session ───────────────────────────────────────────────
  let actorId: string
  try {
    const session = await requireAdminSession()
    actorId = session.actorId
  } catch (err) {
    const message =
      err instanceof AdminAuthError ? err.message : 'Admin authentication failed.'
    return { ok: false, error: message, phase: 'auth' }
  }

  // ── 2. Validate input ──────────────────────────────────────────────────────
  const contentRequestId = input?.contentRequestId?.trim()
  if (!contentRequestId) {
    return {
      ok: false,
      error: 'contentRequestId is required and must be a non-empty string.',
      phase: 'validation',
    }
  }

  // ── 3. Delegate to the stable backend module ───────────────────────────────
  // runGpt1ForContentRequest owns all OpenAI calls, Supabase persistence,
  // and pipeline error handling. This action only adds auth + input validation.
  return runGpt1ForContentRequest(contentRequestId, actorId)
}
