# Phase 9 - Multi-Site Approval Publish Notes

## Approval to per-site publish jobs

- Final approval action now loads all targets from `content_request_targets` for the approved article's `content_request_id`.
- Target rows are processed deterministically (ordered by `sites.domain`, then target id) to keep job mapping stable.
- For each target site, approval creates or reuses exactly one publish job for the same `(article_draft_id, article_version_id, content_request_target_id)` tuple.

## How both sites are targeted

- Site targeting remains source-of-truth in Supabase through `content_request_targets`.
- If both site-a and site-b targets exist for a request, approval queues one job for each target.
- Each job carries `content_request_target_id` and `article_version_id`, which is sufficient for the shared runner to resolve site context and the correct site-specific publisher.

## Independent execution and failure isolation

- Site workers claim jobs with `p_target_site_domain`, so site-a workers only claim site-a jobs and site-b workers only claim site-b jobs.
- Site-a and site-b now each expose `/api/internal/publish/automation` and can run separate cron-driven ticks.
- A failure on one site's job updates only that job's state/logs and does not cancel or rollback the other site's job.

## Duplicate prevention behavior

- Approval checks for an existing publish job per target/version tuple before inserting.
- If an existing row is found, it is reused instead of creating a duplicate.
- Insert conflict fallback (`23505`) re-queries and reuses the winning row when approvals race.
- Intentional re-publish remains an explicit manual remediation path, not a side effect of re-approval.

## Operator inspection points

- Job lifecycle and per-site outcomes: `publish_jobs` (status, published_url, retries, attempts).
- Audit trail: `logs` entries for claim/dispatched/published/retry/failed events.
- Site-facing verification:
  - site-a index: `/articles`
  - site-b index: `/articles`
  - article routes: `/articles/[slug]` on each site domain
