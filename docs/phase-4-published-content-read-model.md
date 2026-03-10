# Phase 4 — Published-Content Read Model and Website Data Access

## Context

This document defines the authoritative read model for website-facing content
in the Shelly content pipeline. It answers one question: **how do websites
safely and efficiently fetch live published articles from the shared Supabase
system without touching internal editorial state?**

Phases 1–3 established:
- Core schema: `article_drafts`, `article_versions`, `publish_jobs`, `sites`,
  `content_request_targets`, and all editorial workflow tables
- Editorial approval flow through `draft_status` and `approvals`
- Phase 3 preview/rendering contract and `build_render_payload()` assembler

This document does **not** implement publishing automation. It defines the
data contract that sits between the publishing system (Phase 5) and the
website rendering layer (Phase 4 rendering architecture doc).

---

## 1. Defining "Published" — Source of Truth

### 1a. What makes an article publicly readable

An article is website-readable when **all three conditions hold simultaneously:**

| Condition | Table / Column | Value |
|---|---|---|
| A publish job completed successfully | `publish_jobs.job_status` | `'completed'` |
| The job has a target site | `publish_jobs.content_request_target_id → content_request_targets.site_id` | non-null |
| The target site is active | `sites.status` | `'active'` |

A `draft_status` value on `article_drafts` is **not** the publication gate.
`draft_status` tracks editorial progress. A completed `publish_jobs` row is the
definitive statement that an article is live for a given site.

This separation is intentional:
- Editors can keep working on a draft (creating new versions) after the initial
  publish. The currently-live content is the completed publish job's payload,
  not the draft's current state.
- A draft can be retracted editorially (reset to `editing`) without touching
  the live payload — the retraction is handled by a new publish job that
  supersedes the previous one (or by an explicit unpublish job in Phase 5).

### 1b. Multiple publish jobs per article/site

One `article_draft_id` may have many `publish_jobs` rows over its lifetime:

```
publish_jobs for draft d_001, site "site-a":
  job 1 → completed 2026-03-01  (first publish)
  job 2 → completed 2026-03-05  (republish with updated content)
  job 3 → failed    2026-03-07  (failed attempt — ignored)
  job 4 → completed 2026-03-10  (republish after fix)
```

**The live article for a given (site, slug) is the most recently completed
publish job for that combination.** Failed or superseded jobs are retained
for audit but are never surfaced to websites.

### 1c. `publish_jobs.payload_snapshot` as the frozen content record

When a publish job completes, the publishing adapter stores the fully assembled
render payload in `publish_jobs.payload_snapshot`. This JSONB column is the
website's primary content source.

**Why freeze the payload at publish time:**
- The article's editorial state may change after publishing (new draft version,
  layout edits). The live website must not reflect unpublished changes.
- Replaying a publish is auditable — the exact payload that was live at any
  point in time is always recoverable from `publish_jobs`.
- Website serving becomes independent of the editorial database query cost.
  Fetching a published article is a single-row lookup on `publish_jobs`, not
  a multi-table join across editorial tables.

**When `payload_snapshot` is null:**
During Phase 4, before publishing automation exists, `payload_snapshot` may
be null on newly completed jobs. The read model falls back to calling
`build_render_payload(article_version_id)` at fetch time. This fallback must
be implemented in the API layer but treated as temporary — Phase 5 publishing
automation must always populate `payload_snapshot`.

---

## 2. Recommended Data Access Approach: DB View + SQL Function + Edge Function

### 2a. Options evaluated

| Option | Assessment |
|---|---|
| **Raw table access from website** | Rejected. Exposes editorial schema to the website layer. Any schema change risks breaking website queries. Websites would need RLS configured for anonymous access across many editorial tables. |
| **SQL view only** | Insufficient. A view can surface the join correctly but cannot conditionally fall back to `build_render_payload()` when `payload_snapshot` is null, and cannot resolve asset public URLs. |
| **SQL function returning JSON** | Better. Can encapsulate the lookup and payload fallback. But asset URL resolution and site-config enrichment require app-layer logic. |
| **App-layer only (Edge Function or Next.js API route)** | Works but duplicates query logic across site apps. Harder to enforce the editorial field exclusion boundary. |
| **Hybrid (recommended):** DB view + DB function + Edge Function | Best for MVP. The DB view defines the join and the "published" filter. The DB function wraps it into a typed JSON lookup. The Edge Function resolves asset URLs and enforces the public/editorial field boundary. Sites call one Edge Function endpoint — they never write SQL. |

