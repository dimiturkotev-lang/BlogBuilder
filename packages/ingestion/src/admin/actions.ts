/**
 * Admin action guards and regeneration context for GPT 1 and GPT 2.
 *
 * This module answers two questions for the Phase 6 admin panel:
 *   1. "Is it safe to regenerate right now?" — via guard functions.
 *   2. "What exactly should I send to the AI?" — via context objects.
 *
 * ─── Retry vs regeneration distinction ────────────────────────────────────────
 *
 * RETRY (identical payload, idempotent):
 *   The admin re-submits the same payload (same content, same run_id).
 *   The ingestion orchestrator detects it as `duplicate_retry` and returns
 *   the existing record IDs without writing new rows. No special action guard
 *   is needed — the idempotency layer handles it automatically. The admin panel
 *   can offer a "Retry" button after any failure; the result cleanly distinguishes
 *   whether the retry succeeded (new_ingestion), was already done (duplicate_retry),
 *   or failed again.
 *
 * REGENERATION (new AI output, new ingestion flow, history preserved):
 *   The admin triggers a new GPT call and submits the resulting payload as a
 *   fresh ingestion. The ingestion orchestrator treats it as a new run:
 *     GPT 1: A new brief is created, but ONLY after the existing brief is reset.
 *            The existing brief row must be cleared first (editorial workflow action)
 *            because the ingestion layer enforces one brief per content_request.
 *     GPT 2: A new draft + version is created alongside existing ones when
 *            `force_new_version: true` is set in the payload. No editorial reset needed;
 *            version history is preserved. Blocked only if a draft is published.
 *
 * ─── Workflow protection ──────────────────────────────────────────────────────
 *
 * Guard functions enforce these editorial rules:
 *   - GPT 1 regeneration is BLOCKED once a brief is approved:
 *       An approved brief is locked by editorial intent. The admin must use an
 *       explicit editorial override (outside this module) to un-approve it first.
 *   - GPT 2 regeneration is BLOCKED if any draft for the request is published:
 *       Published articles are complete. Adding new drafts to a published article
 *       would create editorial confusion and is considered out-of-pipeline.
 *   - GPT 2 regeneration shows an ADVISORY (allowed) if a draft is in_review or approved:
 *       Creating a new draft alongside one under active review is unusual but may
 *       be intentional (parallel rewrite). The admin is warned rather than blocked.
 *
 * All functions accept an injected Supabase client for testability.
 */

import type { SupabaseClient } from '@supabase/supabase-js'
import type {
  ActionGuardResult,
  Gpt2PreflightInput,
  Gpt2PreflightResult,
  Gpt1RegenerationContext,
  Gpt1RegenerateActionResult,
  Gpt2RegenerationContext,
  Gpt2RegenerateActionResult,
} from './types.js'

// ─── ID generation ────────────────────────────────────────────────────────────

/**
 * Generate a fresh UUID to use as `run_id` in the next GPT payload.
 * Uses `crypto.randomUUID()` (Node ≥ 18.4, Deno 1+, all modern browsers).
 * Falls back to a timestamped token if randomUUID is unavailable.
 */
function generateRunId(): string {
  try {
    return globalThis.crypto.randomUUID()
  } catch {
    return `run_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`
  }
}

function hasStructuredBriefSignal(row: {
  brief_summary: string | null
  seo_direction: string | null
  key_takeaways: unknown
}): boolean {
  if (row.brief_summary?.trim()) return true
  if (row.seo_direction?.trim()) return true

  const kt = row.key_takeaways as Record<string, unknown> | null
  if (!kt || typeof kt !== 'object' || Array.isArray(kt)) return false

  const nonEmptyArray = (value: unknown): boolean => Array.isArray(value) && value.length > 0
  const nonEmptyString = (value: unknown): boolean => typeof value === 'string' && value.trim().length > 0

  return (
    nonEmptyArray(kt['recommended_outline']) ||
    nonEmptyArray(kt['questions_to_answer']) ||
    nonEmptyArray(kt['facts_to_include']) ||
    nonEmptyArray(kt['cautions_or_evidence_gaps']) ||
    nonEmptyArray(kt['key_questions']) ||
    nonEmptyArray(kt['important_facts']) ||
    nonEmptyArray(kt['cautions']) ||
    nonEmptyString(kt['source_summary']) ||
    nonEmptyString(kt['claim_verification_summary']) ||
    nonEmptyString(kt['article_goal'])
  )
}

