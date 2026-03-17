# Phase 8 - Site-A Publisher Adapter

## Recommended placement

Site-a adapter modules are in `apps/site-a/lib/publishing/`:
- `types.ts` - site-a payload/result/validation types
- `loader.ts` - Supabase data loading + payload assembly
- `persistence.ts` - idempotent persistence to temporary site-a target
- `publisher.ts` - shared-contract adapter (`PublisherInput -> PublisherOutput`)
- `index.ts` - module exports

Shared lifecycle contract remains in `packages/publishing`.

## Durable vs temporary architecture

Durable:
- `publish_jobs` lifecycle/status model in Supabase
- shared publisher contract in `@shelly/publishing`
- canonical publish payload assembly from approved editorial state
- validation gates (approval/layout/registered layout/required slot assets/slug safety)

Temporary (explicitly replaceable later):
- `public.site_a_published_pages` as the site-a publish sink
- storing full publish payload snapshots in this table for replay/testing

Why temporary sink exists:
- Enables deterministic, testable, idempotent publish behavior now.
- Keeps source-of-truth lifecycle in `publish_jobs` while production distribution target is still evolving.

## Idempotency model

- First check `site_a_published_pages.publish_job_id`.
  - If exists, return existing record (`idempotency: reused`).
- Otherwise upsert on `(site_id, slug)`.
  - This intentionally updates the current page for that slug while keeping job history in `publish_jobs` (`idempotency: upserted`).

## Result contract mapping

Site-a adapter returns shared `PublisherOutput`:
- `published` on success, with:
  - `published_url`
  - `provider_reference` = `site_a_published_pages.id`
- `retry_scheduled` for transient failures (5-minute retry backoff)
- `failed` for non-retryable validation/configuration errors

The output metadata includes:
- `site_a_published_record_id`
- `payload_hash`
- `idempotency`
