# Phase 9: Multi-Site Validation Matrix

## Purpose

Provide one repeatable validation surface for `site-a`, `site-b`, and future sites so onboarding and regression checks are consistent across shared publishing and rendering contracts.

Use this with:

- `docs/phase-9-site-onboarding-checklist.md`
- `docs/site-app-scaffold-template.md`
- `docs/templates/site-app-starter/README.md`
- `docs/phase-9-site-health-summary-notes.md`

## Status Legend

- `pass`: validated and evidenced in repo code/docs
- `pending`: expected but not yet validated/evidenced
- `n/a`: not applicable for this site capability profile

## Mandatory Checks (All Sites)

| ID | Check | What must be true | Evidence pattern |
|---|---|---|---|
| M1 | Site registration present | app exports `PublishSiteRegistration` with key/slug/domain/publisher | `apps/<site>/lib/publishing/site-registration.ts` |
| M2 | Capability/config present | app maps `config.capabilities` from site config defaults | `apps/<site>/lib/site-config.ts` + registration mapping |
| M3 | Publisher adapter registered | registration points to site-local adapter returning `PublisherOutput` | `apps/<site>/lib/publishing/publisher.ts` |
| M4 | Published payload contract wired | published article loader uses shared `buildPublishedArticlePayload(...)` | `apps/<site>/lib/api.ts` |
| M5 | Shared rendering integration | app wrapper delegates rendering to shared `ArticleRenderer` | `apps/<site>/components/article/ArticleContent.tsx` |
| M6 | Route/permalink behavior defined | `articlesPathPrefix` and article route metadata/render path are explicit | `apps/<site>/lib/site-config.ts` + `app/articles/[slug]/page.tsx` |
| M7 | Publish runner resolution working | worker uses registry + resolver helpers from shared publishing package | `apps/<site>/lib/publishing/worker.ts` |
| M8 | Basic publish validation completed | at least one documented publish lifecycle validation path exists | site validation docs/notes |
| M9 | Supabase site metadata seeded | site row exists in `public.sites` (and capability JSON when used) via migration | `supabase/migrations/*site*` |

## Optional Checks (Capability-Dependent)

| ID | Check | Apply when | What must be true |
|---|---|---|---|
| O1 | Preview payload contract wired | `preview.enabled = true` and site exposes preview UI/workflow | app emits shared `PreviewArticlePayload` shape in preview flow |
| O2 | Admin workflow surfaces wired | `workflow.adminWorkflowVisible = true` | admin routes/actions exist for operational workflow |
| O3 | Reconciliation/remediation surface | site target requires external sink verification/remediation | reconciliation + remediation paths exist and are auditable |
| O4 | Scheduler automation guardrails | site operates scheduled publish execution | scheduler route/worker identity/guardrails are configured |

## Current Matrix (Site-A, Site-B)

| Check | Site-A | Site-B | Evidence |
|---|---|---|---|
| M1 Site registration present | pass | pass | `apps/site-a/lib/publishing/site-registration.ts`, `apps/site-b/lib/publishing/site-registration.ts` |
| M2 Capability/config present | pass | pass | `apps/site-a/lib/site-config.ts`, `apps/site-b/lib/site-config.ts` |
| M3 Publisher adapter registered | pass | pass | `apps/site-a/lib/publishing/publisher.ts`, `apps/site-b/lib/publishing/publisher.ts` |
| M4 Published payload contract wired | pass | pass | `apps/site-a/lib/api.ts`, `apps/site-b/lib/api.ts` |
| M5 Shared rendering integration | pass | pass | `apps/site-a/components/article/ArticleContent.tsx`, `apps/site-b/components/article/ArticleContent.tsx` |
| M6 Route/permalink behavior defined | pass | pass | `apps/site-a/app/articles/[slug]/page.tsx`, `apps/site-b/app/articles/[slug]/page.tsx` |
| M7 Publish runner resolution working | pass | pass | `apps/site-a/lib/publishing/worker.ts`, `apps/site-b/lib/publishing/worker.ts` |
| M8 Basic publish validation completed | pass | pass | `docs/phase-8-site-a-publishing-validation-checklist.md`, `docs/phase-9-site-registration-notes.md` |
| M9 Supabase site metadata seeded | pass | pass | `supabase/migrations/20260318110732_seed_site_b_capabilities.sql` plus existing site-a seed history |
| O1 Preview payload contract wired | pass | n/a | `apps/site-a/lib/admin/final-preview.ts` (site-a preview flow), site-b has no equivalent preview surface yet |
| O2 Admin workflow surfaces wired | pass | n/a | `apps/site-a/app/admin/**`, site-b capability defaults keep admin workflow hidden |
| O3 Reconciliation/remediation surface | pass | n/a | site-a phase 8 reconciliation/remediation docs, site-b intentionally minimal target |
| O4 Scheduler automation guardrails | pass | n/a | site-a automation docs/routes, site-b intentionally minimal target |

## Site Readiness Definition

A site is `integration-ready` when all mandatory checks `M1..M9` are `pass`, and all optional checks gated by its capability profile are either `pass` or explicitly `n/a` with rationale.

Minimum readiness gate before considering a site integrated:

1. Registration, capabilities, publisher adapter, worker resolver wiring, and shared rendering/payload integration are all `pass`.
2. Route/permalink behavior is deterministic and aligned with site config.
3. Supabase metadata/migrations exist for the site identity and capability overrides.
4. One basic publish lifecycle validation has been executed/documented.
5. Any enabled optional capability (preview/admin/reconciliation/automation) has matching validation evidence.

## How To Add A New Site To This Matrix

1. Onboard the site with `docs/phase-9-site-onboarding-checklist.md` and scaffold from `docs/templates/site-app-starter`.
2. Add a new site column row-by-row in the `Current Matrix` table using `pass`, `pending`, or `n/a`.
3. For each `pass`, link at least one concrete file path (and migration/doc path when relevant).
4. For each `n/a`, state the capability-based reason in the Evidence cell.
5. Do not mark `integration-ready` until `M1..M9` are all `pass`.

## Lightweight Update Rule

Any PR that introduces a new site or changes shared publishing/rendering contracts should update this matrix in the same PR.
