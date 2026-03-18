/**
 * Admin-facing ingestion status and regeneration contract.
 *
 * This module defines the TypeScript types that the Phase 6 admin panel
 * (and any future automation tools) should consume when displaying ingestion
 * history or triggering retry/regeneration actions.
 *
 * Design decisions:
 *   - Types are derived from the `ingestion_run_log` SQL view — no raw JSONB
 *     parsing at the app layer.
 *   - Outcome types map 1:1 to `logs.event_type` values so filter/display logic
 *     is deterministic across DB queries and UI badges.
 *   - Retry vs regeneration distinction is encoded as `IngestionRunKind`:
 *       retry        = re-submit identical payload; idempotency layer handles it.
 *       regeneration = new AI output; new ingestion flow; history preserved.
 *   - Guard results carry a `reason` string suitable for display in the admin
 *     UI tooltip/confirmation modal.
 *   - Regeneration context objects give the admin panel exactly the fields it
 *     needs to construct the next GPT invocation payload — no internal details leaked.
 *
 * No runtime dependencies — this file is pure types and works in any JS environment.
 */

// ─── Run status vocabulary ────────────────────────────────────────────────────

/**
 * Terminal outcome of a single ingestion orchestrator call, derived directly
 * from `logs.event_type`. Maps 1:1 for unambiguous display and filtering.
 *
 * Admin panel badge mapping:
 *   succeeded         → green  "Ingested"
 *   regenerated       → blue   "New version"
 *   duplicate_retry   → grey   "Already processed"
 *   validation_failed → amber  "Validation error"
 *   persist_failed    → red    "System error"
 */
export type IngestionRunStatus =
  | 'succeeded'         // ingestion_succeeded — rows written, first ingestion
  | 'regenerated'       // ingestion_regeneration — new draft/version created
  | 'duplicate_retry'   // ingestion_duplicate_retry — no-op, idempotency blocked it
  | 'validation_failed' // ingestion_validation_failed — contract/FK/idempotency rejection
  | 'persist_failed'    // ingestion_persist_failed — DB write error after validation passed

/**
 * Distinguishes the intent of an ingestion run.
 * Derived from `event_type` + `details.reason` for display.
 *
 * - first_ingestion : No prior successful ingestion existed for this context.
 * - retry           : Client re-submitted an identical payload; idempotency detected it.
 * - regeneration    : A new AI output was intentionally introduced (`force_new_version`).
 */
export type IngestionRunKind = 'first_ingestion' | 'retry' | 'regeneration'

// ─── Admin read model: run record ────────────────────────────────────────────

/**
 * One row from `ingestion_run_log`. Represents the terminal event of a single
 * ingestion orchestrator call, with current editorial state of the entity it created.
 *
 * Used by: list screens, detail panels, audit trails, retry decision logic.
 */
export interface IngestionRunRecord {
  /** logs.id of the terminal event row. */
  log_id: string
  /** content_requests.id this run was for. */
  content_request_id: string
  /** Which agent produced this payload. */
  agent: 'gpt1' | 'gpt2'
  /** Terminal outcome of this run. */
  status: IngestionRunStatus
  /** High-level characterisation of why this run was made. */
  kind: IngestionRunKind
  /** When this event was recorded (ISO 8601 UTC). */
  occurred_at: string
  /** UUID of the admin user who triggered this run; null = automated/system. */
  actor_id: string | null

  // ── GPT 1 outcome fields (present when agent = 'gpt1') ───────────────────
  /** article_briefs.id created or matched by this run. */
  brief_id: string | null
  /** writer_handoffs.id created alongside the brief. */
  handoff_id: string | null
  /** Current editorial status of the brief row (e.g. 'draft', 'approved'). */
  brief_status: string | null
  /** When the brief row was created. */
  brief_created_at: string | null

  // ── GPT 2 outcome fields (present when agent = 'gpt2') ───────────────────
  /** article_drafts.id created or matched by this run. */
  draft_id: string | null
  /** article_versions.id created by this run (first version of a new draft). */
  version_id: string | null
  /** Current editorial status of the draft row (e.g. 'raw', 'approved'). */
  draft_status: string | null
  /** Article title as stored on the draft row. */
  draft_title: string | null
  /** Article slug as stored on the draft row. */
  draft_slug: string | null
  /** Current version number on the draft row. */
  draft_current_version: number | null
  /** When the draft row was created. */
  draft_created_at: string | null

