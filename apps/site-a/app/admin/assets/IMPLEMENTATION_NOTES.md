# Asset Flow UI Polish Notes

## What Was Improved

- Asset library now uses shared admin page patterns (`AdminPageHeader`, `AdminCard`, `StatusBadge`) for consistency with other admin workflows.
- Library filtering was reorganized into a coherent filter card with clearer labels and a dedicated status filter (`all`, `active`, `inactive`, `archived`).
- Library cards were simplified for scanability:
  - prominent title
  - status + usage badges
  - compact metadata rows (dimensions, size, MIME, site, uploaded)
  - metadata quality prompt when alt/caption/site is missing
- Active vs archived assets are visually distinct (`asset-card--archived` treatment).
- Common actions are clearer:
  - primary action is opening asset detail
  - batch-edit selection remains inline
  - delete action is separated into a danger row and disabled unless the asset is confirmed unused
- Asset detail page now emphasizes identity and safety:
  - page-level header with breadcrumbs, action hierarchy, and status chips
  - identity card with preview + key metadata + metadata quality prompt
  - usage section remains focused on assignment references and navigation targets
  - archive/delete controls are moved under a dedicated warning card and split into archive vs delete action blocks

## Reusable List/Detail Admin Patterns

- List pages:
  - `AdminPageHeader` for title, breadcrumbs, and primary/secondary actions
  - `AdminCard` for filter/search controls
  - compact card rows with `StatusBadge` for state and usage visibility
  - explicit danger area for destructive controls, separate from routine actions
- Detail pages:
  - page-level status chips for quick context (usage count, association state)
  - identity card + editor card + warning card instead of one mixed panel
  - metadata completeness prompts to guide editorial cleanup work
  - usage references in a dedicated section with direct links back into workflow entry points

## Scope Guardrails Kept

- No storage architecture changes.
- No backend ownership changes.
- Existing fetch/action flows are preserved; this pass is UI/UX-focused and app-local to `apps/site-a`.
