# Phase 3 — Preview and Rendering Contract

## Context

The schema layer is complete. This document defines the exact payload shape
that the admin preview layer and the future website renderer must consume.
It is the single canonical rendering contract for Phase 3. Preview and
publishing later share the same structure — the publishing adapter adds
delivery metadata on top of it.

---

## 1. Where the Contract Is Assembled

Three options were evaluated:

| Option | Verdict |
|--------|---------|
| **SQL view** (`article_render_v`) returning JSON | Impractical. Nested `jsonb_build_object` for resolved slots, blocks, and assets becomes unmaintainable at depth. Views give no benefit over typed code because this payload is not queried — it is fetched once per preview/publish event. |
| **SQL function** returning `jsonb` | Marginally more readable than a view, but still requires all resolution logic in PL/pgSQL including JSONB array manipulation. Hard to test, hard to extend. |
| **App-layer assembler** (recommended) | The assembly function lives in the API/backend service (Edge Function, Node API, or admin panel BFF). It issues two to four simple SQL queries and assembles the typed payload in code. Easily tested, easily versioned, portable to any website adapter. |

**Recommendation: app-layer assembler.**

The assembler performs exactly four queries:

```
1. SELECT * FROM article_versions WHERE id = $version_id
2. SELECT * FROM layouts WHERE id = $layout_id
3. SELECT * FROM layout_slots WHERE layout_id = $layout_id ORDER BY display_order
4. SELECT asa.*, a.* FROM article_slot_assignments asa
     LEFT JOIN assets a ON a.id = asa.asset_id
   WHERE asa.article_version_id = $version_id
   ORDER BY asa.display_order
```

All four return flat rows. The assembler joins and shapes them into the contract
defined below. No recursive SQL, no JSONB aggregation, no risk of query-time
ordering bugs.

The production Supabase call is via the JavaScript client or an RPC wrapper.
A thin `build_render_payload(version_id)` RPC can proxy the assembler if the
admin panel needs the result directly from PostgREST without an intermediary
service.

---

## 2. Top-Level Payload Shape

```jsonc
{
  // ── Identity ─────────────────────────────────────────────────────────────
  "version_id":      "uuid",
  "draft_id":        "uuid",
  "version_number":  1,
  "version_status":  "approved",           // draft_status value at snapshot time

  // ── Readiness ─────────────────────────────────────────────────────────────
  // Included so the admin panel can gate the preview button and display
  // blocking issues without a second round-trip.
  "is_preview_ready": true,
  "readiness_status": "ready",             // values from article_preview_readiness_v
  "readiness_issues": [],                  // [] on ready; array of issue objects if not ready

  // ── Article metadata ──────────────────────────────────────────────────────
  "article": { ... },                      // see Section 3

  // ── Layout metadata ───────────────────────────────────────────────────────
  "layout": { ... },                       // see Section 4

  // ── Resolved slots ────────────────────────────────────────────────────────
  "slots": { ... },                        // see Section 5

  // ── Assembly metadata ─────────────────────────────────────────────────────
  "assembled_at": "2026-03-10T14:00:00Z",
  "schema_version": 1                      // rendering contract version; increment
                                           // only when breaking changes are made
}
```

---

## 3. `article` — Article Metadata

These fields come directly from `article_versions` columns. They are
article-level concerns: routing, SEO, and head-level rendering. They must not
be repeated inside slot payloads.

```jsonc
"article": {
  "title":           "How to Choose the Right CRM in 2026",
  "slug":            "how-to-choose-right-crm-2026",
  "excerpt":         "A practical guide to evaluating CRM platforms ...",
  "seo_title":       "Best CRM for Growing Teams in 2026 | Shelly",
  "seo_description": "Compare the top CRM platforms ...",
  "seo_keywords":    ["crm", "sales software", "crm comparison"],
  "version_notes":   null                  // human annotation from snapshot time
}
```

| Field | Source | Renderer use |
|-------|--------|-------------|
| `title` | `article_versions.title` | `<h1>`, OG title fallback |
| `slug` | `article_versions.slug` | URL path, canonical href |
| `excerpt` | `article_versions.excerpt` | Meta description fallback, card previews |
| `seo_title` | `article_versions.seo_title` | `<title>` tag, `og:title` |
| `seo_description` | `article_versions.seo_description` | `<meta name="description">`, `og:description` |
| `seo_keywords` | `article_versions.seo_keywords` | Optional `<meta name="keywords">` |
| `version_notes` | `article_versions.version_notes` | Admin preview display only; not rendered on site |

---

## 4. `layout` — Layout Metadata

These fields come from the `layouts` row that was selected at version-snapshot
time. They describe the structure contract — not the visual style.