/**
 * Shared GPT 2 preflight gate.
 *
 * Blocks generation unless:
 * - the requested writer_handoff exists and belongs to the content_request
 * - the handoff is the latest eligible handoff for this request
 * - handoff instructions content is non-empty
 * - brief has structured signal (key_takeaways / seo_direction / summary)
 * - at least one source exists
 * - at least one claim exists
 */
export async function validateGpt2Preflight(
  client: SupabaseClient,
  input: Gpt2PreflightInput,
): Promise<Gpt2PreflightResult> {
  const { content_request_id, handoff_id } = input

  const [handoffByIdResult, latestEligibleHandoffResult] = await Promise.all([
    client
      .from('writer_handoffs')
      .select('id, content_request_id, article_brief_id, handoff_status, handoff_summary, writing_instructions')
      .eq('id', handoff_id)
      .eq('content_request_id', content_request_id)
      .maybeSingle(),
    client
      .from('writer_handoffs')
      .select('id, handoff_status')
      .eq('content_request_id', content_request_id)
      .in('handoff_status', ['ready'])
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
  ])

  if (handoffByIdResult.error) {
    return {
      guard: {
        allowed: false,
        reason: `Could not validate writer handoff for GPT 2 preflight: ${handoffByIdResult.error.message}`,
        missing_prerequisites: ['writer_handoff_lookup_failed'],
      },
    }
  }

  const handoff = handoffByIdResult.data
  const missing: string[] = []

  if (!handoff) {
    missing.push('writer_handoff_missing')
  }

  const latestEligibleHandoff = latestEligibleHandoffResult.data
  if (!latestEligibleHandoff) {
    missing.push('latest_eligible_handoff_missing')
  } else if (latestEligibleHandoff.id !== handoff_id) {
    missing.push('handoff_not_latest_eligible')
  }

  if (handoff && handoff.handoff_status !== 'ready') {
    missing.push('handoff_not_ready')
  }

  if (handoff) {
    const hasHandoffContent = Boolean(handoff.handoff_summary?.trim() || handoff.writing_instructions?.trim())
    if (!hasHandoffContent) {
      missing.push('handoff_content_empty')
    }
  }

  let articleBriefId: string | null = handoff?.article_brief_id ?? null
  if (handoff && !articleBriefId) {
    missing.push('handoff_brief_link_missing')
  }

  let sourceCount = 0
  let claimCount = 0
  let structuredSignal = false

  if (articleBriefId) {
    const [briefResult, sourceCountResult, claimCountResult] = await Promise.all([
      client
        .from('article_briefs')
        .select('id, brief_summary, seo_direction, key_takeaways')
        .eq('id', articleBriefId)
        .maybeSingle(),
      client
        .from('sources')
        .select('id', { count: 'exact', head: true })
        .eq('article_brief_id', articleBriefId),
      client
        .from('claims')
        .select('id', { count: 'exact', head: true })
        .eq('article_brief_id', articleBriefId),
    ])

    if (briefResult.error || !briefResult.data) {
      missing.push('brief_missing_or_unreadable')
    } else {
      structuredSignal = hasStructuredBriefSignal(briefResult.data)
      if (!structuredSignal) {
        missing.push('brief_structured_signal_missing')
      }
    }

    sourceCount = sourceCountResult.count ?? 0
    claimCount = claimCountResult.count ?? 0

    if (sourceCount < 1) {
      missing.push('sources_missing')
    }
    if (claimCount < 1) {
      missing.push('claims_missing')
    }
  }

  if (missing.length > 0) {
    const reason =
      'GPT 2 preflight blocked. Missing prerequisites: ' +
      missing.join(', ') +
      `. Resolve GPT 1 lineage for content_request "${content_request_id}" before running GPT 2.`

    return {
      guard: {
        allowed: false,
        reason,
        missing_prerequisites: missing,
      },
    }
  }

  return {
    guard: {
      allowed: true,
      reason: 'GPT 2 preflight passed. Required lineage and context are present.',
    },
    context: {
      content_request_id,
      handoff_id,
      article_brief_id: articleBriefId as string,
      latest_eligible_handoff_id: (latestEligibleHandoff as { id: string }).id,
      source_count: sourceCount,
      claim_count: claimCount,
      has_structured_brief_signal: structuredSignal,
    },
  }
}