### 2b. The recommended hybrid stack

```
Website (Next.js site app)
    │
    │  supabase.functions.invoke('get_published_article', { site_domain, slug })
    │  supabase.functions.invoke('get_site_article_listing', { site_domain, limit, offset })
    ▼
Supabase Edge Function (one per query pattern)
    │  Verifies site domain is active
    │  Resolves asset public_url fields (synchronous URL computation)
    │  Strips editorial-only fields
    │  Injects `delivery` and `site` context envelopes
    ▼
DB function / view
    │  get_published_article_raw(p_domain, p_slug) → jsonb
    │    Queries: published_articles_v → payload_snapshot
    │             Falls back to build_render_payload() if snapshot null
    ▼
published_articles_v  (security_invoker view)
    JOIN: publish_jobs → content_request_targets → sites → article_versions
    WHERE: job_status = 'completed', sites.status = 'active'
    ORDER BY: completed_at DESC (per site+slug group)
```

### 2c. Why this split works

- **`published_articles_v`** — the canonical join. One place defines what
  "published" means. If the definition changes (e.g. adding an `unpublished_at`
  column), it changes here only.
- **DB functions** — the lookup and fallback logic. Testable via `SELECT`
  in the Supabase SQL editor. No app-layer SQL duplication.
- **Edge Function** — the public boundary layer. It is the only surface that
  any website may call. It enforces field exclusion, computes storage URLs,
  and injects site context. The websites are shielded from all schema internals.
- **Website site apps** — call the Edge Function, receive a typed
  `PublishedArticlePayload`, render. No Supabase table knowledge required.

---

## 3. `published_articles_v` — The Core Published View

This view is the single source of truth for "what is currently live on a given
site." It does **not** expose editorial-only columns. It returns one row per
(site, slug) — the most recently completed publish job.

### Definition (logical — not the final SQL)

```sql
CREATE OR REPLACE VIEW published_articles_v
WITH (security_invoker = true)
AS
SELECT DISTINCT ON (s.id, av.slug)
  -- Publish job identity
  pj.id                    AS publish_job_id,
  pj.payload_snapshot,
  pj.published_url,
  pj.completed_at          AS published_at,
  pj.publish_mode,
  pj.article_version_id,
  pj.article_draft_id,

  -- Site identity
  s.id                     AS site_id,
  s.slug                   AS site_slug,
  s.name                   AS site_name,
  s.domain                 AS site_domain,
  s.default_locale,

  -- Site-scoped target (locale, status)
  crt.id                   AS content_request_target_id,
  crt.target_locale,

  -- Article version (non-editorial fields only)
  av.slug                  AS article_slug,
  av.title,
  av.excerpt,
  av.seo_title,
  av.seo_description,
  av.seo_keywords,
  av.version_number,
  av.layout_key_snap,
  av.created_at            AS version_created_at

FROM publish_jobs pj
JOIN content_request_targets crt ON crt.id = pj.content_request_target_id
JOIN sites s ON s.id = crt.site_id
JOIN article_versions av ON av.id = pj.article_version_id

WHERE pj.job_status  = 'completed'
  AND pj.article_version_id IS NOT NULL
  AND s.status       = 'active'

ORDER BY
  s.id,
  av.slug,
  pj.completed_at DESC;  -- DISTINCT ON keeps the most recent per (site, slug)
```

**Columns intentionally excluded:**