```jsonc
"layout": {
  "layout_id":      "uuid",
  "layout_key":     "standard_article",
  "name":           "Standard Article",
  "schema_version": 1,
  "slot_order":     ["hero_image", "intro", "body", "conclusion"]
}
```

| Field | Source | Renderer use |
|-------|--------|-------------|
| `layout_id` | `article_versions.layout_id` | Internal reference |
| `layout_key` | `article_versions.layout_key_snap` | Template/component selector on renderer |
| `name` | `layouts.name` | Admin preview UI label; not rendered on site |
| `schema_version` | `layouts.schema_version` | Forward-compatibility check in renderer |
| `slot_order` | `layouts.layout_definition->>'slot_display_order_hint'` | Defines render sequence of `slots` object keys |

**`layout_key` is the renderer's primary dispatch value.** The website adapter
looks up `layout_key` and selects the corresponding template or component. This
is the only field the renderer needs for structural dispatch — everything else
in `layout` is informational.

---

## 5. `slots` — Resolved Slot Payloads

`slots` is an object keyed by `slot_key`. Each value is an array of resolved
content items, ordered by `display_order`. An empty array means the slot has
no content (only valid for optional slots).

```jsonc
"slots": {
  "hero_image": [
    {
      "assignment_id":   "uuid",
      "assignment_type": "block_ref",
      "display_order":   1,
      "block":           { ... },          // see Section 5.1 — resolved block
      "asset":           { ... },          // see Section 5.3 — resolved asset (when applicable)
      "text_override":   null,
      "assignment_data": {}
    }
  ],
  "intro": [
    { "assignment_type": "block_ref", "block": { ... }, "asset": null, ... },
    { "assignment_type": "block_ref", "block": { ... }, "asset": null, ... }
  ],
  "body": [ ... ],
  "conclusion": [ ... ]
}
```

The slot object contains all slots defined for the layout, including empty
optional ones. This allows the renderer to reason about missing optional slots
without needing a secondary lookup.

### 5.1 Resolved Block (assignment_type = `block_ref`)

The full block payload is lifted from `body_structured.blocks[]` by matching
`block_id`. The block is included verbatim in the assignment object — no
mutation of the source structure. The assembler reads the block from
`article_versions.body_structured` where `blocks[].id = asa.block_id`.

```jsonc
"block": {
  "id":    "b_kR3mXp9qLz",
  "type":  "paragraph",
  "slot":  "intro",
  "order": 2,
  "data": {
    "html": "<p>Choosing the right CRM can feel overwhelming ...</p>"
  }
}
```

For `image` blocks, the `data.asset_id` field is present inside `block.data`.
The assembler also resolves the referenced asset into the top-level `asset`
field of the assignment object (see Section 5.3), so the renderer never needs
to look up an `asset_id` separately.

```jsonc
"block": {
  "id":   "b_Jx2wCg6mFp",
  "type": "image",
  "slot": "hero_image",
  "order": 1,
  "data": {
    "asset_id":   "fa3b...",
    "alt_text":   "Professional reviewing CRM dashboard",
    "caption":    null,
    "image_plan": "Warm office, laptop screen visible",
    "width_hint": "full",
    "link_url":   null
  }
}
```

### 5.2 Text Override (assignment_type = `text_override`)

Used for auto-generated or publisher-injected text that has no corresponding
block in `body_structured` (e.g. auto-generated table of contents, site
disclaimer):

```jsonc
{
  "assignment_id":   "uuid",
  "assignment_type": "text_override",
  "display_order":   1,
  "block":           null,
  "asset":           null,
  "text_override":   "<ol><li><a href=\"#intro\">Introduction</a></li>...</ol>",
  "assignment_data": { "auto_generated": true }
}
```

### 5.3 Resolved Asset (assignment_type = `asset_ref` or from `image` block)

When an assignment references an asset — either directly (`asset_ref` type) or
via an image block with `data.asset_id` set — the assembler resolves the `assets`
row and includes it in the `asset` field:

```jsonc
"asset": {
  "asset_id":        "fa3b...",
  "storage_bucket":  "article-media",
  "storage_path":    "sites/site-a/articles/2026-03/hero-image.jpg",
  "public_url":      "https://cdn.example.com/article-media/sites/site-a/...",
  "alt_text":        "Professional reviewing CRM dashboard",
  "caption":         null,
  "attribution":     "Photo by Jane D / Unsplash",
  "mime_type":       "image/jpeg",
  "width_px":        1200,
  "height_px":       630,
  "file_size_bytes": 182400
}
```

