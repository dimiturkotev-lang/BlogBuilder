# Phase 8 - Publish Worker RPC Flow

## What was added

Shared worker runner:
- `packages/publishing/src/runner.ts`
- Exported as `@shelly/publishing/runner`

Site-a worker entrypoint:
- `apps/site-a/lib/publishing/worker.ts`
- `runSiteAPublishJobById({ jobId, workerId?, claimTtlSeconds? })`

Database RPC flow:
- `rpc_publish_job_claim`
- `rpc_publish_job_complete`
- `rpc_publish_job_retry`

Migration:
- `supabase/migrations/20260317082552_phase8_publish_job_worker_rpc_flow.sql`

## End-to-end run path by job id

1. `runSiteAPublishJobById` calls shared `runPublishJobById`.
2. Runner calls `rpc_publish_job_claim(job_id, worker_id, ttl)`.
3. On successful claim, runner invokes `publishWithSiteAAdapter`.
4. Runner maps adapter output:
- `published` -> `rpc_publish_job_complete`
- `retry_scheduled` -> `rpc_publish_job_retry` (with retry timestamp)
- `failed`/`canceled` -> `rpc_publish_job_retry(..., p_force_failed=true)`

## Durable vs temporary

Durable:
- Shared runner orchestration in `packages/publishing`
- Publish job state transitions handled in DB RPCs
- `published_articles_v` now keyed on `job_status='published'`
- Legacy status check removed (`publish_jobs_job_status_check`)

Temporary:
- Site-a publish target remains `site_a_published_pages` (replaceable sink)
- Runner currently passes `null` for `p_payload_snapshot` on complete; it preserves existing snapshot if already present

## Concurrency and safety

- `rpc_publish_job_claim` uses `FOR UPDATE` locking.
- Active claims are honored until `claim_expires_at`.
- Retry eligibility enforces `attempt_count < max_attempts`.
- Claim ownership is checked in complete/retry RPCs (`claim_mismatch` protection).