| Excluded column | Why |
|---|---|
| `article_drafts.draft_status` | Editorial state; not a publication signal |
| `article_drafts.body_raw` | Raw editor text; not rendered on sites |
| `article_drafts.revision_reason` | Internal editorial annotation |
| `article_drafts.featured_image_plan` | Planning field; not a content field |
| `article_drafts.metadata` | Editorial metadata; may contain internal notes |
| `article_versions.version_notes` | Human annotation; must never appear on sites |
| `article_versions.body_raw` | Same as above |
| `article_versions.featured_image_plan` | Planning only |
| `article_versions.body_structured` | Full JSONB; served via payload_snapshot or assembler |
| `approvals.*` | Internal approval workflow; never website-facing |
| `publish_jobs.error_message` | Internal error detail |
| `publish_jobs.retry_count` | Internal job management |
| `sites.updated_at`, `sites.created_at` | Administrative; not website-relevant |

**RLS on `published_articles_v`:**
`security_invoker = true` means the view respects the caller's RLS context.
For the Edge Function (which runs as service role or with a short-lived JWT),
this is unrestricted. Anonymous (anon role) access to this view is not granted
by default — all website access goes through the Edge Function which uses the
service role key, never the anon key.

---

## 4. Canonical Lookup Patterns

### 4a. Fetch published article by site + slug

**Used by:** article page (`/articles/[slug]`), `generateMetadata()`, ISR revalidation

```sql
-- Logical query (wrapped in Edge Function)
SELECT *
FROM published_articles_v
WHERE site_domain  = :domain     -- from Edge Function; derived from Host header
  AND article_slug = :slug
LIMIT 1;
-- DISTINCT ON already guarantees one row per (site, slug)
-- LIMIT 1 is defensive redundancy
```

**Resolution logic in the Edge Function:**
1. Query `published_articles_v` with (domain, slug)
2. If no row → return `null` → website renders 404
3. If `payload_snapshot IS NOT NULL` → return it (enriched with `delivery` + `site`)
4. If `payload_snapshot IS NULL` → call `build_render_payload(article_version_id)` → enrich → return

### 4b. Fetch recent published articles for one site (listing page)

**Used by:** homepage article list, category pages, sitemap generation

```sql
SELECT
  publish_job_id,
  article_slug              AS slug,
  title,
  excerpt,
  seo_title,
  published_at,
  layout_key_snap,
  target_locale
FROM published_articles_v
WHERE site_domain = :domain
ORDER BY published_at DESC
LIMIT  :limit      -- default 10
OFFSET :offset;    -- for pagination
```

This query returns **listing metadata only** — no body content. The article
body is fetched only when a specific slug is requested (Pattern 4a). This
keeps listing queries fast and payload-light regardless of article size.

### 4c. Fetch published article metadata for Open Graph / head (head-only fetch)

**Used by:** link preview generation, sitemap `<lastmod>`, RSS feed

```sql
SELECT
  article_slug              AS slug,
  title,
  excerpt,
  seo_title,
  seo_description,
  seo_keywords,
  published_at,
  published_url
FROM published_articles_v
WHERE site_domain = :domain
  AND article_slug = :slug
LIMIT 1;
```

This is a subset of Pattern 4a used when only head/meta data is needed —
no payload resolution, no block rendering. The Edge Function exposes this
as a separate lightweight endpoint.

### 4d. Fetch all published slugs for one site (static generation)

**Used by:** Next.js `generateStaticParams()`, sitemap builder

```sql
SELECT article_slug AS slug
FROM published_articles_v
WHERE site_domain = :domain
ORDER BY published_at DESC;
```

Returns only slugs — the minimal shape for `generateStaticParams`. No content
fetched in this pass.

---

## 5. Published Article Payload Shape for Websites

The website receives a `PublishedArticlePayload` — a strict subset of the
Phase 3 preview contract with three additions (`delivery`, `site`,
`listing_meta`) and all editorial-only fields removed.

### 5a. Full published payload

