# Phase 10: Multilingual Content Model and Translation Workflow

## Objective

Design a durable multilingual architecture so one approved source article can produce translated variants with independent editorial lifecycle and independent publishing state per site/language, without duplicating app-level publishing or rendering logic.

## Scope

This phase focuses on data model and workflow architecture first:

- multilingual article modeling
- translation lineage
- editorial workflow per language
- per-site and per-language publish behavior
- layout/asset behavior across translations

Out of scope for this phase:

- final GPT translation prompt/contract details
- UI polish and advanced translator productivity tooling

## Current Baseline (Validated)

The existing pipeline already provides:

- editable article state in `article_drafts`
- immutable snapshots in `article_versions`
- approvals tracked per draft/version in `approvals`
- per-target publishing lifecycle in `publish_jobs`
- site targeting via `content_request_targets`
- shared publish runner in `packages/publishing`
- shared rendering payload contracts in `packages/rendering`

## Recommended Multilingual Model

### Core decision

Keep `article_drafts` and `article_versions` as the primary editorial entities.
Do not create a separate translation-draft subsystem.

Add a lightweight linking entity to represent translation families and lineage.

### Conceptual entities

1. Source article
- A normal `article_drafts` row with locale (for example `en-US`).
- Linked in translation table as `is_source = true`.

2. Translated variant
- A sibling `article_drafts` row for locale (for example `fr-FR`).
- Own `article_versions` stream and own approvals.

3. Translation family
- A shared `translation_family_id` groups all language variants of the same article concept.

4. Lineage anchor
- Translation records point to source draft and source version used at translation creation.
- Translated versions also optionally pin `translation_source_version_id` for immutable provenance.

## Minimum Durable Schema Changes

### 1) Make locale first-class on drafts and versions

Add columns:

- `article_drafts.locale text not null`
- `article_versions.locale text not null`

Rationale:

- locale should belong to the content entity itself
- avoids relying only on `content_request_targets.target_locale`
- allows one content request to eventually map to multiple locales per site

### 2) Add translation lineage on versions

Add column:

- `article_versions.translation_source_version_id uuid null references article_versions(id)`

Rationale:

- immutable record of which source version a translated version came from
- supports stale-translation detection and retranslation workflows

### 3) Add translation linking table

Create table `article_translations` with minimum fields:

- `id uuid pk`
- `article_draft_id uuid not null unique`
- `translation_family_id uuid not null`
- `locale text not null`
- `is_source boolean not null default false`
- `source_article_draft_id uuid null`
- `source_article_version_id uuid null`
- `translation_status text not null default 'not_requested'`
- timestamps

Uniqueness:

- unique `(translation_family_id, locale)`

Rationale:

- keeps multilingual relationships explicit and queryable
- keeps core editorial tables unchanged

### 4) Allow multiple locale targets per site

Current unique constraint on `content_request_targets` is `(content_request_id, site_id)`.
That blocks per-language targets for the same site.

Change to:

- unique `(content_request_id, site_id, target_locale)`

Also normalize target locale behavior:

- backfill existing null `target_locale` from `sites.default_locale`
- enforce non-null target locale for new rows

### 5) Persist site locale capability in DB

Create table `site_locales`:

- `site_id uuid not null references sites(id)`
- `locale text not null`
- `is_default boolean not null default false`
- `status text not null default 'active'`
- timestamps

Uniqueness:

- unique `(site_id, locale)`

Rationale:

- DB-backed source of truth for locale support
- compatible with current app capability model
- scales to 5-10 sites and many locales

## Reuse vs Sibling vs Linking Recommendation

Recommended approach:

- reuse `article_drafts` and `article_versions`
- create sibling draft/version records per locale
- add lightweight `article_translations` for family + lineage

Not recommended:

- separate translation-specific draft/version tables
- storing lineage only in JSON metadata

## Editorial Independence Per Translation