// ─── GPT 1 regeneration ───────────────────────────────────────────────────────

/**
 * Evaluate whether a GPT 1 regeneration is safe for the given content_request.
 *
 * Queries the current brief row and applies editorial guard rules:
 *   - No brief exists       → allowed, no reset needed.
 *   - Brief exists, draft   → allowed, but reset required before new payload lands.
 *   - Brief exists, approved → BLOCKED — brief is locked by editorial approval.
 *   - Brief exists, other   → allowed, reset required.
 *
 * @param client            Supabase service-role client.
 * @param contentRequestId  UUID of the content_requests row.
 *
 * Phase 6 admin usage:
 *   1. Call this when rendering the "Regenerate Brief" button.
 *   2. If `guard.allowed: false` → disable button, show `guard.reason` as tooltip.
 *   3. If `guard.allowed: true` && `context.requires_brief_reset: true` →
 *      Show a two-step confirmation: "Reset existing brief → trigger GPT 1".
 *   4. Pass `context.suggested_run_id` as `run_id` in the new GPT 1 payload.
 */
export async function prepareGpt1Regeneration(
  client: SupabaseClient,
  contentRequestId: string,
): Promise<Gpt1RegenerateActionResult> {
  // Fetch the current brief for this content_request.
  const { data: brief, error } = await client
    .from('article_briefs')
    .select('id, brief_status')
    .eq('content_request_id', contentRequestId)
    .maybeSingle()

  if (error) {
    return {
      guard: {
        allowed: false,
        reason: `Could not check existing brief status: ${error.message}. Try again or contact support.`,
      },
    }
  }

  // ── No existing brief — first-time generation ─────────────────────────────
  if (!brief) {
    return {
      guard: {
        allowed: true,
        reason: 'No brief exists for this request. A new GPT 1 generation can proceed immediately.',
      },
      context: {
        content_request_id: contentRequestId,
        suggested_run_id: generateRunId(),
        current_brief_id: null,
        current_brief_status: null,
        requires_brief_reset: false,
      },
    }
  }

  // ── Approved brief — hard block ───────────────────────────────────────────
  if (brief.brief_status === 'approved') {
    return {
      guard: {
        allowed: false,
        reason:
          'The brief for this request has been approved. Regenerating would overwrite editorially-signed-off content. ' +
          'Revoke approval in the editorial workflow before requesting a new brief.',
        blocking_status: 'approved',
      },
    }
  }

  // ── Existing brief (any non-approved status) — allowed with reset notice ──
  // The ingestion orchestrator enforces one brief per content_request, so the
  // existing brief must be cleared by the editorial workflow before the new
  // GPT 1 payload can be ingested. The admin panel must surface this two-step flow.
  const statusLabel = brief.brief_status ?? 'unknown'
  const advisory =
    brief.brief_status === 'in_review'
      ? `The existing brief is currently under editorial review (status: "${statusLabel}"). ` +
        'Proceeding will require resetting it before the new brief can be ingested, ' +
        'discarding any in-progress review notes.'
      : undefined

  return {
    guard: {
      allowed: true,
      reason:
        `A brief exists for this request (status: "${statusLabel}"). ` +
        'It must be reset before the new GPT 1 output can be ingested.',
      advisory,
    },
    context: {
      content_request_id: contentRequestId,
      suggested_run_id: generateRunId(),
      current_brief_id: brief.id as string,
      current_brief_status: brief.brief_status as string,
      requires_brief_reset: true,
    },
  }
}

