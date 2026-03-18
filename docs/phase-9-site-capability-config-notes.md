# Phase 9 Site Capability Configuration Notes

## What is durable (DB-backed)

Store long-lived site identity and lifecycle state in `public.sites`:

- `site_key` (when present in DB)
- `slug`
- `domain`
- `status`
- `default_locale`

These values are the source of truth for job dispatch targeting and should remain stable across deploys.

## What is app-local (code config)

`apps/*/lib/site-config.ts` defines operational capabilities that are release-coupled and safer in code:

- layout policy (`all_registered` or explicit allow-list)
- preview enablement/mode
- publishing enablement and target type
- worker defaults (`workerId`, default claim TTL)
- asset/workflow controls
- feature flags for per-site behavior toggles

These are passed through `PublishSiteRegistration.config.capabilities` so shared package logic can consume them consistently.

## Shared contract location

Capability interfaces and helpers are centralized in:

- `packages/publishing/src/types.ts`
- `packages/publishing/src/site-capabilities.ts`

Registry and runner resolve and propagate a normalized site context to publishers.

## Safe onboarding pattern for new sites

1. Define site identity + capabilities in `apps/<site>/lib/site-config.ts`.
2. Register via `apps/<site>/lib/publishing/site-registration.ts`.
3. Use shared worker wiring (`createRegistrySiteContextResolver`) so capability checks happen in runner and publisher paths.
4. If a site needs restricted layouts, set `layouts.policy = 'allow_list'` and provide `enabledLayoutKeys`.
5. If publishing should be off for a site, set `publishing.enabled = false`; runner will hard-fail jobs for that site instead of dispatching.

## Future DB-backed capability override (optional)

If capability overrides need to be editable at runtime, add a JSONB column such as `public.sites.capabilities` and merge precedence as:

1. DB override (`public.sites.capabilities`)
2. app registration defaults (`site-config.ts`)
3. shared package defaults (`DEFAULT_PUBLISH_SITE_CAPABILITIES`)

This keeps runtime controls possible without introducing a full feature-flag platform.

## Current implementation status

This model is now wired in shared publishing runtime:

- migration adds `public.sites.capabilities` JSONB object column
- runner loads `sites.capabilities` with the site target
- capability precedence is applied at dispatch time:
	1. app registration defaults (`site-config.ts`)
	2. DB override (`public.sites.capabilities`)
	3. shared package defaults (`DEFAULT_PUBLISH_SITE_CAPABILITIES`)

The merge is intentionally shallow-by-domain (`layouts`, `preview`, `publishing`, `assets`, `workflow`, `featureFlags`) to keep behavior explicit and lightweight.
