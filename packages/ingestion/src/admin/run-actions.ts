/**
 * Backend/admin callable action layer for GPT 1 and GPT 2 pipeline operations.
 *
 * This module is the entry point that Phase 6 admin panel server actions call.
 * It provides one function per user-facing operation:
 *
 *   startGpt1Run    — submit a new GPT 1 payload (first-run path).
 *   startGpt2Run    — submit a new GPT 2 payload (first-run path).
 *   retryGpt1Run    — re-submit the original GPT 1 payload after a failure.
 *   retryGpt2Run    — re-submit the original GPT 2 payload after a failure.
 *   regenerateGpt1  — ingest a brand-new GPT 1 output after a brief reset.
 *   regenerateGpt2  — ingest a brand-new GPT 2 output as a new draft version.
 *
 * ─── How Phase 6 admin screens call this layer ────────────────────────────────
 *
 * Every Next.js server action (or API route handler) in the admin panel follows
 * the same three-step pattern:
 *
 *   import { startGpt1Run } from '@shelly/ingestion/admin'
 *   import { createClient } from '@supabase/supabase-js'
 *
 *   // 1. Create the service-role client on the server side only.
 *   const client = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)
 *
 *   // 2. Call the action.
 *   const result = await startGpt1Run(client, { content_request_id, payload }, actorId)
 *
 *   // 3. Respond based on the discriminated result.
 *   if (result.action_blocked) {
 *     return { error: result.guard.reason }     // pre-flight blocked it; no DB change
 *   }
 *   if (!result.result.success) {
 *     return { error: result.result.message }   // orchestrator rejected/failed
 *   }
 *   return { data: result.result.data }         // success — IDs of created rows
 *
 * ─── Retry vs regeneration distinction ──────────────────────────────────────
 *
 * RETRY (identical payload, idempotent):
 *   Re-submit the original payload byte-for-byte. The idempotency layer detects
 *   whether rows were already written and acts accordingly:
 *     - If the failed run left no rows → new_ingestion proceeds.
 *     - If rows somehow exist → duplicate_retry no-op (safe).
 *   The `last_run_status` field drives the pre-flight guard; the action is blocked
 *   if the last run already succeeded (retry would serve no purpose).
 *
 * REGENERATION (new AI output, new ingestion, history preserved):
 *   A genuinely new GPT payload from a fresh AI call. The payload must carry a
 *   new `run_id`. For GPT 1, the existing brief must be reset first (enforced by
 *   the `brief_was_reset` flag + a live DB re-check). For GPT 2, `force_new_version`
 *   must be true in the payload so a new draft is created alongside existing ones.
 *
 * ─── Guard/safety layers ─────────────────────────────────────────────────────
 *
 * Each action enforces at least one of:
 *   - Pre-flight guard (synchronous) — evaluateRetryEligibility / brief_was_reset flag.
 *   - DB-state guard (async)         — prepareGpt1Regeneration / prepareGpt2Regeneration.
 *   - Orchestrator-level guard       — idempotency layer, FK checks, Zod validation.
 *
 * ─── Do not call from ────────────────────────────────────────────────────────
 *
 *   - Public website page code (apps/site-a, apps/site-b)
 *   - packages/rendering
 *   - Client components without a server action / API route boundary
 *
 * Security: callers must supply a service-role Supabase client. This module has
 * no opinion about how the client is constructed or secured beyond that contract.
 */

import type { SupabaseClient } from '@supabase/supabase-js'
import { ingestGpt1 } from '../orchestrators/ingest-gpt1.js'
import { ingestGpt2 } from '../orchestrators/ingest-gpt2.js'
import type { Gpt1IngestResult } from '../orchestrators/ingest-gpt1.js'
import type { Gpt2IngestResult } from '../orchestrators/ingest-gpt2.js'
import {
  evaluateRetryEligibility,
  prepareGpt1Regeneration,
  prepareGpt2Regeneration,
  validateGpt2Preflight,
} from './actions.js'
import type {
  StartGpt1RunInput,
  StartGpt2RunInput,
  RetryGpt1RunInput,
  RetryGpt2RunInput,
  RegenerateGpt1Input,
  RegenerateGpt2Input,
  RunActionResult,
} from './types.js'