// ─── GPT 2 regeneration ───────────────────────────────────────────────────────

/**
 * Evaluate whether a GPT 2 regeneration is safe for the given content_request,
 * and prepare the context the admin panel needs to trigger the next GPT 2 call.
 *
 * GPT 2 regeneration uses `force_new_version: true` — it creates a NEW draft
 * + version alongside any existing ones. No rows are overwritten. History
 * is preserved. The guard only blocks scenarios where adding a new draft would
 * violate the editorial contract.
 *
 * Guard rules:
 *   - Published draft exists   → BLOCKED (pipeline complete; no new drafts).
 *   - Approved draft in flight → ADVISORY (unusual parallel rewrite; allowed).
 *   - In-review draft          → ADVISORY (new draft created alongside review draft).
 *   - Raw/rejected draft       → Allowed, no advisory.
 *   - No draft yet             → Allowed (first-time GPT 2).
 *   - Handoff not found        → BLOCKED (cannot identify GPT 2 input context).
 *
 * @param client            Supabase service-role client.
 * @param contentRequestId  UUID of the content_requests row.
 * @param handoffId         UUID of the writer_handoffs row to use in the new payload.
 *                          The admin panel selects this from the content request context.
 *
 * Phase 6 admin usage:
 *   1. Call this when rendering the "Regenerate Draft" button.
 *   2. If `guard.allowed: false` → disable the button.
 *   3. If `guard.allowed: true` && `guard.advisory` → show in the confirmation modal.
 *   4. Include `context.force_new_version: true` in the new GPT 2 payload.
 *   5. Pass `context.suggested_run_id` as `run_id` in the payload.
 *   6. Pass `context.handoff_id` as `handoff_id` in the payload.
 */
export async function prepareGpt2Regeneration(
  client: SupabaseClient,
  contentRequestId: string,
  handoffId: string,
): Promise<Gpt2RegenerateActionResult> {
  // Parallel: verify the handoff exists + fetch most recent draft status.
  const [handoffResult, draftResult] = await Promise.all([
    client
      .from('writer_handoffs')
      .select('id, handoff_status')
      .eq('id', handoffId)
      .eq('content_request_id', contentRequestId)
      .maybeSingle(),
    client
      .from('article_drafts')
      .select('id, draft_status')
      .eq('content_request_id', contentRequestId)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
  ])

  // ── Handoff validation ────────────────────────────────────────────────────
  if (handoffResult.error) {
    return {
      guard: {
        allowed: false,
        reason: `Could not verify handoff: ${handoffResult.error.message}. Try again.`,
      },
    }
  }

  if (!handoffResult.data) {
    return {
      guard: {
        allowed: false,
        reason:
          `No writer_handoffs row found for id "${handoffId}" on content_request "${contentRequestId}". ` +
          'Ensure the correct handoff is selected before regenerating.',
      },
    }
  }

  // ── Draft status check ────────────────────────────────────────────────────
  if (draftResult.error) {
    return {
      guard: {
        allowed: false,
        reason: `Could not check existing draft status: ${draftResult.error.message}. Try again.`,
      },
    }
  }

  const draft = draftResult.data
  const currentDraftStatus = draft?.draft_status ?? null

  // Hard block: published draft — the pipeline is complete.
  if (currentDraftStatus === 'published') {
    return {
      guard: {
        allowed: false,
        reason:
          'A published draft already exists for this content request. ' +
          'The content pipeline is complete. Creating a new draft alongside a published article ' +
          'is not permitted. Use an editorial override workflow if a revision is required.',
        blocking_status: 'published',
      },
    }
  }

  // Advisory: approved draft in flight — unusual parallel rewrite.
  const advisory =
    currentDraftStatus === 'approved'
      ? 'An approved draft is currently awaiting publish for this request. ' +
        'A new draft will be created alongside it. ' +
        'Editors will need to decide which version to publish.'
      : currentDraftStatus === 'in_review'
        ? 'An in-review draft exists for this request. ' +
          'A new draft will be created in parallel. ' +
          'Reviewers may need to coordinate which draft to continue with.'
        : undefined

  const reason =
    draft == null
      ? 'No draft exists yet. The first GPT 2 draft can be created.'
      : `A ${currentDraftStatus ?? 'existing'} draft exists. A new version will be created alongside it.`

  return {
    guard: {
      allowed: true,
      reason,
      advisory,
    },
    context: {
      content_request_id: contentRequestId,
      handoff_id: handoffId,
      suggested_run_id: generateRunId(),
      current_draft_id: draft?.id ?? null,
      current_draft_status: currentDraftStatus,
      force_new_version: true,
    },
  }
}

