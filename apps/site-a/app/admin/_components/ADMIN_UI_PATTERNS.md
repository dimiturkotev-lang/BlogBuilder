# Site-A Admin UI Patterns

Use these app-layer components for new admin/editorial pages in `apps/site-a`.

## Status badges

- Use `StatusBadge` for workflow state values instead of page-specific badge classes.
- Pass raw system tokens (`in_review`, `revision_requested`, `retry_scheduled`, `completed`, etc.) and let the component normalize visuals.
- Override text with `label` only when the default token label is unclear.

## Section containers

- Use `AdminCard` for page sections such as request context, workflow stage summaries, and operations blocks.
- Keep one purpose per card.
- Use `tone="warning"` for placeholders, missing data, or caution states.

## Action bars

- Use `PageActionBar` for footer actions in cards/sections.
- Put the single next-step action in `primary`.
- Put navigation or side actions in `secondary`.
- Put destructive/high-risk actions in `caution`.
- Use `hint` for one concise operational note rather than adding custom helper rows.

## Scope

- These components are for app admin UX only.
- Rendering behavior and payload assembly remain in `packages/rendering`.

## Navigation Orientation Pattern

- Main admin nav in `app/admin/layout.tsx` owns top-level section switching:
	`Content Requests`, `Asset Library`, and `Publish Jobs`.
- Main nav active state is route-aware and should highlight parent section for deep routes.
	Example: `/admin/article-versions/*` is treated as part of `Content Requests`.
- Use `AdminContextSubnav` for sibling navigation within a section.
	Keep it lightweight and page-local; do not add global state.

## Breadcrumbs vs Subnav vs Workflow Header

- Use `AdminBreadcrumbs` (via `AdminPageHeader`) for hierarchy and backtracking context.
- Use `AdminContextSubnav` for nearby sibling destinations within the current section.
- Use `EditorialWorkflowHeader` for step progression state (`current`, `complete`, `next action`).
- Typical editorial page stack:
	`AdminPageHeader` (identity + breadcrumbs) -> `AdminContextSubnav` (siblings) -> `EditorialWorkflowHeader` (process state).

## Adding New Admin Sections

- Add the new top-level section in `AdminMainNav.tsx` only when it represents a stable app area.
- If the section has 2+ sibling pages, add a small `AdminContextSubnav` on those pages.
- Keep section ownership inside `apps/site-a/app/admin/**`; do not move route UI into shared packages.

## Long-Form Readability Pattern

- Use top-to-bottom priority order: core editorial fields first, handoff/next-step fields second, supporting evidence or diagnostics last.
- Put advanced/debug controls behind explicit `<details>` disclosures with "internal/debug" labels.
- Keep supporting sources/claims in lower-emphasis cards and collapse long lists by default.
- Use one sticky `PageActionBar` at the bottom for save + navigation to avoid long-scroll save fatigue.
- Show save state in the action-bar hint: `Saving`, `Unsaved changes`, or `Saved`.
