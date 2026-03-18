# Phase 9: Site Health Summary Notes

## What this adds

Internal site readiness summary UI is available at:

- `apps/site-a/app/admin/site-health/page.tsx` (`/admin/site-health`)

It shows `site-a`, `site-b`, and future sites in one place with readiness states:

- `fully ready`
- `partially integrated`
- `missing key requirements`

## Minimum health fields shown per site

- site registered
- capability/config present
- publisher adapter present
- preview payload contract wired
- published-page payload contract wired
- shared rendering integration wired
- publish runner resolution working
- basic publish validation completed
- validation matrix status

## Source-of-truth model (simple + durable)

Use a combination:

1. Validation matrix (`docs/phase-9-multi-site-validation-matrix.md`) is the canonical cross-site contract record.
2. Internal summary helper (`apps/site-a/lib/admin/site-health-summary.ts`) is the lightweight operational view model used by `/admin/site-health`.

Keep them in sync in the same PR whenever a site status changes.

## How to add site-c and later

1. Onboard the site via:
   - `docs/phase-9-site-onboarding-checklist.md`
   - `docs/templates/site-app-starter`
2. Update `docs/phase-9-multi-site-validation-matrix.md` first.
3. Add one row entry in `apps/site-a/lib/admin/site-health-summary.ts`.
4. Mark capability-gated checks as `n/a` only when the capability is explicitly disabled for that site.
5. Confirm readiness classification reflects required checks.

## Alignment

This summary is intentionally lightweight and internal-facing. It does not replace detailed validation evidence in the matrix or onboarding steps.
