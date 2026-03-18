# Phase 9: New Site Onboarding Playbook (Site-C and Beyond)

## Purpose

Use this guide to onboard a new site (for example `site-c`) into the Shelly multi-site system without changing shared architecture boundaries.

This playbook assumes Phase 9 foundations are already present:

- shared site registration + publisher resolution in `@shelly/publishing`
- shared site capability contract + merge behavior
- shared preview/published page payload contracts in `@shelly/rendering`
- Supabase-backed site identity and publish target metadata

Validate completion against `docs/phase-9-multi-site-validation-matrix.md`.

## Ownership Boundaries (Do Not Blur)

### `apps/<site>/` owns

- site branding, layout shell, route files, metadata wrappers
- site config defaults (`lib/site-config.ts`)
- site publisher adapter (`lib/publishing/publisher.ts`)
- site registration object (`lib/publishing/site-registration.ts`)
- site worker entry points (`lib/publishing/worker.ts`)
- app-local transport (Supabase RPC calls, env wiring)

### shared `packages/` owns

- cross-site publish orchestration contracts and runner (`packages/publishing`)
- site registry + resolver helpers (`packages/publishing/src/registry.ts`)
- capability defaults + merge utilities (`packages/publishing/src/site-capabilities.ts`)
- shared article payload assembly + canonical URL/path helpers (`packages/rendering/src/payloads/article-page.ts`)
- shared rendering types/components/metadata helpers (`packages/rendering`)

### Supabase schema/data owns

- durable site metadata in `public.sites` (slug/domain/status/default locale/site key)
- optional durable per-site capability overrides in `public.sites.capabilities`
- target-to-site linkage used by publish dispatch (`content_request_targets -> sites`)
- seed/patch migrations for site rows and capability JSON where needed

Rule: if state must persist across deploys, it belongs in Supabase; if behavior is release-coupled, put defaults in app/shared code and merge with DB overrides.

## Recommended Onboarding Order

1. Copy the starter scaffold from `docs/templates/site-app-starter` and create or verify the new app under `apps/site-c`.
2. Define site identity and capability defaults in `apps/site-c/lib/site-config.ts`.
3. Add Supabase migration(s) for `public.sites` row and capability seed/update data.
4. Implement site publisher adapter in `apps/site-c/lib/publishing/publisher.ts`.
5. Create site registration in `apps/site-c/lib/publishing/site-registration.ts`.
6. Wire worker entry points to shared registry resolvers in `apps/site-c/lib/publishing/worker.ts`.
7. Wire published payload loading in `apps/site-c/lib/api.ts` using `@shelly/rendering` payload helpers.
8. Wire preview payload flow (if site has preview/admin surface) to shared preview payload contract.
9. Confirm route/permalink behavior (`articlesPathPrefix`, canonical URL shape) in app routes.
10. Validate publish runner compatibility and end-to-end publish lifecycle.
11. Validate preview/published rendering and any admin/ops implications.

## Repeatable Implementation Checklist

Use this as a copy/paste PR checklist.

- [ ] App exists in `apps/site-c` with expected Next.js structure (`app/`, `components/`, `lib/`, `package.json`, `tsconfig.json`).
- [ ] Site identity/config exists in `apps/site-c/lib/site-config.ts`:
  - [ ] `siteKey`, `domain`, `name`, `articlesPathPrefix`
  - [ ] `publishCapabilities` defaults (layouts/preview/publishing/assets/workflow/featureFlags)
  - [ ] publish worker defaults (`workerId`, `claimTtlSecondsDefault`) when publishing is enabled
- [ ] Supabase site metadata is present/updated:
  - [ ] `public.sites` row exists for slug/domain/status/default locale
  - [ ] `site_key` is set where used by your deployment model
  - [ ] `public.sites.capabilities` object exists and is valid JSON object (if overriding defaults)
  - [ ] migration added in `supabase/migrations/` for new seed/update logic
- [ ] Site publisher adapter is implemented in `apps/site-c/lib/publishing/publisher.ts`:
  - [ ] consumes `PublisherInput`
  - [ ] returns only shared `PublisherOutput` statuses
  - [ ] writes deterministic `published_url` aligned with site routing
- [ ] Site registration exists in `apps/site-c/lib/publishing/site-registration.ts`:
  - [ ] typed as `PublishSiteRegistration`
  - [ ] `siteKey`, `siteSlug`, `siteDomain`, `publisher` are set
  - [ ] `config.routing.articlesPathPrefix` maps to `siteConfig.articlesPathPrefix`
  - [ ] `config.capabilities` maps to `siteConfig.publishCapabilities`
- [ ] Worker wiring uses shared registry in `apps/site-c/lib/publishing/worker.ts`:
  - [ ] `createSitePublisherRegistry([siteCPublishRegistration])`
  - [ ] `createRegistryPublisherResolver(registry)`
  - [ ] `createRegistrySiteContextResolver(registry)`
  - [ ] shared `runPublishJobById` / `runNextEligiblePublishJob` are used