// ─── GPT 1: start run ────────────────────────────────────────────────────────

/**
 * Submit a new GPT 1 output payload for ingestion (first-run path).
 *
 * Delegates directly to the ingestGpt1 orchestrator — no editorial guard is
 * applied because this is the first attempt. The orchestrator handles all
 * validation, FK checks, and idempotency internally.
 *
 * If an identical payload was already ingested (same run_id or payload hash),
 * the orchestrator returns `outcome: 'duplicate_retry'` — no rows are written,
 * and the existing brief/handoff IDs are returned. This is safe and expected.
 *
 * @param client  Service-role Supabase client (server-side only).
 * @param input   Typed action input — see StartGpt1RunInput.
 * @param actor   UUID of the admin user triggering this run; null = automated.
 *
 * Phase 6 admin usage:
 *   const result = await startGpt1Run(client, { content_request_id, payload }, actorId)
 *   if (result.action_blocked) { /* start path never blocks — defensive only *\/ }
 *   if (!result.result.success) { render error badge with result.result.message }
 *   else { render success; show result.result.data.brief_id }
 */
export async function startGpt1Run(
  client: SupabaseClient,
  input: StartGpt1RunInput,
  actor?: string | null,
): Promise<RunActionResult<Gpt1IngestResult>> {
  const result = await ingestGpt1(client, input.payload, actor)
  return { action_blocked: false, result }
}

// ─── GPT 2: start run ────────────────────────────────────────────────────────

/**
 * Submit a new GPT 2 output payload for ingestion (first-run path).
 *
 * `input.payload` must contain a `handoff_id` field that matches `input.handoff_id`.
 * The orchestrator verifies this FK linkage internally.
 *
 * @param client  Service-role Supabase client.
 * @param input   Typed action input — see StartGpt2RunInput.
 * @param actor   UUID of the admin user triggering this run; null = automated.
 *
 * Phase 6 admin usage:
 *   const result = await startGpt2Run(client, { content_request_id, handoff_id, payload }, actorId)
 *   if (!result.action_blocked && result.result.success) {
 *     show result.result.data.draft_id and result.result.data.version_id
 *   }
 */
export async function startGpt2Run(
  client: SupabaseClient,
  input: StartGpt2RunInput,
  actor?: string | null,
): Promise<RunActionResult<Gpt2IngestResult>> {
  const preflight = await validateGpt2Preflight(client, {
    content_request_id: input.content_request_id,
    handoff_id: input.handoff_id,
    trigger_source: 'packages/ingestion/src/admin/run-actions.ts:startGpt2Run',
  })
  if (!preflight.guard.allowed) {
    return {
      action_blocked: true,
      guard: preflight.guard,
    }
  }

  const result = await ingestGpt2(client, input.payload, actor)
  return { action_blocked: false, result }
}

// ─── GPT 1: retry failed run ─────────────────────────────────────────────────

/**
 * Re-submit the original GPT 1 payload after a failed run.
 *
 * Pre-flight: evaluates retry eligibility from `input.last_run_status`.
 * The action is blocked if:
 *   - The last run already succeeded (retry would be a no-op duplicate_retry).
 *   - The last run was already a duplicate_retry (another retry would also no-op).
 *
 * When the guard passes, the original payload is re-submitted verbatim. The
 * idempotency layer determines the actual outcome:
 *   - If the failed run left no DB rows → new_ingestion proceeds.
 *   - If rows somehow exist → duplicate_retry no-op (safe).
 *
 * CRITICAL: do not modify `original_payload` before calling this. Any change
 * alters the payload hash, making this a de-facto regeneration rather than a retry.
 * Use `regenerateGpt1` for intentional new outputs.
 *
 * @param client  Service-role Supabase client.
 * @param input   Typed action input — see RetryGpt1RunInput.
 * @param actor   UUID of the admin user triggering the retry; null = automated.
 *
 * Phase 6 admin usage:
 *   // Load the most recent run record and pass its status:
 *   const status = lastRun?.status ?? null
 *   const result = await retryGpt1Run(client, { content_request_id, original_payload, last_run_status: status }, actorId)
 *   if (result.action_blocked) { disable retry button; show result.guard.reason as tooltip }
 */