// ─── Retry eligibility ────────────────────────────────────────────────────────

/**
 * Determine whether the most recent ingestion run for a content_request can be
 * productively retried.
 *
 * "Retry" means re-submitting the same payload payload with the same run_id.
 * The idempotency layer handles the rest:
 *   - If prior run failed (persist/validation)       → no rows exist → new ingestion proceeds.
 *   - If prior run succeeded (already has brief/draft) → duplicate_retry detected → safe no-op.
 *
 * The purpose of this guard is UI guidance only — it tells the admin whether
 * offering a "Retry" button makes sense given the current state.
 *
 * @param lastRunStatus  The `status` field from the most recent `IngestionRunRecord`.
 * @param agent          Which agent the run was for.
 *
 * Returns an `ActionGuardResult` suitable for enabling/disabling a retry button.
 */
export function evaluateRetryEligibility(
  lastRunStatus: string | null,
  agent: 'gpt1' | 'gpt2',
): ActionGuardResult {
  const agentLabel = agent === 'gpt1' ? 'GPT 1' : 'GPT 2'

  switch (lastRunStatus) {
    case 'persist_failed':
      return {
        allowed: true,
        reason:
          `The last ${agentLabel} run failed at the database write stage. ` +
          'Re-submitting the same payload may succeed if the issue was transient. ' +
          'No rows were written by the failed run.',
      }

    case 'validation_failed':
      return {
        allowed: true,
        reason:
          `The last ${agentLabel} run failed validation. ` +
          'Re-submitting the same payload will fail again unless the underlying issue ' +
          '(e.g. missing content_request row, invalid handoff FK) has been resolved first. ' +
          'Check the error stage and code before retrying.',
        advisory:
          'Verify the error_code from the run detail before retrying. ' +
          'If the error was a transient FK check failure, retrying may succeed. ' +
          'If it was a payload shape error, the payload itself needs to change (use Regenerate instead).',
      }

    case 'succeeded':
    case 'regenerated':
      return {
        allowed: false,
        reason:
          `The last ${agentLabel} run succeeded. Re-submitting will be detected as a ` +
          'duplicate retry and no new rows will be written. Use Regenerate if you want new AI output.',
        blocking_status: lastRunStatus ?? undefined,
      }

    case 'duplicate_retry':
      return {
        allowed: false,
        reason:
          `The last ${agentLabel} run was already a duplicate retry (no rows were written). ` +
          'Retrying again will produce the same no-op result. Use Regenerate if new output is needed.',
        blocking_status: 'duplicate_retry',
      }

    default:
      return {
        allowed: true,
        reason: `No prior ${agentLabel} run found. A fresh ingestion can be submitted.`,
      }
  }
}