```jsonc
{
  // ── Contract version ──────────────────────────────────────────────────────
  "schema_version": 1,
  "assembled_at":   "2026-03-10T14:05:00Z",

  // ── Article rendering fields (from article_versions, editorial-stripped) ──
  "article": {
    "title":           "How to Choose the Right CRM in 2026",
    "slug":            "how-to-choose-right-crm-2026",
    "excerpt":         "A practical buyer's guide for growing sales teams.",
    "seo_title":       "Best CRM for Growing Teams in 2026 | Shelly",
    "seo_description": "Compare the top CRM platforms by pipeline and cost.",
    "seo_keywords":    ["crm", "sales software", "crm comparison"]
    // version_notes excluded — internal editorial annotation
  },

  // ── Layout metadata ───────────────────────────────────────────────────────
  "layout": {
    "layout_key":     "standard_article",   // renderer's template dispatch value
    "name":           "Standard Article",
    "schema_version": 1,
    "slot_order":     ["hero_image", "intro", "body", "conclusion"]
  },

  // ── Slot definitions ──────────────────────────────────────────────────────
  "slot_definitions": [
    {
      "slot_key":      "hero_image",
      "slot_name":     "Hero Image",
      "slot_type":     "media",
      "is_required":   false,
      "display_order": 1
    }
    // ... one per slot in the selected layout
  ],

  // ── Resolved slot content ─────────────────────────────────────────────────
  // Identical to Phase 3 preview contract Section 5.
  // All assets include resolved public_url at this point.
  "slots": {
    "hero_image": [
      {
        "assignment_type": "block_ref",
        "display_order":   1,
        "block": {
          "id":   "b_Jx2wCg6mFp",
          "type": "image",
          "slot": "hero_image",
          "order": 1,
          "data": {
            "alt_text":   "Professional reviewing CRM dashboard",
            "caption":    null,
            "width_hint": "full",
            "link_url":   null
          }
        },
        "asset": {
          "asset_id":        "as_001...",
          "public_url":      "https://cdn.supabase.co/storage/v1/object/public/...",
          "alt_text":        "Professional reviewing CRM dashboard",
          "caption":         null,
          "attribution":     "Photo by Pexels",
          "mime_type":       "image/jpeg",
          "width_px":        1200,
          "height_px":       630
          // storage_bucket, storage_path excluded from public payload
          // file_size_bytes excluded (internal metadata)
        },
        "text_override": null
      }
    ],
    "intro":      [ /* ... */ ],
    "body":       [ /* ... */ ],
    "conclusion": [ /* ... */ ]
  },

  // ── Delivery context (new in live payload) ────────────────────────────────
  // Added by the Edge Function. Not part of the Phase 3 preview contract.
  "delivery": {
    "publish_job_id": "uuid",
    "published_at":   "2026-03-10T14:05:00Z",   // publish_jobs.completed_at
    "canonical_url":  "https://site-a.com/articles/how-to-choose-right-crm-2026",
    "publish_mode":   "static"                   // "static" | "dynamic"
  },

  // ── Site context (new in live payload) ───────────────────────────────────
  "site": {
    "site_id":        "uuid",
    "site_slug":      "site-a",
    "name":           "Shelly Site A",
    "domain":         "site-a.com",
    "default_locale": "en",
    "target_locale":  "en"   // from content_request_targets.target_locale
                             // may differ from default_locale in future
  },

  // ── Listing metadata (derived, lightweight) ──────────────────────────────
  // Included in the full payload so listing pages can be rendered without
  // a second fetch. Omitted from the head-only endpoint (Pattern 4c).
  "listing_meta": {
    "version_number":  2,
    "layout_key":      "standard_article"
    // Future: reading_time_minutes, primary_topic, author_display_name
  }
}
```

### 5b. Fields excluded from the public payload and why

| Excluded field | Source | Reason |
|---|---|---|
| `version_notes` | `article_versions` | Editorial annotation; admin-only |
| `body_raw` | `article_versions` | Unstructured editor text; never rendered |
| `featured_image_plan` | `article_versions` | Planning field for asset sourcing |
| `metadata` (draft/version) | `article_drafts` / `article_versions` | Internal tagging; not rendering-relevant |
| `asset.storage_bucket` | `assets` | Internal storage path component |
| `asset.storage_path` | `assets` | Internal; `public_url` is the public form |
| `asset.file_size_bytes` | `assets` | Internal/administrative |
| `asset.asset_status` | `assets` | Internal status field |
| `asset.uploaded_by` | `assets` | Internal; user identity |
| `layout.layout_id` | `layouts` | UUID not needed by renderer; `layout_key` is sufficient |
| `delivery.content_request_target_id` | `content_request_targets` | Internal FK |
| Any `approvals` fields | `approvals` | Internal workflow state |
| Any `article_drafts` status fields | `article_drafts` | Editorial state |

