# Phase 8 - Publish Worker RPC Flow

## What was added

Shared worker runner:
- `packages/publishing/src/runner.ts`
- Exported as `@shelly/publishing/runner`

Shared execution APIs:
- `runPublishJobById(...)` for explicit job execution
- `runNextEligiblePublishJob(...)` for queue polling execution

Site-a worker entrypoint:
- `apps/site-a/lib/publishing/worker.ts`
- `runSiteAPublishJobById({ jobId, workerId?, claimTtlSeconds? })`
- `runNextSiteAPublishJob({ workerId?, claimTtlSeconds? })`

Database RPC flow:
- `rpc_publish_job_claim`
- `rpc_publish_job_claim_next`
- `rpc_publish_job_complete`
- `rpc_publish_job_retry`

Migration:
- `supabase/migrations/20260317082552_phase8_publish_job_worker_rpc_flow.sql`

## End-to-end run path by job id

1. `runSiteAPublishJobById` calls shared `runPublishJobById`.
	`runNextSiteAPublishJob` calls shared `runNextEligiblePublishJob`.
2. Runner calls `rpc_publish_job_claim(job_id, worker_id, ttl)`.
	For queue polling it calls `rpc_publish_job_claim_next(worker_id, ttl, site_domain)`.
3. On successful claim, runner invokes `publishWithSiteAAdapter`.
4. Runner maps adapter output:
- `published` -> `rpc_publish_job_complete`
- `retry_scheduled` -> `rpc_publish_job_retry` (with retry timestamp)
- `failed`/`canceled` -> `rpc_publish_job_retry(..., p_force_failed=true)`

## Site dispatch resolution

Core runner dispatch is resolved in `packages/publishing/src/runner.ts` through
`resolvePublisher({ job, siteTarget })`.

Site-a wiring lives in `apps/site-a/lib/publishing/worker.ts`, where
`resolveSiteAPublisher` checks `siteTarget.site.domain` against `siteConfig.domain`
and returns the site-a adapter.

This keeps cross-site orchestration in `packages/` and site-specific logic in each app.

## Durable vs temporary

Durable:
- Shared runner orchestration in `packages/publishing`
- Publish job state transitions handled in DB RPCs
- `published_articles_v` now keyed on `job_status='published'`
- Legacy status check removed (`publish_jobs_job_status_check`)

Temporary:
- Site-a publish target remains `site_a_published_pages` (replaceable sink)
- Runner currently passes `null` for `p_payload_snapshot` on complete; it preserves existing snapshot if already present
- Scheduler trigger in this phase is a platform cron hitting a protected site-a route (`/api/internal/publish/automation`)

## Concurrency and safety

- `rpc_publish_job_claim` uses `FOR UPDATE` locking.
- Active claims are honored until `claim_expires_at`.
- Retry eligibility enforces `attempt_count < max_attempts`.
- Claim ownership is checked in complete/retry RPCs (`claim_mismatch` protection).

## Logging hooks

`runPublishJobById` and `runNextEligiblePublishJob` emit structured lifecycle
events and write audit rows to `logs` with `entity_type='publish_job'`.

Optional `onEvent` hook allows server-side callers to attach additional observability
without changing the core runner contract.

## Internal Debug Surface (Site-A)

For Phase 8 validation, site-a includes an internal admin/debug route:
- `/admin/publish-jobs`

Scope of this page:
- inspect recent `publish_jobs` rows (with status filtering)
- manually run a specific job by id
- manually run the next eligible queued/retry job
- show run feedback (`published`, `retry_scheduled`, `failed`, `not_claimed`)

Important constraints:
- uses existing shared runner entrypoints in `apps/site-a/lib/publishing/worker.ts`
- keeps publish execution server-side only
- intended for internal operations/testing before cron or scheduler automation
- explicitly not the final long-term publishing dashboard

## Phase 8.1 - Recurring automation tick

Added placement:
- `apps/site-a/lib/publishing/automation.ts` - bounded automation loop + env config + request guardrails
- `apps/site-a/app/api/internal/publish/automation/route.ts` - recurring automation entrypoint (GET/POST)
- `apps/site-a/vercel.json` - minimal cron schedule (every minute)

Execution model:
- one invocation loops `runNextSiteAPublishJob(...)` up to `PUBLISH_AUTOMATION_MAX_JOBS_PER_RUN`
- optional wall-clock cutoff via `PUBLISH_AUTOMATION_TIME_BUDGET_MS`
- exits early when queue is empty (`not_claimed`)
- emits summary with `stop_reason`: `queue_empty | max_jobs_reached | time_budget_exhausted | runner_error`

Eligibility covered automatically:
- `queued` jobs are eligible
- `retry_scheduled` jobs are eligible only when `next_retry_at <= now()`
- this is enforced by `rpc_publish_job_claim_next`, reused unchanged by automation

Concurrency safety:
- unchanged from manual path, because automation uses the same shared runner + claim RPC
- `FOR UPDATE SKIP LOCKED` in `rpc_publish_job_claim_next` prevents double-claiming across concurrent ticks
- claim ownership checks in complete/retry RPCs still enforce single-writer semantics

Config/guardrails:
- `PUBLISH_AUTOMATION_ENABLED` hard on/off switch
- `PUBLISH_AUTOMATION_MAX_JOBS_PER_RUN` batch bound
- `PUBLISH_AUTOMATION_TIME_BUDGET_MS` optional time bound
- `PUBLISH_AUTOMATION_CLAIM_TTL_SECONDS` claim lease control
- `PUBLISH_AUTOMATION_WORKER_ID` attribution in `publish_jobs.claimed_by` and logs details
- `PUBLISH_AUTOMATION_SHARED_SECRET` bearer auth for scheduler calls
- `PUBLISH_AUTOMATION_ENV_ALLOWLIST` runtime environment gate
- `PUBLISH_AUTOMATION_REQUIRE_VERCEL_CRON_HEADER` optional provider header gate

Manual vs automation attribution:
- manual admin actions now use worker id `site-a-admin-manual-worker`
- scheduler runs default to `site-a-scheduled-publisher`
- operational logs can distinguish execution source through `claimed_by` and `logs.details.worker_id`

## Phase 9 handoff

What stays durable:
- shared publish runner contract (`runPublishJobById`, `runNextEligiblePublishJob`)
- DB claim/complete/retry RPC state machine
- site adapter contract (`resolvePublisher` returning site-specific publisher)

What is expected to expand/replace:
- scheduler transport (platform cron trigger can move to dedicated worker/queue scheduler)
- per-site route wrappers may be consolidated behind a central publish worker service
- observability can evolve from JSON route response to metrics/alerts without changing runner contract

How this scales to more sites:
- add site-specific adapter + worker wrapper in each app
- add a scheduled entrypoint per site (or central worker passing `targetSiteDomain`)
- continue using `runNextEligiblePublishJob` so shared orchestration contract remains unchanged
