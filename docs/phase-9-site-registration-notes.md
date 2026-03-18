# Phase 9: Site Registration and Publisher Resolution Notes

## What Was Site-A Specific Before

- The shared runner accepted a `resolvePublisher` callback, but `apps/site-a` implemented it inline with domain checks in `lib/publishing/worker.ts`.
- Publisher routing lived in app code without a shared registration contract, which made each new site likely to reimplement matching logic.
- Site route behavior (`articlesPathPrefix`) and publish metadata were not represented in shared publishing registration types.

## What Is Shared Now

- `@shelly/publishing` now defines typed registration/config contracts in `src/types.ts`:
  - `PublishSiteRegistration`
  - `PublishSiteConfig`
  - `PublishSiteRoutingConfig`
  - `PublishPermalinkContext`
  - `PublisherHandler`
- `@shelly/publishing/src/registry.ts` provides a shared multi-site registry:
  - `SitePublisherRegistry`
  - `createSitePublisherRegistry(...)`
  - `createRegistryPublisherResolver(...)`
- Registry resolution supports lookup by site key/slug/domain from `publish_jobs -> content_request_targets -> sites` context (through the runner's `PublishJobDispatchContext`).

## Site-A Wiring After Refactor

- `apps/site-a/lib/publishing/site-registration.ts` declares a single registration object with:
  - `siteKey`: `site-a`
  - `siteSlug`: `site-a`
  - `siteDomain`: from `siteConfig.domain`
  - `publisher`: `publishWithSiteAAdapter`
  - `config.routing.articlesPathPrefix`: from `siteConfig.articlesPathPrefix`
  - `config.metadata`: site name
- `apps/site-a/lib/publishing/worker.ts` now builds a shared registry and passes a shared resolver into the runner.
- Existing site-a publish behavior remains unchanged (same adapter, same runner, same target domain scoping).

## How Future Sites Plug In Safely (Site-B Next)

1. Implement a site-scoped publisher adapter in app code (for example under `apps/site-b/lib/publishing`).
2. Create a site registration object implementing `PublishSiteRegistration`.
3. Register that object in the app worker with `createSitePublisherRegistry([...])`.
4. Pass `createRegistryPublisherResolver(registry)` into `runPublishJobById` / `runNextEligiblePublishJob`.
5. Keep shared runner contracts unchanged; no runner changes are required per-site.

This keeps multi-site growth additive and avoids hidden site-a assumptions in the core publish orchestration.

## Site-B Minimal Publish Target (Phase 9 Validation)

- Added `apps/site-b/lib/publishing/site-registration.ts` with `PublishSiteRegistration` metadata/routing and a site-scoped domain.
- Added `apps/site-b/lib/publishing/publisher.ts` as the smallest useful adapter:
  - Resolves article slug from `article_versions` for the claimed `publish_jobs.article_version_id`.
  - Computes deterministic canonical publish URL from site-b domain + `articlesPathPrefix` + slug.
  - Returns shared `PublisherOutput` statuses (`published`, `retry_scheduled`, `failed`) without custom Site A persistence tables.
- Added `apps/site-b/lib/publishing/worker.ts` that uses the same shared registry + resolver pattern as site-a:
  - `createSitePublisherRegistry([siteBPublishRegistration])`
  - `createRegistryPublisherResolver(registry)`
  - shared runner invocation via `runPublishJobById` / `runNextEligiblePublishJob`

### Minimal/Temporary in This First Target

- Site-b publish success currently means: mark `publish_jobs` as published with a stable URL and provider reference.
- No site-b-specific external publish sink or reconciliation surface was added yet.
- No site-b admin workflow or automation UI was ported in this step.

### Durable Architecture Proven

- Shared runner dispatches by site identity through one contract (`PublishSiteRegistration`) instead of hardcoded site-a checks.
- Site-specific behavior is isolated in app code (site-b adapter + site-b route prefix/domain config).
- Shared rendering remains shared in `@shelly/rendering`; site-b publish wiring does not duplicate rendering/layout logic.
- `publish_jobs` remains the durable source of truth for publication lifecycle across both sites.

### Later Work if Site-B Gets Broader Workflow UI

- Add site-b operator automation endpoints/guardrails analogous to site-a if needed.
- Add a richer site-b publish sink or reconciliation surface if delivery targets diverge.
- Add site-b-specific admin controls while keeping shared runner/registry contracts unchanged.