### 5c. Listing-only payload (Patterns 4b and 4d)

The listing payload is a strict subset used for index pages and
`generateStaticParams`. It has no `slots` and no `slot_definitions`:

```jsonc
{
  "schema_version": 1,
  "slug":           "how-to-choose-right-crm-2026",
  "title":          "How to Choose the Right CRM in 2026",
  "excerpt":        "A practical buyer's guide for growing sales teams.",
  "seo_title":      "Best CRM for Growing Teams in 2026 | Shelly",
  "published_at":   "2026-03-10T14:05:00Z",
  "canonical_url":  "https://site-a.com/articles/how-to-choose-right-crm-2026",
  "layout_key":     "standard_article",
  "target_locale":  "en"
}
```

This is returned by the listing Edge Function endpoint without calling
`build_render_payload()` — the listing data comes entirely from
`published_articles_v` columns.

---

## 6. Site Scoping

### 6a. How site identity is established

Every article published to a website goes through a `content_request_target`
row that explicitly links a `content_request` to a `site`. This is the
creation-time intent: "this article is requested for site X."

The full FK chain:
```
article_drafts.content_request_id
  → content_requests.id
    → content_request_targets.content_request_id
      → content_request_targets.site_id
        → sites.id
```

`publish_jobs.content_request_target_id` then anchors the publish job to the
specific (content_request, site) pair. This means:

- One article draft can be published to multiple sites (one publish job per
  `content_request_target`).
- The same slug on two different sites is not a conflict — scoping is always
  (site_id + slug), never slug alone.
- `published_articles_v` always filters by `site_domain` first, making
  cross-site content leakage geometrically impossible.

### 6b. One article body, multiple site targets

For Phase 4 MVP, one `article_draft` / `article_version` pair serves all
target sites. The payload is identical across sites (same body, same slots),
with only the `delivery.canonical_url` and `site` context differing.

This is the correct MVP approach. If sites need different bodies for the same
topic (different tone, different examples), the correct model is separate
`content_requests` with separate `article_drafts` — not a single draft with
per-site body divergence.

### 6c. Locale scoping

`content_request_targets.target_locale` is already present in the schema.
For Phase 4 MVP:
- All content is in the site's `default_locale`
- `target_locale` defaults to `sites.default_locale` at publish time if null
- The live payload includes `site.target_locale` so the renderer can set
  `<html lang="...">` correctly
- Multi-locale articles (same topic, different locale bodies) = separate
  `content_requests` + separate `article_drafts`. No schema change needed.

---

## 7. Slug Uniqueness Strategy

### 7a. Uniqueness scope

Slug uniqueness is **per-site**, not global. The same `slug` value may exist
across different sites with completely different content.

The uniqueness constraint should be enforced at two levels:

**Level 1 — Application gate (at publish time):**
Before completing a publish job, the publishing adapter checks:
```sql
SELECT count(*)
FROM published_articles_v
WHERE site_domain  = :domain
  AND article_slug = :slug
  AND publish_job_id != :current_job_id;
```
If count > 0 and this is a fresh publish (not a republish of the same draft),
the adapter either (a) generates a unique slug variant, or (b) rejects with
an error for the admin to resolve.

**Level 2 — `published_articles_v` design:**
The view uses `DISTINCT ON (s.id, av.slug)` ordered by `completed_at DESC`,
which means even if two different drafts with the same slug on the same site
somehow both got published, only the most recently published one is served.
This is a graceful fallback, not a substitute for Level 1.

### 7b. Republish / update cases

When the same draft is republished (new version, same slug), the new publish
job has a later `completed_at`. `DISTINCT ON` in `published_articles_v` picks
it automatically. No slug update is needed. No previous job row is deleted.