export async function retryGpt1Run(
  client: SupabaseClient,
  input: RetryGpt1RunInput,
  actor?: string | null,
): Promise<RunActionResult<Gpt1IngestResult>> {
  const guard = evaluateRetryEligibility(input.last_run_status, 'gpt1')
  if (!guard.allowed) {
    return { action_blocked: true, guard }
  }

  const result = await ingestGpt1(client, input.original_payload, actor)
  return { action_blocked: false, result }
}

// ─── GPT 2: retry failed run ─────────────────────────────────────────────────

/**
 * Re-submit the original GPT 2 payload after a failed run.
 *
 * Same semantics and pre-flight guard as retryGpt1Run — see that function's
 * documentation for the detailed contract.
 *
 * @param client  Service-role Supabase client.
 * @param input   Typed action input — see RetryGpt2RunInput.
 * @param actor   UUID of the admin user triggering the retry; null = automated.
 */
export async function retryGpt2Run(
  client: SupabaseClient,
  input: RetryGpt2RunInput,
  actor?: string | null,
): Promise<RunActionResult<Gpt2IngestResult>> {
  const guard = evaluateRetryEligibility(input.last_run_status, 'gpt2')
  if (!guard.allowed) {
    return { action_blocked: true, guard }
  }

  const result = await ingestGpt2(client, input.original_payload, actor)
  return { action_blocked: false, result }
}

// ─── GPT 1: regenerate ───────────────────────────────────────────────────────

/**
 * Ingest the output of a brand-new GPT 1 call (deliberate regeneration path).
 *
 * GPT 1 regeneration has a mandatory two-step protocol:
 *   Step A — Editorial reset: the existing brief row must be reset (cleared) via
 *             the editorial workflow *before* this action is called. The ingestion
 *             layer enforces one brief per content_request; without a reset, the
 *             orchestrator will reject with `error_code: 'brief_already_exists'`.
 *   Step B — This action: submit the new GPT 1 output with `brief_was_reset: true`
 *             to confirm that Step A was completed.
 *
 * Guard layers applied (in order):
 *   1. `brief_was_reset` flag — hard-blocks if false; no DB query is made.
 *   2. `prepareGpt1Regeneration` — live DB re-check. Blocks if the brief is still
 *      present and not reset (i.e. Step A somehow didn't complete). This catches
 *      race conditions or human error even when the flag is true.
 *   3. `ingestGpt1` orchestrator — full validation + idempotency pipeline.
 *
 * `input.new_payload` must carry a fresh `run_id` (use `suggested_run_id` from
 * the prior `prepareGpt1Regeneration` call for audit traceability).
 *
 * @param client  Service-role Supabase client.
 * @param input   Typed action input — see RegenerateGpt1Input.
 * @param actor   UUID of the admin user triggering regeneration; null = automated.
 *
 * Phase 6 admin flow:
 *   1. Call `prepareGpt1Regeneration(client, content_request_id)`.
 *   2. If `context.requires_brief_reset: true`, show two-step confirmation UI.
 *   3. Admin resets the brief via the editorial workflow action.
 *   4. Trigger a new GPT 1 call, using `context.suggested_run_id` as `run_id`.
 *   5. Call: await regenerateGpt1(client, { content_request_id, new_payload, brief_was_reset: true }, actorId)
 */