**`public_url` derivation:** The assembler constructs this using the Supabase
Storage public URL helper:
`supabase.storage.from(storage_bucket).getPublicUrl(storage_path).data.publicUrl`

Public URLs are **never stored in the database**. They are resolved at
assembly time so that CDN configuration changes or bucket policies do not
require data migrations.

When `asset_id` is null (image block without an assigned asset), `asset` is
`null` in the assignment object. The renderer must handle this gracefully —
typically by rendering a placeholder or skipping the image slot display.

---

## 6. `readiness_issues` — Not-Ready Error Payload

The `readiness_issues` array is populated when `is_preview_ready = false`. Each
object is a direct row from `article_preview_readiness_issues_v` translated to
camelCase. The admin panel uses these to display a precise per-slot error panel
before the editor requests preview.

```jsonc
"readiness_issues": [
  {
    "layoutSlotId": "uuid-or-null",
    "slotKey":      "hero_image",
    "issueType":    "unresolved_asset_ref",
    "issueMessage": "Slot \"hero_image\" contains one or more image blocks with no assigned asset_id."
  },
  {
    "layoutSlotId": "uuid",
    "slotKey":      "intro",
    "issueType":    "missing_required_slot",
    "issueMessage": "Required slot \"intro\" has no assignments. Add at least one block or asset."
  }
]
```

When the article is not ready (i.e. `is_preview_ready = false`), the assembler
should still return a valid payload object. Only the `slots` field is omitted
or returned as `null` — all other fields are present so the admin panel can
display the issues alongside article identity and readiness status without
requiring a second call.

### Not-ready payload shape

```jsonc
{
  "version_id":       "uuid",
  "draft_id":         "uuid",
  "version_number":   1,
  "version_status":   "in_review",
  "is_preview_ready": false,
  "readiness_status": "missing_required_slots",
  "readiness_issues": [
    { "slotKey": "intro", "issueType": "missing_required_slot", "issueMessage": "..." }
  ],
  "article":  { ... },
  "layout":   { ... },
  "slots":    null,                  // null when not ready; assembler skips resolution
  "assembled_at":    "2026-03-10T14:00:00Z",
  "schema_version":  1
}
```

---

## 7. Separation of Concerns

| Concern | Lives in | Not in |
|---------|---------|--------|
| URL path, canonical link | `article.slug` | slots |
| Page `<title>` and `og:title` | `article.seo_title` | slots |
| Body content blocks | `slots[slot_key][].block` | `article` |
| Asset public URLs | `slots[slot_key][].asset.public_url` | database |
| Template selection | `layout.layout_key` | `article` |
| Render order | `layout.slot_order` + `assignment.display_order` | block `order` field (secondary) |
| Per-site styling | renderer / site adapter | contract |
| Locale | renderer / site adapter | contract (resolved before assembly) |
| Reading time, word count | renderer | contract |
| Internal links, TOC generation | renderer | contract (TOC may be a `text_override` assignment if pre-generated) |

---

## 8. Reusability Across Admin Preview and Publishing

The same payload is consumed by:

- **Admin panel preview**: assembler called with the latest version ID. Rendered
  in a sandboxed iframe using a preview template for the selected `layout_key`.
- **Publish job**: assembler called with the approved version ID at job dispatch
  time. The `payload_snapshot` stored on `publish_jobs` is this contract
  object, optionally extended with site-specific adapter metadata such as
  `target_url` and `publish_mode`. Storing the full assembled payload on
  `publish_jobs.payload_snapshot` means replay and debugging require no
  re-assembly — the exact payload that was published is always recoverable.
- **Future website adapter**: the adapter receives the contract via an API call
  or queue message, selects the template by `layout.layout_key`, renders each
  slot using `slots[slot_key]`, and posts the result to the website CMS or
  static generation pipeline.

No part of the contract is site-specific. The website adapter adds
site-specific concerns (base URL, theme tokens, locale strings) on top.

---

## 9. Full Example Payload