The website's ISR revalidation (`revalidate = 60` in Next.js) will pick up the
new payload within 60 seconds of the new publish job completing. For immediate
invalidation, a publish webhook (Phase 5) can call Next.js's
`revalidatePath('/articles/<slug>')` on completion.

### 7c. Slug changes

If an article's slug changes between publishes (e.g. title revised after first
publish):
1. A new publish job completes with `article_versions.slug = new_slug`
2. `published_articles_v` now has two rows for this site:
   - `old_slug` → completed job 1 (still live; not removed automatically)
   - `new_slug` → completed job 2 (the new live article)
3. The old slug remains live, serving stale content

**This is intentional for MVP.** Slug redirects (301 from old to new) are a
Phase 5 concern and require an explicit redirect table or a publish-time
unpublish job for the old slug. The read model does not attempt to detect
slug changes automatically.

---

## 8. Published URL Storage

### 8a. Where published URLs live

`publish_jobs.published_url` stores the canonical URL of the live article at
the moment the job completed. This is set by the publishing adapter at job
completion time and is the authoritative record.

Format: `https://<site.domain>/<path>/<slug>`
Example: `https://site-a.com/articles/how-to-choose-right-crm-2026`

The URL is also included in the published payload as
`delivery.canonical_url`. The website renders this value as:
- `<link rel="canonical" href="...">` in `<head>`
- `og:url` in Open Graph metadata
- `url` in JSON-LD Article structured data

### 8b. Why not compute the URL from domain + slug at render time

Computing it at render time (`https://<site.domain>/articles/<slug>`) is
simpler, but storing it on `publish_jobs` has three benefits:
1. **Auditability** — the exact URL that was live at any point in time is
   recoverable.
2. **Flexibility** — the URL structure may differ per site (site-A uses
   `/articles/`, site-B uses `/blog/`). Storing the computed URL means the
   path structure is encoded once at publish time, not duplicated in the
   renderer.
3. **Phase 5 integration** — publish job webhooks, sitemaps, and CDN
   invalidation all need the exact URL; they cannot be expected to reconstruct it.

---

## 9. Missing and Unpublished Article Handling

### 9a. Article not found

When `published_articles_v` returns no row for (domain, slug):

| Website behaviour | Response code |
|---|---|
| Next.js: call `notFound()` | 404 |
| Edge Function: return `{ found: false }` | 200 with null payload |

The website page loader pattern:
```ts
const payload = await getPublishedArticle(params.slug)
if (!payload) notFound()
```

A 404 page is site-specific and is not part of `@shelly/rendering`.

### 9b. Unpublishing

Unpublishing is not implemented in Phase 4 (no publishing automation yet).
When Phase 5 adds unpublishing, the two options are:

**Option A — Job-based unpublish:** A new publish job with `publish_mode = 'unpublish'`
and `job_status = 'completed'` is written. `published_articles_v` is updated
to exclude articles with the most recent job being an unpublish job. The view's
`WHERE` clause is extended to: `pj.publish_mode != 'unpublish'`.

**Option B — Explicit flag:** Add `unpublished_at timestamptz` to `publish_jobs`
or `sites_content_targets`. The view filters `WHERE unpublished_at IS NULL`.

**Recommendation: Option A (job-based unpublish).** It preserves the immutable
append-only record of publish events. The view's filter is the only thing that
changes, and the website's behaviour (404 on missing row) is already correct.
No schema change needed: `publish_mode` CHECK already exists on `publish_jobs`.

### 9c. Site taken offline

If `sites.status` changes to `'inactive'`, `published_articles_v` excludes
all rows for that site immediately (the view's `WHERE s.status = 'active'`
filter). The website returns 404 for all article requests. The site app's
root `layout.tsx` may separately handle a status check to return a maintenance
page at the infra level.

---

## 10. Security Boundary

The websites must never have access to:

| Table | Reason |
|---|---|
| `article_drafts` | Contains in-progress editorial content, revision history, internal notes |
| `article_versions.*` raw | `body_raw`, `version_notes`, `metadata`, `featured_image_plan` are editorial-only |
| `approvals` | Internal workflow state |
| `article_briefs` | Planning documents; not published content |
| `content_requests` | Internal commissioning data |
| `writer_handoffs` | Internal assignment data |
| `article_slot_assignments` | Resolved into `payload_snapshot` at publish time |
| `assets.storage_path` / `storage_bucket` | Infrastructure internals; only `public_url` is public |
| `article_preview_readiness_v` | Internal validation state |

