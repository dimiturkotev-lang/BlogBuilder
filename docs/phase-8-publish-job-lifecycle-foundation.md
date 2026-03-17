# Phase 8 - Publish Job Lifecycle Foundation

## Objective

Make `publish_jobs` the durable, replayable source of truth for publish execution state, retries, and outcomes.

## Shared module placement

Recommended shared package: `packages/publishing`

Why this location:
- It keeps lifecycle contracts out of site-specific app code.
- It supports future multi-site publishers via one shared domain contract.
- It avoids coupling publishing orchestration to `packages/rendering`.

Proposed exports:
- `@shelly/publishing` - lifecycle map + canonical type exports
- `@shelly/publishing/types` - pure domain types
- `@shelly/publishing/lifecycle` - transition guard helper

## Publish job lifecycle

Canonical statuses:
- `queued`
- `processing`
- `published`
- `failed`
- `retry_scheduled`
- `canceled`

Allowed transitions:
- `queued -> processing`, `queued -> canceled`
- `processing -> published`, `processing -> failed`, `processing -> retry_scheduled`, `processing -> canceled`
- `retry_scheduled -> queued`, `retry_scheduled -> processing`, `retry_scheduled -> canceled`
- `failed -> retry_scheduled`, `failed -> canceled`
- `published` and `canceled` are terminal states

## Minimum lock and idempotency rules

Claiming rules:
- Only jobs in `queued` or `retry_scheduled` are claimable.
- Claiming sets `job_status='processing'` and writes `claimed_by`, `claimed_at`, `claim_expires_at` in the same transaction.
- Workers must ignore jobs that are already claimed and not expired.
- Reclaim is allowed when `claim_expires_at < now()`.

Attempt rules:
- Increment `attempt_count` when a worker starts a processing attempt.
- Set `last_attempted_at` at attempt start.
- If attempt fails and `attempt_count < max_attempts`, set `retry_scheduled` with `next_retry_at`.
- If attempt fails and `attempt_count >= max_attempts`, move to `failed`.

Idempotency rules:
- Enforce one active publish pipeline per `(content_request_target_id, article_draft_id)` while status is in `queued|processing|retry_scheduled`.
- Treat `published` rows as immutable historical records.

## Observability and replay

Fields needed for operator visibility and postmortems:
- `attempt_count`, `max_attempts`, `last_attempted_at`, `next_retry_at`
- `last_error_code`, `last_error_message`
- `claimed_by`, `claimed_at`, `claim_expires_at`
- `published_url`, `published_at`

Result:
- Queue depth and stuck-job detection become queryable.
- Retry behavior is explicit and auditable.
- Each successful publish has a stable completion timestamp and URL reference for downstream read models.