```jsonc
{
  "version_id":       "av_001...",
  "draft_id":         "ad_001...",
  "version_number":   2,
  "version_status":   "approved",
  "is_preview_ready": true,
  "readiness_status": "ready",
  "readiness_issues": [],

  "article": {
    "title":           "How to Choose the Right CRM in 2026",
    "slug":            "how-to-choose-right-crm-2026",
    "excerpt":         "A practical buyer's guide for growing sales teams.",
    "seo_title":       "Best CRM for Growing Teams in 2026 | Shelly",
    "seo_description": "Compare the top CRM platforms by pipeline, integrations, and cost.",
    "seo_keywords":    ["crm", "sales software", "crm comparison"],
    "version_notes":   "Final approved after reviewer round 2."
  },

  "layout": {
    "layout_id":      "ly_001...",
    "layout_key":     "standard_article",
    "name":           "Standard Article",
    "schema_version": 1,
    "slot_order":     ["hero_image", "intro", "body", "conclusion"]
  },

  "slots": {

    "hero_image": [
      {
        "assignment_id":   "asa_001...",
        "assignment_type": "block_ref",
        "display_order":   1,
        "text_override":   null,
        "assignment_data": {},
        "block": {
          "id":   "b_Jx2wCg6mFp",
          "type": "image",
          "slot": "hero_image",
          "order": 1,
          "data": {
            "asset_id":   "as_001...",
            "alt_text":   "Professional reviewing CRM dashboard on a laptop",
            "caption":    null,
            "image_plan": "Warm office setting, laptop screen visible",
            "width_hint": "full",
            "link_url":   null
          }
        },
        "asset": {
          "asset_id":        "as_001...",
          "storage_bucket":  "article-media",
          "storage_path":    "sites/site-a/2026-03/crm-hero.jpg",
          "public_url":      "https://cdn.example.com/article-media/sites/site-a/2026-03/crm-hero.jpg",
          "alt_text":        "Professional reviewing CRM dashboard on a laptop",
          "caption":         null,
          "attribution":     "Photo by Pexels",
          "mime_type":       "image/jpeg",
          "width_px":        1200,
          "height_px":       630,
          "file_size_bytes": 182400
        }
      }
    ],

    "intro": [
      {
        "assignment_id":   "asa_002...",
        "assignment_type": "block_ref",
        "display_order":   1,
        "text_override":   null,
        "assignment_data": {},
        "block": {
          "id":   "b_Ee3fFg4hHi",
          "type": "heading",
          "slot": "intro",
          "order": 2,
          "data": { "level": 2, "text": "How to Choose the Right CRM in 2026", "anchor": "how-to-choose" }
        },
        "asset": null
      },
      {
        "assignment_id":   "asa_003...",
        "assignment_type": "block_ref",
        "display_order":   2,
        "text_override":   null,
        "assignment_data": {},
        "block": {
          "id":   "b_Jj5kKl6mMn",
          "type": "paragraph",
          "slot": "intro",
          "order": 3,
          "data": { "html": "<p>Choosing the right CRM can feel overwhelming with dozens of options on the market...</p>" }
        },
        "asset": null
      }
    ],

    "body": [
      {
        "assignment_id":   "asa_004...",
        "assignment_type": "block_ref",
        "display_order":   1,
        "text_override":   null,
        "assignment_data": {},
        "block": {
          "id":   "b_Tt9uUv0vWw",
          "type": "callout",
          "slot": "body",
          "order": 5,
          "data": { "variant": "key_fact", "heading": "Key Stat", "html": "<p>73% of enterprise teams now use real-time dashboards.</p>" }
        },
        "asset": null
      }
    ],

    "conclusion": [
      {
        "assignment_id":   "asa_005...",
        "assignment_type": "block_ref",
        "display_order":   1,
        "text_override":   null,
        "assignment_data": {},
        "block": {
          "id":   "b_Kk7lLm8mNn",
          "type": "paragraph",
          "slot": "conclusion",
          "order": 9,
          "data": { "html": "<p>The right CRM is the one your team will actually use...</p>" }
        },
        "asset": null
      }
    ]

  },

  "assembled_at":   "2026-03-10T14:00:00Z",
  "schema_version": 1
}
```

---

## 10. Next Implementation Step

The contract is defined. The next step is to write the assembler.

**Write `buildRenderPayload(versionId: string): RenderPayload`** as a
TypeScript function in the backend service or admin panel BFF. It should:

1. Fetch the four queries listed in Section 1.
2. Validate `is_preview_ready` from `article_preview_readiness_v`. If false,
   return the not-ready payload (Section 6) without resolving slots.
3. Index `body_structured.blocks` by `id` into a Map for O(1) block lookup
   during slot assembly.
4. For each `article_slot_assignments` row, resolve:
   - `block_ref` → look up block from the Map by `block_id`
   - `asset_ref` or image block with `asset_id` set → join the pre-fetched
     `assets` rows, compute `public_url` via Supabase Storage helper
   - `text_override` → pass through directly
5. Group resolved assignments by `layout_slot_id` → `slot_key` into the
   `slots` object.
6. Include all layout slots in `slots`, even those with empty arrays, so the
   renderer never encounters undefined slot keys.
7. Return the complete typed payload.

**Do not** implement the renderer, website template, or publishing adapter in
the same step. The assembler is the only deliverable.