**Enforcement mechanism:**
- The websites call only two Edge Functions: `get_published_article` and
  `get_site_article_listing`. Neither function is callable without the Edge
  Function JWT.
- RLS on all editorial tables denies access to the `anon` role.
- `published_articles_v` is accessible only to the service role (used inside
  the Edge Function), never to the anon role.
- The Edge Functions validate the `site_domain` against `sites.domain` and
  `sites.status = 'active'` before returning any content, blocking enumeration
  of inactive sites.

---

## 11. Minimal Next Implementation Steps

These are the concrete items to build next, in priority order. No migrations
or code should be written until the spec is accepted.

| # | Item | Type | Blocked by |
|---|---|---|---|
| 1 | **`published_articles_v` view** | DB migration | Layout seed migration (Phase 4 P0 from admin workflow spec) |
| 2 | **`get_published_article_raw(p_domain text, p_slug text)` DB function** | DB migration | `published_articles_v` |
| 3 | **`get_site_article_listing_raw(p_domain text, p_limit int, p_offset int)` DB function** | DB migration | `published_articles_v` |
| 4 | **`get_published_article` Edge Function** | Supabase Edge Function | DB functions above |
| 5 | **`get_site_article_listing` Edge Function** | Supabase Edge Function | DB functions above |
| 6 | **`PublishedArticlePayload` TypeScript types** | `@shelly/rendering/types` | None |
| 7 | **`lib/api.ts` per site app** | Next.js site code | Edge Functions, types |
| 8 | **Layout seed migration** | DB migration | None (P0 blocker for all Phase 4 validation) |

### On item 1 — the view is required before any Phase 4 testing

Until `published_articles_v` exists:
- No test data can flow through the expected lookup path
- The edge functions cannot be written (no table to query against)
- `generateStaticParams` in the Next.js apps will always return an empty array

The view migration is therefore the next concrete action item after this spec.

### On `payload_snapshot` being null

The DB function for item 2 must handle the fallback path:
```
IF payload_snapshot IS NOT NULL
  RETURN payload_snapshot;
ELSE
  RETURN build_render_payload(article_version_id);
END IF;
```

This dual-path approach means the system is functional in Phase 4 (before
publishing automation stores snapshots) and yet automatically upgrades to
snapshot-serving in Phase 5 with no code change in the website layer.

---

## 12. Compatibility with Future Phases

| Future need | How this model supports it |
|---|---|
| **Publishing automation (Phase 5)** | `publish_jobs` is already the source of truth. The automation writes `payload_snapshot` and `published_url` on completion. The read model works before and after. |
| **Sitemap generation** | Pattern 4d (`get_all_published_slugs`) plus `delivery.canonical_url` from Pattern 4a provide everything a sitemap builder needs. |
| **RSS / Atom feed** | Pattern 4b (listing) plus `published_at` and `excerpt` provides the minimal feed data. |
| **Multi-locale articles** | `target_locale` is already in the payload. Future locale-prefixed routes (`/en/articles/slug`) are a routing-layer concern; no contract change needed. |
| **Unpublishing** | Option A (job-based) requires no schema change. View filter change only. |
| **5–10 websites** | Each site is a `sites` row. Adding a site = one `INSERT`. No code changes to the read model or Edge Functions. |
| **CDN invalidation** | `publish_jobs.published_url` is the URL to invalidate. Phase 5 calls CDN API with it on job completion. |
| **Author attribution** | `article_versions.created_by → auth.users` can be joined and included in the payload. Add to `published_articles_v` and the Edge Function's public payload mapping when needed. Not needed for Phase 4. |
| **Scheduled publishing** | `publish_jobs.queued_at` already exists. A scheduled job checks `queued_at <= now()` and runs the publish. The read model does not change — `job_status = 'completed'` gating already handles the timing. |