  // ── Failure details (present on validation_failed / persist_failed) ───────
  /** Machine-readable error code from `IngestionErrorCode`. */
  error_code: string | null
  /** Which pipeline stage failed ('parse' | 'fk_check' | 'idempotency'). */
  error_stage: string | null

  // ── Duplicate retry details (present on duplicate_retry) ──────────────────
  /** Signal that triggered duplicate detection. */
  duplicate_reason: 'payload_hash_match' | 'run_id_match' | null

  // ── Quality signal ────────────────────────────────────────────────────────
  /** Number of non-fatal warnings emitted during this run (0 on failure/retry). */
  warning_count: number
}

// ─── Admin read model: history list entry ────────────────────────────────────

/**
 * Compact version of `IngestionRunRecord` for list screens.
 * Omits draft body fields and detailed failure info — those are in the detail view.
 */
export type IngestionHistoryEntry = Pick<
  IngestionRunRecord,
  | 'log_id'
  | 'content_request_id'
  | 'agent'
  | 'status'
  | 'kind'
  | 'occurred_at'
  | 'actor_id'
  | 'brief_id'
  | 'brief_status'
  | 'draft_id'
  | 'draft_title'
  | 'draft_status'
  | 'error_code'
  | 'warning_count'
>

// ─── Action guard ─────────────────────────────────────────────────────────────

/**
 * Result of a pre-flight guard check before offering a retry or regeneration action.
 *
 * Admin UI usage:
 *   - If `allowed: false`, disable the action button and show `reason` as a tooltip.
 *   - If `allowed: true` and `advisory` is present, show it as a warning in the
 *     confirmation modal rather than blocking the action.
 *   - `blocking_status` gives the admin context on what editorial state is in the way.
 */
export interface ActionGuardResult {
  allowed: boolean
  /** Human-readable explanation displayed in the admin UI. */
  reason: string
  /** Machine-readable prerequisite keys missing for this action (if any). */
  missing_prerequisites?: string[]
  /**
   * Non-blocking advisory — allowed but the admin should be aware.
   * Example: "A draft is currently in review. A new version will be created
   * alongside it. Reviewers will need to select the preferred version."
   */
  advisory?: string
  /** Editorial status value that is blocking the action (if allowed: false). */
  blocking_status?: string
}

// ─── GPT 1 regeneration ───────────────────────────────────────────────────────

/**
 * Context the admin panel needs to trigger a new GPT 1 generation.
 *
 * "Regeneration" for GPT 1 means: ask GPT 1 to re-analyse the content_request
 * and produce a new brief/sources/claims/handoff payload. The resulting payload
 * should be submitted to `ingestGpt1` as a new payload — the idempotency layer
 * will treat it as a new ingestion (different content fingerprint) and will reject
 * it at the `brief_already_exists` stage unless the prior brief has been reset first.
 *
 * IMPORTANT: GPT 1 regeneration requires resetting the existing brief before the
 * new payload can be ingested. The admin panel must first call the editorial reset
 * action (managed by the editorial workflow, not the ingestion layer), then invoke
 * GPT 1 again. This two-step requirement is communicated via `requires_brief_reset`.
 */
export interface Gpt1RegenerationContext {
  content_request_id: string
  /**
   * A fresh UUID to pass as `run_id` in the new GPT 1 payload.
   * Storing this ties the next ingestion run to this regeneration decision
   * for audit purposes.
   */
  suggested_run_id: string
  /** Current brief status — pass to the GPT 1 invocation for context logging. */
  current_brief_id: string | null
  current_brief_status: string | null
  /**
   * True when an existing approved brief must be reset before the new GPT 1
   * output can be ingested. The admin panel should surface this as a two-step
   * confirmation: "Reset existing brief → then trigger GPT 1".
   */
  requires_brief_reset: boolean
}

/**
 * Result returned to the admin panel for a GPT 1 regeneration request.
 * Check `guard.allowed` before showing the regeneration button as active.
 */
export interface Gpt1RegenerateActionResult {
  guard: ActionGuardResult
  /** Populated only when `guard.allowed: true`. */
  context?: Gpt1RegenerationContext
}

// ─── GPT 2 regeneration ───────────────────────────────────────────────────────

/**
 * Context the admin panel needs to trigger a new GPT 2 generation.
 *
 * "Regeneration" for GPT 2 means: ask GPT 2 to produce a new draft for the same
 * content_request, submitting the output with `force_new_version: true`. This
 * creates a new `article_drafts` row alongside any existing draft — no rows are
 * overwritten. The `suggested_run_id` should be passed in the new payload so the
 * resulting ingestion is tied to this admin action in the audit trail.
 */
