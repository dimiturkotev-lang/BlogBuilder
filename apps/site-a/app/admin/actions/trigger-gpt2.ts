'use server'

/**
 * app/admin/actions/trigger-gpt2.ts
 *
 * Phase 6 server action — GPT 2 Article Writing pipeline trigger.
 *
 * This is a thin 'use server' wrapper over the stable backend module
 * `lib/actions/gpt2-action.ts`. It adds the admin authentication layer
 * (session check + actorId extraction) that the backend module deliberately
 * omits. No OpenAI calls, no Supabase persistence, and no parsing logic
 * live here — all of that remains in the backend action module.
 *
 * HOW A FUTURE ADMIN PAGE CALLS THIS:
 *
 *   // In a Server Component — call from a <form> action or a button handler:
 *   import { triggerGpt2ForWriterHandoff } from '@/app/admin/actions/trigger-gpt2'
 *
 *   // From a React Server Component (RSC) page with a form:
 *   <form action={async (formData) => {
 *     'use server'
 *     const result = await triggerGpt2ForWriterHandoff({
 *       writerHandoffId: formData.get('writerHandoffId') as string,
 *     })
 *     if (!result.ok) console.error(result.error)
 *   }}>
 *     <input name="writerHandoffId" />
 *     <button type="submit">Run GPT 2</button>
 *   </form>
 *
 *   // OR from a Client Component via useTransition / useFormState:
 *   import { useFormState } from 'react-dom'
 *   const [state, action] = useFormState(triggerGpt2ForWriterHandoff, null)
 *
 * RETURN VALUE:
 *   Discriminate on `result.ok`:
 *     result.ok === false && result.phase === 'auth'       → unauthenticated/unauthorized
 *     result.ok === false && result.phase === 'validation' → bad input
 *     result.ok === false                                  → pipeline failure (see result.error + result.phase)
 *     result.ok === true                                   → success (see result.data)
 */

import { requireAdminSession, AdminAuthError } from '@/lib/admin/require-admin-session'
import { runGpt2ForWriterHandoff } from '@/lib/actions/gpt2-action'
import type { Gpt2RunResult } from '@/lib/actions/gpt2-action'

// ─── Input type ───────────────────────────────────────────────────────────────

/** Typed input for the GPT 2 server action. */
export interface TriggerGpt2Input {
  /** UUID of the writer_handoffs row to run GPT 2 for. */
  writerHandoffId: string
}

// ─── Output type ─────────────────────────────────────────────────────────────

/** Auth or validation failure, added by this wrapper layer. */
interface TriggerGpt2AuthFailure {
  ok: false
  error: string
  phase: 'auth' | 'validation'
}

/**
 * Full result union for the GPT 2 server action.
 * Extends `Gpt2RunResult` with `auth` and `validation` failure phases
 * that are added by this wrapper, not by the backend module.
 */
export type TriggerGpt2Result = Gpt2RunResult | TriggerGpt2AuthFailure

// ─── Server action ────────────────────────────────────────────────────────────

/**
 * Run the GPT 2 Article Writing pipeline for a writer handoff.
 *
 * Requires an active admin session (Supabase Auth cookie). The authenticated
 * user's UUID is forwarded to the backend as `actorId` for audit logging.
 *
 * @param input  Object containing the `writerHandoffId` UUID to process.
 * @returns      `TriggerGpt2Result` — discriminate on `result.ok`.
 */
export async function triggerGpt2ForWriterHandoff(
  input: TriggerGpt2Input,
): Promise<TriggerGpt2Result> {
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
  const writerHandoffId = input?.writerHandoffId?.trim()
  if (!writerHandoffId) {
    return {
      ok: false,
      error: 'writerHandoffId is required and must be a non-empty string.',
      phase: 'validation',
    }
  }

  // ── 3. Delegate to the stable backend module ───────────────────────────────
  // runGpt2ForWriterHandoff owns all OpenAI calls, Supabase persistence,
  // and pipeline error handling. This action only adds auth + input validation.
  return runGpt2ForWriterHandoff(writerHandoffId, actorId)
}