Each translated draft/version has independent:

- proofreading/review (`draft_status`, `approvals`)
- SEO fields (`seo_title`, `seo_description`, `seo_keywords`)
- slug/permalink (`slug`)
- approval decisions and notes
- publish jobs and retries
- published URL and publication timing

## Per-Site and Per-Language Publishing Model

### Publish job identity

A publish job remains one row per:

- article draft/version
- site target
- locale target

### Enqueue rule

At approval time for a draft locale `L`:

- queue jobs only for `content_request_targets` with effective locale `L`
- reject/enforce mismatch where draft locale differs from target locale

### Site support rule

Before enqueue/publish:

- target locale must be active in `site_locales` for target site

### Failure isolation

Unchanged from phase 9:

- each site/language publish job is independent
- failures do not rollback other languages or sites

## Layout and Asset Behavior for Translations

### Layout

Default behavior:

- translation draft inherits source `layout_id` at creation

Override policy:

- translation draft may override layout before approval

Reasoning:

- preserves structure by default
- allows language-specific readability adjustments where needed

### SEO and slug

Always language-specific on translation draft/version:

- title/excerpt/SEO fields/slug are independently editable

### Assets and alt text

Recommended MVP behavior:

- asset binaries can remain shared by reference (`asset_id`)
- language-specific alt/caption should live on translated content snapshot
- if localized media metadata is needed globally later, add `asset_localizations`

Linked vs language-specific summary:

- linked/shared: translation family id, source lineage refs, optional asset binaries
- language-specific: body content, SEO, slug, approvals, publish jobs, published URL, alt/caption text in content snapshot

## MVP Translation Workflow

1. Approve source article (for example English).
2. User triggers "Create translation" for locale `L` from an approved source version.
3. System creates sibling translation draft with:
- locale `L`
- copied layout and initial structured content
- `article_translations` row linking to source draft/version
4. Translation content is generated or edited.
5. Human proofread/review runs through normal editorial statuses.
6. Snapshot translation into `article_versions` (lineage pinned).
7. Final approval enqueues publish jobs only for matching site+locale targets.
8. Translation publishes independently and is observable in existing publish dashboards.

## Translation Lineage Rules

1. Every source draft must have one `article_translations` row with `is_source = true`.
2. Every translated draft must reference source draft and source version.
3. Every translated version should store `translation_source_version_id`.
4. If source publishes a newer version, existing translations may be marked `stale_source` in `translation_status`.

## MVP Implementation Order (Safe Rollout)

1. Schema migration foundation
- add locale columns
- add lineage column
- create `article_translations`
- update `content_request_targets` uniqueness
- create `site_locales`

2. Backfill
- set locale for existing drafts/versions
- seed one translation family row for existing content as source-only
- backfill `site_locales` from `sites.default_locale`

3. Domain/service layer
- add translation creation action from approved source version
- add locale-matching guard in approval-to-publish enqueue path
- expose translation family/lineage in admin queries

4. Publishing runner compatibility
- no major runner redesign
- enforce locale compatibility before dispatch

5. Rendering/read model
- continue using shared rendering payloads
- include locale and lineage metadata where useful for admin/read APIs

6. Observability
- add translation_family_id and locale filters in publish/admin diagnostics

## Rollout Notes

- Keep old paths compatible during migration by backfilling and then enforcing not-null constraints.
- Gate translation creation behind a feature flag first.
- Do not duplicate publishing or rendering logic inside `apps/*`.
- Keep all cross-site multilingual behavior in shared packages + Supabase schema.

## Acceptance Criteria for Phase 10 Foundation

1. A source article can have one or more translated sibling drafts.
2. Each translation has independent statuses, approvals, and publish jobs.
3. Lineage to exact source version is queryable.
4. One content request can target the same site in multiple locales.
5. Existing non-translation publishing remains functional.
6. Shared runner and shared rendering remain single-source implementation points.