- [ ] Published-page payload loading uses `packages/rendering` helpers:
  - [ ] `buildPublishedArticlePayload(...)` called in app data loader
  - [ ] `buildCanonicalArticleUrl(...)` used for fallback canonical URL derivation
  - [ ] no duplicate payload-assembly logic copied into app code
- [ ] Preview payload loading is wired (if preview enabled):
  - [ ] payload shape matches shared `PreviewArticlePayload`
  - [ ] preview-only concerns stay app-local (admin workflow, draft status, review actions)
- [ ] Route/permalink behavior is explicitly verified:
  - [ ] `articlesPathPrefix` produces expected URLs (`/articles/<slug>` or custom)
  - [ ] canonical URL output matches domain + prefix + slug
  - [ ] page routes and metadata generation align with canonical structure
- [ ] Publish runner compatibility is verified:
  - [ ] publish job dispatch resolves correct site registration by key/slug/domain
  - [ ] target-site-domain scoping is correct for worker entry point
  - [ ] publish lifecycle statuses are persisted as expected
- [ ] Preview and published rendering are verified:
  - [ ] published article page renders from shared payload contract
  - [ ] preview surface (if enabled) renders and reflects draft/layout/asset states
  - [ ] shared rendering package is reused; no app-local rendering fork added
- [ ] Operational/admin implications reviewed:
  - [ ] whether this site needs admin workflow screens now or later
  - [ ] whether capability flags should disable publishing/preview/admin workflow by default
  - [ ] logs/observability expectations documented for operators

## Implementation Template (Minimal Stubs)

Use these as starting points for `site-c`.

For a full copy-safe starter (including app routes, config templates, and publishing stubs), use `docs/templates/site-app-starter`.

### `apps/site-c/lib/publishing/site-registration.ts`

```ts
import 'server-only'

import type { PublishSiteRegistration } from '@shelly/publishing'
import { publishWithSiteCAdapter } from './publisher'
import { siteConfig } from '@/lib/site-config'

export const siteCPublishRegistration: PublishSiteRegistration = {
  siteKey: siteConfig.siteKey,
  siteSlug: siteConfig.siteKey,
  siteDomain: siteConfig.domain,
  publisher: publishWithSiteCAdapter,
  config: {
    metadata: {
      site_name: siteConfig.name,
      publish_target: siteConfig.publishCapabilities.publishing.targetType,
    },
    routing: {
      articlesPathPrefix: siteConfig.articlesPathPrefix,
    },
    capabilities: siteConfig.publishCapabilities,
  },
}
```

### `apps/site-c/lib/publishing/worker.ts`

```ts
import {
  runPublishJobById,
  runNextEligiblePublishJob,
} from '@shelly/publishing/runner'
import {
  createRegistryPublisherResolver,
  createRegistrySiteContextResolver,
  createSitePublisherRegistry,
} from '@shelly/publishing/registry'
import { siteCPublishRegistration } from './site-registration'

const registry = createSitePublisherRegistry([siteCPublishRegistration])

const resolvePublisher = createRegistryPublisherResolver(registry)
const resolveSiteContext = createRegistrySiteContextResolver(registry)

// pass resolvePublisher + resolveSiteContext into shared runner calls
```

### Supabase migration seed pattern

```sql
insert into public.sites (slug, name, domain, status, default_locale)
values ('site-c', 'Shelly Site C', 'site-c.example.com', 'active', 'en')
on conflict (slug) do nothing;

update public.sites
set capabilities = jsonb_build_object(
  'layouts', jsonb_build_object('policy', 'all_registered'),
  'preview', jsonb_build_object('enabled', true, 'mode', 'read_only'),
  'publishing', jsonb_build_object('enabled', true, 'targetType', 'your_target_type')
),
updated_at = now()
where slug = 'site-c';
```

## Common Pitfalls and Guardrails

- Do not duplicate shared rendering/payload assembly logic in `apps/site-c`; call `@shelly/rendering` helpers.
- Do not add hardcoded site branching in shared runner code (`if site === 'site-c'` patterns).
- Do not skip site capability/config registration; missing capabilities causes unclear runtime behavior.
- Do not store long-lived site identity only in env vars; persist authoritative metadata in `public.sites`.
- Do not treat preview and published payloads as app-specific contracts; keep shared contract shape.
- Do not bypass registry resolver wiring; publisher dispatch should always come from site registration.

## Lightweight Definition of Done

A new site onboarding is done when all are true:

1. Site app is buildable/typecheck-clean with site-local config + worker wiring.
2. Site row exists in Supabase with correct slug/domain/status/default locale and capability JSON (if used).
3. Publish jobs for the site resolve through registry and complete with valid lifecycle state transitions.
4. Published page payload loads through shared rendering helpers and renders correctly.
5. Preview payload flow works (or is intentionally disabled via capabilities) with explicit rationale.
6. Route/permalink behavior is deterministic and canonical URLs match site domain + prefix.
7. No shared-package runner/rendering logic was duplicated or site-forked in app code.

## Fast Validation Commands (Suggested)

- `pnpm --filter @shelly/publishing build`
- `pnpm --filter @shelly/rendering build`
- `pnpm --filter @shelly/site-c typecheck`
- site-specific publish smoke test against a site-c targeted job