export interface Gpt2RegenerationContext {
  content_request_id: string
  /**
   * The handoff_id to include in the new GPT 2 payload.
   * Derived from the most recent approved writer_handoffs row for this request.
   */
  handoff_id: string
  /**
   * A fresh UUID to pass as `run_id` in the new GPT 2 payload.
   */
  suggested_run_id: string
  /** Current draft status on the most recent draft for this content_request. */
  current_draft_id: string | null
  current_draft_status: string | null
  /**
   * `force_new_version` must be set to `true` in the GPT 2 payload when this
   * context is used, to instruct the ingestion layer to create a new draft
   * alongside existing ones rather than rejecting as a duplicate.
   */
  force_new_version: true
}

/**
 * Result returned to the admin panel for a GPT 2 regeneration request.
 * Check `guard.allowed` before showing the regeneration button as active.
 */
export interface Gpt2RegenerateActionResult {
  guard: ActionGuardResult
  /** Populated only when `guard.allowed: true`. */
  context?: Gpt2RegenerationContext
}

// ─── GPT 2 preflight gate ───────────────────────────────────────────────────

/**
 * Input for GPT 2 preflight validation before generation begins.
 */
export interface Gpt2PreflightInput {
  content_request_id: string
  handoff_id: string
  /** Human-readable trigger source/path for diagnostics and logging. */
  trigger_source: string
}

/**
 * Context returned by a successful GPT 2 preflight validation.
 */
export interface Gpt2PreflightContext {
  content_request_id: string
  handoff_id: string
  article_brief_id: string
  latest_eligible_handoff_id: string
  source_count: number
  claim_count: number
  has_structured_brief_signal: boolean
}

/**
 * Result returned by the shared GPT 2 preflight validator.
 */
export interface Gpt2PreflightResult {
  guard: ActionGuardResult
  context?: Gpt2PreflightContext
}

// ─── Run-action input types ───────────────────────────────────────────────────
//
// These are the typed inputs the Phase 6 admin panel passes to each callable
// backend action. Each shape maps to exactly one user intent:
//   StartGpt1RunInput   → submit a new GPT 1 payload for the first time.
//   StartGpt2RunInput   → submit a new GPT 2 payload for the first time.
//   RetryGpt1RunInput   → re-submit an identical GPT 1 payload after a failure.
//   RetryGpt2RunInput   → re-submit an identical GPT 2 payload after a failure.
//   RegenerateGpt1Input → ingest a *new* GPT 1 output after the brief was reset.
//   RegenerateGpt2Input → ingest a *new* GPT 2 output as a new draft version.

/**
 * Input for starting a first-time GPT 1 ingestion run.
 * `payload` is the raw JSON object returned by the GPT 1 agent.
 */
export interface StartGpt1RunInput {
  /** UUID of the content_requests row this run targets. */
  content_request_id: string
  /**
   * Raw GPT 1 JSON output — passed as-is to the ingestGpt1 orchestrator.
   * The orchestrator runs Zod validation internally; callers do not pre-validate.
   */
  payload: unknown
}

/**
 * Input for starting a first-time GPT 2 ingestion run.
 */
export interface StartGpt2RunInput {
  /** UUID of the content_requests row this run targets. */
  content_request_id: string
  /**
   * UUID of the writer_handoffs row that provides the GPT 2 input context.
   * Must match the `handoff_id` field embedded in `payload`.
   */
  handoff_id: string
  /**
   * Raw GPT 2 JSON output — passed as-is to the ingestGpt2 orchestrator.
   */
  payload: unknown
}

/**
 * Input for retrying a failed GPT 1 run.
 *
 * "Retry" means re-submitting the identical payload from the failed run.
 * The idempotency layer handles what happens:
 *   - No rows exist from the failed run → proceeds as a new ingestion.
 *   - Rows somehow exist (edge case) → detected as duplicate_retry; safe no-op.
 */
export interface RetryGpt1RunInput {
  /** UUID of the content_requests row the failed run targeted. */
  content_request_id: string
  /**
   * The exact same raw payload object that was submitted in the failed run.
   * Do NOT modify it — doing so changes the payload hash and bypasses the
   * idempotency semantics, turning a retry into an implicit regeneration.
   */
  original_payload: unknown
  /**
   * The `status` field from the most recent IngestionRunRecord for this
   * content_request. Used by the pre-flight guard to decide whether a retry
   * is meaningful (e.g. blocks retry if last run already succeeded).
   */
  last_run_status: string | null
}

