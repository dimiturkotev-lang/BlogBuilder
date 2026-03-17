# Phase 8 - Manual Remediation Controls (Site-A Internal)

## Objective
Provide explicit, auditable internal remediation actions without creating a second publish path.

## Placement
- Shared lifecycle execution remains in `packages/publishing`.
- Site-a remediation preparation + audit helpers:
  - `apps/site-a/lib/admin/publish-remediation.ts`
- Site-a admin action handlers:
  - `apps/site-a/app/admin/actions/run-publish-jobs.ts`
- Site-a internal admin UI wiring:
  - `apps/site-a/app/admin/publish-jobs/page.tsx`
- Supabase eligibility/concurrency RPCs:
  - `supabase/migrations/20260317153000_phase8_manual_publish_remediation_rpcs.sql`

## Allowed Manual Actions
- `manual_retry`:
  - intended for `failed` jobs only.
  - prepares the same job as immediately eligible retry (`failed -> retry_scheduled`) and then executes through `runSiteAPublishJobById`.
- `reconcile_only`:
  - reruns site-a reconciliation checks by job id.
  - does not mutate publish lifecycle state.
- `manual_republish`:
  - intended for `published` jobs where latest reconciliation is `mismatch` or `missing`.
  - creates or reuses a queued republish job and then executes through `runSiteAPublishJobById`.

## Eligibility Rules
- Retry failed job:
  - accepted only when `publish_jobs.job_status = 'failed'`.
  - rejected for `processing`, `published`, `queued`, `retry_scheduled`, `canceled`.
- Republish mismatched published job:
  - accepted only when source job status is `published`.
  - requires latest `publish_job_reconciled` log outcome in `mismatch | missing`.
  - if an active queued/processing/retry job already exists for the same `(content_request_target_id, article_draft_id)`, reuse that job id (idempotent behavior).
- Reconciliation-only:
  - can be run by id at any time; outcome indicates divergence severity (`ok|warning|mismatch|missing`).

## Idempotency and Concurrency Safety
- Manual preparation RPCs use row-level locking (`FOR UPDATE`) on target rows.
- Republish preparation avoids duplicate active jobs by checking existing active queue state before insert.
- Existing unique index on active jobs (`ux_publish_jobs_active_target_draft`) remains the final guardrail.
- Publish execution still uses existing claim/complete/retry RPC flow (`rpc_publish_job_claim*`, `rpc_publish_job_complete`, `rpc_publish_job_retry`).

## Auditability
- Manual remediation actions write explicit `logs` rows with:
  - `created_by` (authenticated admin actor id)
  - `event_type = publish_job_manual_remediation`
  - action type, requested target job id, dispatched job id, acceptance/rejection reason, resulting status/outcome, and optional failure detail.
- Runner lifecycle events now also write `created_by` (if supplied), so manual-triggered publish state transitions are attributable.
- Reconciliation logs persist actor attribution using `created_by`.

## Boundary Summary
- Manual retry: recover a failed lifecycle attempt of an existing job.
- Manual republish: create/reuse a new queued execution for a published job that reconciliation flags as mismatch/missing.
- Reconciliation-only: inspect/record consistency status; no publishing side effects.
