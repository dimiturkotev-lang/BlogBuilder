# Phase 8 - Site-A Publish Reconciliation

## Scope
This adds a lightweight, internal reconciliation pass for site-a to verify that `publish_jobs` state still matches site-a published output.

## Placement
- Site-a reconciliation logic: `apps/site-a/lib/publishing/reconciliation.ts`
- Site-a admin reconciliation read/actions: `apps/site-a/lib/admin/publish-reconciliation.ts`
- Internal admin surface: `apps/site-a/app/admin/publish-jobs`

This preserves the shared publish runner contract in `packages/publishing`.

## Reconciled definition (site-a now)
A publish job is considered reconciled when all of the following hold:
- `publish_jobs.job_status = 'published'`
- `publish_jobs.published_url` exists
- matching `site_a_published_pages` output exists for the job
- published output still points to expected identifiers/shape:
  - expected `article_draft_id`
  - expected `article_version_id`
  - expected `layout_id` (resolved as `article_versions.layout_id ?? article_drafts.layout_id`)
  - expected `slug`
  - expected site domain and canonical URL alignment

## Outcome shape
- `ok`: all required checks matched
- `warning`: non-terminal divergence (currently: job not in `published` status)
- `mismatch`: output exists but points to wrong values
- `missing`: required artifact is missing

Reason codes are machine-readable and persisted per reconciliation event.

## Persisted reconciliation signal
Durable storage uses existing `logs` table (no new reconciliation table):
- `entity_type = 'publish_job'`
- `event_type = 'publish_job_reconciled'`
- `message` summary and structured `details.reconciliation`

This keeps `publish_jobs` as source of truth and avoids duplicate lifecycle state.

## Durable architecture vs temporary site-a details
Durable:
- Reconciliation compares durable publish lifecycle (`publish_jobs`) against publish sink output.
- Outcomes and reason codes are machine-readable and persisted in audit logs.
- Shared runner contract remains unchanged; reconciliation is read-mostly and side-effect free except logging.

Temporary (site-a specific for Phase 8):
- Concrete sink being checked is `site_a_published_pages`.
- URL/canonical shape currently follows site-a route prefix and `siteConfig.domain`.
- Duplicate detection currently checks by `(site_id, article_version_id)` and `(site_id, canonical_url)` within `site_a_published_pages`.

## Future expansion points (not in this step)
- Add site-b reconciliation adapter reusing the same outcome/reason structure.
- Add deeper rendering payload-hash checks.
- Add auto-repair workflows (kept out intentionally for this phase).