/**
 * Input for retrying a failed GPT 2 run.
 * Same semantics as RetryGpt1RunInput — see its doc for details.
 */
export interface RetryGpt2RunInput {
  content_request_id: string
  original_payload: unknown
  last_run_status: string | null
}

/**
 * Input for ingesting a brand-new GPT 1 output (deliberate regeneration).
 *
 * GPT 1 regeneration requires the existing brief to be reset first via the
 * editorial workflow. The `brief_was_reset` flag is a mandatory safety contract:
 * the action will hard-block if it is false, and will double-check DB state even
 * when it is true, ensuring the two-step protocol is always followed.
 *
 * Phase 6 admin flow:
 *   1. Call `prepareGpt1Regeneration(client, content_request_id)`.
 *   2. If `context.requires_brief_reset: true`, show the two-step confirmation
 *      and have the admin reset the brief via the editorial workflow.
 *   3. Trigger a new GPT 1 API call to obtain `new_payload`.
 *   4. Call `regenerateGpt1(client, { ..., brief_was_reset: true }, actorId)`.
 */
export interface RegenerateGpt1Input {
  content_request_id: string
  /**
   * The raw JSON output from the new GPT 1 call.
   * Must contain a fresh `run_id` (use `suggested_run_id` from the prepare step).
   */
  new_payload: unknown
  /**
   * MUST be `true`. Set this only after the editorial brief-reset action has
   * completed for this content_request. The action will reject with
   * `action_blocked: true` if this is false, protecting the editorial contract.
   */
  brief_was_reset: boolean
}

/**
 * Input for ingesting a brand-new GPT 2 output (deliberate regeneration).
 *
 * GPT 2 regeneration does not require any editorial reset — the ingestion layer
 * creates a new draft alongside existing ones when `force_new_version: true` is
 * set in the payload. The regeneration guard is still run to block published drafts.
 *
 * Phase 6 admin flow:
 *   1. Call `prepareGpt2Regeneration(client, content_request_id, handoff_id)`.
 *   2. Show `guard.reason` and any `guard.advisory` in the confirmation modal.
 *   3. Trigger a new GPT 2 API call; ensure `force_new_version: true` is in the payload.
 *   4. Call `regenerateGpt2(client, { ..., new_payload }, actorId)`.
 */
export interface RegenerateGpt2Input {
  content_request_id: string
  handoff_id: string
  /**
   * The raw JSON output from the new GPT 2 call.
   * MUST include `"force_new_version": true` — the action will surface the
   * orchestrator's rejection clearly if this field is missing or false.
   */
  new_payload: unknown
}

// ─── Run-action result types ──────────────────────────────────────────────────
//
// RunActionResult<T> is the top-level return type for every callable action.
// It distinguishes two failure modes that need different UI handling:
//
//   action_blocked: true   → a pre-flight guard blocked the action before any DB call.
//                            Show `guard.reason` as a tooltip or modal message.
//                            No DB state was changed.
//
//   action_blocked: false  → the pre-flight guard passed and the orchestrator was called.
//                            `result` is an IngestionResult — check `result.success`
//                            to distinguish orchestration success from failure.
//
// These are kept as a discriminated union so admin screens can exhaustively match:
//
//   if (result.action_blocked) { /* show guard.reason */ }
//   else if (!result.result.success) { /* show ingestion error */ }
//   else { /* use result.result.data */ }

/**
 * The pre-flight guard passed and the ingestion orchestrator was called.
 * Inspect `result` (an IngestionResult) for success/failure details.
 */
export interface RunActionPassed<T> {
  action_blocked: false
  /**
   * The raw IngestionResult from the orchestrator.
   * - `result.success: false`                       → validation or DB error.
   * - `result.success: true, outcome: 'new_ingestion'`   → first ingestion; rows written.
   * - `result.success: true, outcome: 'duplicate_retry'`  → idempotent no-op; rows already existed.
   * - `result.success: true, outcome: 'regeneration'`     → GPT 2 new draft created.
   */
  result: import('../errors.js').IngestionResult<T>
}

/**
 * A pre-flight guard blocked the action before any DB call was made.
 * No rows were written. Display `guard.reason` to the admin.
 */
export interface RunActionBlocked {
  action_blocked: true
  guard: ActionGuardResult
}

/**
 * Discriminated union returned by all callable run-action functions.
 * `T` is the success data shape from the orchestrator (Gpt1IngestResult or Gpt2IngestResult).
 */
export type RunActionResult<T> = RunActionPassed<T> | RunActionBlocked
