# Site App Scaffold Template

Use `docs/templates/site-app-starter` as the baseline scaffold when creating `apps/site-c` and later sites.

Track site integration status in `docs/phase-9-multi-site-validation-matrix.md`.

This scaffold is intentionally lightweight and aligns with:

- shared site registration + publisher resolution (`@shelly/publishing`)
- shared capability/config flags (`PublishSiteCapabilities`)
- shared preview/published payload contracts (`@shelly/rendering`)
- shared rendering components/helpers in `packages/rendering`

## Required vs Optional

Required modules are listed in `docs/templates/site-app-starter/README.md` and include:

- app shell + published route entry points
- `lib/site-config.ts` and `lib/api.ts` integration points
- publishing adapter/registration/worker wiring
- metadata wiring (`lib/seo.ts`)

Optional modules (add only when capabilities require them):

- admin workflow surfaces
- preview orchestration modules
- external publish sink reconciliation/automation modules

## Safe usage notes

1. Copy the starter into `apps/site-x` and rename all `*.template` files.
2. Fill placeholders in `lib/site-config.ts` and `.env.local.example`.
3. Add Supabase migration for `public.sites` row and capability overrides.
4. Implement site-specific publish behavior in app-local adapter only.
5. Keep shared rendering/payload logic in `packages/rendering`; do not duplicate in app code.
6. Keep shared orchestration in `packages/publishing`; do not hardcode site branches in runner code.

## Order of adoption

Follow `docs/templates/site-app-starter/scaffold-flow.md` together with `docs/phase-9-site-onboarding-checklist.md`.