export async function regenerateGpt1(
  client: SupabaseClient,
  input: RegenerateGpt1Input,
  actor?: string | null,
): Promise<RunActionResult<Gpt1IngestResult>> {
  // Guard layer 1: explicit safety flag — reject immediately if not set.
  // This prevents accidental calls where the caller forgot to perform the brief reset.
  if (!input.brief_was_reset) {
    return {
      action_blocked: true,
      guard: {
        allowed: false,
        reason:
          'GPT 1 regeneration requires the existing brief to be reset first via the ' +
          'editorial workflow. Set `brief_was_reset: true` only after that step completes. ' +
          'The ingestion orchestrator would also reject this payload (brief_already_exists), ' +
          'but this guard prevents the unnecessary DB call entirely.',
      },
    }
  }

  // Guard layer 2: live DB re-check. Confirms the brief was actually reset,
  // not just asserted to be reset. This catches race conditions and manual errors.
  const guardResult = await prepareGpt1Regeneration(client, input.content_request_id)
  if (!guardResult.guard.allowed) {
    // Brief is approved — still blocked regardless of brief_was_reset flag.
    return { action_blocked: true, guard: guardResult.guard }
  }
  if (guardResult.context?.requires_brief_reset) {
    // Brief exists and is not cleared — Step A was not completed before calling this.
    return {
      action_blocked: true,
      guard: {
        allowed: false,
        reason:
          `The existing brief for content_request "${input.content_request_id}" has not been ` +
          `reset yet (current status: "${guardResult.context.current_brief_status ?? 'unknown'}"). ` +
          'Complete the editorial brief-reset step before submitting the new GPT 1 output.',
        blocking_status: guardResult.context.current_brief_status ?? undefined,
      },
    }
  }

  // Guard layer 3: full orchestrator pipeline — validation, FK checks, idempotency.
  const result = await ingestGpt1(client, input.new_payload, actor)
  return { action_blocked: false, result }
}

// ─── GPT 2: regenerate ───────────────────────────────────────────────────────

/**
 * Ingest the output of a brand-new GPT 2 call (deliberate regeneration path).
 *
 * Unlike GPT 1 regeneration, GPT 2 does not require any editorial reset step.
 * The ingestion layer creates a new `article_drafts` row alongside any existing
 * ones when `force_new_version: true` is present in the payload. History is
 * preserved; no existing rows are modified or overwritten.
 *
 * Guard layers applied (in order):
 *   1. `prepareGpt2Regeneration` — live DB check. Hard-blocks if a published draft
 *      exists (pipeline complete). Returns advisory if a draft is in_review or approved
 *      (unusual parallel rewrite — allowed but surfaced in the result for the admin UI).
 *   2. `ingestGpt2` orchestrator — full validation + idempotency pipeline.
 *      The `force_new_version: true` field on the payload controls whether the
 *      orchestrator creates a new draft or rejects as duplicate.
 *
 * `input.new_payload` MUST include `"force_new_version": true`. If this field is
 * absent or false, the orchestrator will reject with `draft_already_exists` unless
 * no prior draft exists for this content_request.
 *
 * @param client  Service-role Supabase client.
 * @param input   Typed action input — see RegenerateGpt2Input.
 * @param actor   UUID of the admin user triggering regeneration; null = automated.
 *
 * Phase 6 admin flow:
 *   1. Call `prepareGpt2Regeneration(client, content_request_id, handoff_id)`.
 *   2. Show `guard.reason` (and `guard.advisory` if present) in the confirmation modal.
 *   3. Trigger a new GPT 2 call, using `context.suggested_run_id` as `run_id`.
 *      Ensure the payload includes `"force_new_version": true`.
 *   4. Call: await regenerateGpt2(client, { content_request_id, handoff_id, new_payload }, actorId)
 *   5. On success, `result.result.outcome` will be 'regeneration' and
 *      `result.result.data` will contain the new draft_id and version_id.
 */
export async function regenerateGpt2(
  client: SupabaseClient,
  input: RegenerateGpt2Input,
  actor?: string | null,
): Promise<RunActionResult<Gpt2IngestResult>> {
  // Guard layer 1: live DB regeneration guard.
  // Blocks if a published draft exists; returns advisory for in-review/approved.
  const guardResult = await prepareGpt2Regeneration(
    client,
    input.content_request_id,
    input.handoff_id,
  )
  if (!guardResult.guard.allowed) {
    return { action_blocked: true, guard: guardResult.guard }
  }

  // Guard layer 2: full orchestrator pipeline. The payload must carry
  // force_new_version: true — if absent, the orchestrator handles the rejection.
  const result = await ingestGpt2(client, input.new_payload, actor)
  return { action_blocked: false, result }
}
