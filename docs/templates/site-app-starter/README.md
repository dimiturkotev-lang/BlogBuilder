# Site App Starter Template

This starter is the copy-safe baseline for onboarding new sites such as `site-c`, `site-d`, and beyond.

Use this template with the onboarding playbook in `docs/phase-9-site-onboarding-checklist.md`.

## Baseline source

- Minimum skeleton is derived from `apps/site-b` (lean publish + rendering integration).
- `apps/site-a` patterns are treated as optional extensions (admin workflow, reconciliation, automation).

## What this starter includes

- app shell route entry points
- site config and metadata wiring locations
- publishing adapter/registration/worker stubs
- published-page payload loading integration points
- shared rendering integration points

It intentionally does not include site-specific admin workflows or external publish sink logic.

## Required modules (every new site)

- `app/layout.tsx.template`
- `app/globals.css.template`
- `app/page.tsx.template`
- `app/articles/page.tsx.template`
- `app/articles/[slug]/page.tsx.template`
- `app/not-found.tsx.template`
- `components/article/ArticleContent.tsx.template`
- `lib/site-config.ts.template`
- `lib/supabase.ts.template`
- `lib/api.ts.template`
- `lib/seo.ts.template`
- `lib/publishing/publisher.ts.template`
- `lib/publishing/site-registration.ts.template`
- `lib/publishing/worker.ts.template`
- `lib/publishing/index.ts.template`
- `.env.local.example.template`
- `package.json.template`
- `next.config.ts.template`
- `tsconfig.json.template`
- `next-env.d.ts.template`

## Optional modules (capability-dependent)

- `app/admin/**`: only when `publishCapabilities.workflow.adminWorkflowVisible = true`
- preview orchestration modules (for example final preview builders): only when site has editorial preview UI
- publish reconciliation persistence/automation modules: only when site target requires external sink reconciliation
- app API routes under `app/api/**`: only when site exposes operator endpoints

## Safe copy flow

1. Copy `docs/templates/site-app-starter` into `apps/site-c`.
2. Rename all `*.template` files to actual filenames.
3. Update `package.json` name/description and app port.
4. Fill placeholders in `lib/site-config.ts` and `.env.local.example`.
5. Implement site publisher logic in `lib/publishing/publisher.ts`.
6. Register the site in `lib/publishing/site-registration.ts`.
7. Wire worker entry points in `lib/publishing/worker.ts`.
8. Add Supabase migration to seed/update `public.sites` and optional `capabilities`.
9. Run validation commands from the onboarding checklist.

See `scaffold-flow.md` for a concise scaffold -> registry -> config -> working publish target sequence.

## Guardrails

- Do not duplicate rendering logic from `packages/rendering` inside app code.
- Do not hardcode site branching in `packages/publishing` runner logic.
- Do not skip `config.capabilities` mapping in site registration.
- Keep long-lived site metadata in Supabase (`public.sites`) rather than only env vars.
