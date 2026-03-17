# Phase 8 Publish Observability Notes

## Scope
This is a lightweight internal observability layer for Phase 8 publishing health.

## Durable vs temporary
- Durable source of truth: `public.publish_jobs` lifecycle/state and related site targeting joins.
- Durable helper: `public.rpc_publish_observability_summary(p_window interval)` for aggregate health metrics.
- Temporary/internal surface: `apps/site-a/app/admin/publish-jobs` UI sections for internal operations.

## Metric definitions
- Total jobs created: `count(*)` from `publish_jobs`.
- Total published: `count(*) where job_status='published'`.
- Total failed: `count(*) where job_status='failed'`.
- Total retry scheduled: `count(*) where job_status='retry_scheduled'`.
- Total canceled: `count(*) where job_status='canceled'`.
- Avg attempts per published: `avg(attempt_count) where job_status='published'`.
- Recent publish success rate: `recent_published / (recent_published + recent_failed)` in selected time window.
- Recent failure count: recent `failed` rows in selected window.
- Recent retry count: recent `retry_scheduled` rows in selected window.
- Per-site status counts: grouped by site through `content_request_targets -> sites`.

## Windowing
Window options are intentionally simple and internal-facing:
- Last 24 hours
- Last 7 days
- Last 30 days

## Execution source labels
If logs include `details.worker_id`, recent lists classify source as:
- Manual run: `site-a-admin-manual-worker`
- Automation run: `PUBLISH_AUTOMATION_WORKER_ID` (default `site-a-scheduled-publisher`)
- Otherwise: unknown/custom worker

## Why this fits Phase 8
- Keeps all truth in existing publish lifecycle tables.
- Adds no duplicate publish state.
- Works for current site-a operations while remaining compatible with multi-site scale and future external observability tooling.
