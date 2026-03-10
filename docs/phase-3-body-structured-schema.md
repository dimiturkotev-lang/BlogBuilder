# Phase 3 — Canonical `body_structured` Block Schema

## Context

`body_structured` is a `jsonb` column that exists on both `article_drafts` and
`article_versions`. It is the authoritative, editable representation of an
article's body content. `article_versions.body_structured` is a full immutable
copy taken at snapshot time — it is self-contained and requires no further
resolution.

This document defines the canonical schema for that field for the MVP.

---

## 1. Recommended JSON Envelope

```json
{
  "schema_version": 1,
  "layout_hint": "standard_article",
  "blocks": []
}
```

| Field            | Type    | Required | Notes |
|------------------|---------|----------|-------|
| `schema_version` | integer | Yes      | Always `1` for now. Increment when the block type contract changes materially. Used by the renderer and admin panel to detect stale snapshots. |
| `layout_hint`    | string  | No       | Loose string matching a `layouts.layout_key` value. Null until a layout is selected. The binding is intentionally soft at this stage — a hard FK column (`article_drafts.layout_id`) is listed as a follow-up item in Section 7. |
| `blocks`         | array   | Yes      | Ordered list of block objects. Empty array is valid for new drafts. |

---

## 2. Per-Block Structure

Every block uses the same envelope regardless of type:

```json
{
  "id":    "b_kR3mXp9qLz",
  "type":  "paragraph",
  "slot":  "body",
  "order": 3,
  "data":  { ... }
}
```

| Field   | Type    | Required | Notes |
|---------|---------|----------|-------|
| `id`    | string  | Yes      | Stable, opaque block identifier. See Section 5 for the ID strategy. |
| `type`  | string  | Yes      | One of the canonical MVP block types listed in Section 3. |
| `slot`  | string  | No       | Loose string matching a `layout_slots.slot_key` value. Null until a layout is selected. Must match a slot in the selected layout before a draft can advance to `layout_approved`. |
| `order` | integer | Yes      | 1-based sequential integer. Controls render order. Must be unique within a document. Gaps are allowed; gaps arise naturally from editor inserts and deletes. |
| `data`  | object  | Yes      | Block-type-specific payload. Defined per type in Section 3. |

### Invariants

- `id` is assigned on creation and never changed, even if `order` changes.
- `slot` may be `null` or absent while a draft is in `raw` or `editing` status.
  The admin panel must enforce slot assignment before `layout_approved`.
- `order` values across all blocks in a document must be unique. The app layer
  re-sequences them (1, 2, 3 …) on every save to prevent drift.

---

## 3. Canonical MVP Block Types

### 3.1 `heading`

**Purpose:** Section or sub-section title. Maps to HTML `<h1>`–`<h6>`.

```json
{
  "id": "b_kR3mXp9qLz",
  "type": "heading",
  "slot": "intro",
  "order": 1,
  "data": {
    "level": 2,
    "text": "How to Choose the Right CRM",
    "anchor": "how-to-choose-the-right-crm"
  }
}
```

| Field    | Required | Validation |
|----------|----------|------------|
| `level`  | Yes      | Integer 1–6. Most articles use 2–4. Level 1 is reserved for a single page title; avoid multiple `h1` blocks. |
| `text`   | Yes      | Non-empty plain text string. No HTML permitted inside `text`. |
| `anchor` | No       | URL-safe slug. Auto-generated from `text` by the admin panel if absent. Enables in-page link targets. |

---

### 3.2 `paragraph`

**Purpose:** Body prose. The primary content block. Supports basic inline
formatting.

```json
{
  "id": "b_Lq7nWs2tYm",
  "type": "paragraph",
  "slot": "body",
  "order": 2,
  "data": {
    "html": "<p>This is paragraph text with <strong>bold</strong> and <a href=\"https://example.com\">a link</a>.</p>"
  }
}
```

| Field  | Required | Validation |
|--------|----------|------------|
| `html` | Yes      | A single `<p>` element. Permitted inline tags for MVP: `<strong>`, `<em>`, `<a href>`, `<code>`, `<br>`. No block-level tags inside `html`. |

**Validation notes:**
- Sanitize on write. Strip any tag not in the permitted set.
- `<a>` tags must have an `href`. Do not allow `onclick` or other event
  attributes.
- Maximum recommended length: 2 000 characters per block. Split into multiple
  `paragraph` blocks for longer prose. This keeps diffs readable and admin
  editing manageable.

---

### 3.3 `list`

**Purpose:** Bulleted or numbered enumeration of items.

```json
{
  "id": "b_Pm4vAe8cGn",
  "type": "list",
  "slot": "body",
  "order": 3,
  "data": {
    "style": "unordered",
    "items": [
      { "id": "li_1", "html": "First item with <strong>emphasis</strong>" },
      { "id": "li_2", "html": "Second item" },
      { "id": "li_3", "html": "Third item" }
    ]
  }
}
```

| Field   | Required | Validation |
|---------|----------|------------|
| `style` | Yes      | `"ordered"` or `"unordered"`. |
| `items` | Yes      | Array, minimum 1 item. Each item has `id` (stable within the block) and `html` (inline tags only; same permitted set as `paragraph`). |

**Validation notes:**
- `items[].id` uses the same prefix convention as block IDs (`li_` + 8-char
  random). Stable IDs enable fine-grained version diffs on list changes.
- Nested lists are not supported in the MVP. Implement as separate blocks if
  structure requires it.

---

### 3.4 `quote`

**Purpose:** Pull quote, expert citation, or highlighted excerpt.

```json
{
  "id": "b_Rc9dBf5kHo",
  "type": "quote",
  "slot": "body",
  "order": 5,
  "data": {
    "text": "The best time to plant a tree was twenty years ago.",
    "attribution": "Chinese Proverb",
    "source_url": null
  }
}
```

| Field         | Required | Validation |
|---------------|----------|------------|
| `text`        | Yes      | Plain text. No HTML. Max 500 characters recommended. |
| `attribution` | No       | Author, publication, or source label. Plain text. |
| `source_url`  | No       | Full URL string or null. Rendered as a citation link when present. |

---

### 3.5 `image`

**Purpose:** Image or media placeholder. Supports both pre-assigned assets and
unassigned planning notes. Asset assignment is deferred intentionally — see
Section 4.

```json
{
  "id": "b_Jx2wCg6mFp",
  "type": "image",
  "slot": "featured_image",
  "order": 0,
  "data": {
    "asset_id": null,
    "alt_text": "A professional reviewing a CRM dashboard on a laptop",
    "caption": null,
    "image_plan": "Warm office setting, person at desk, focus on screen showing data",
    "width_hint": "full",
    "link_url": null
  }
}
```

| Field        | Required | Validation |
|--------------|----------|------------|
| `asset_id`   | No       | UUID string or null. When set, must match an `assets.id` value with `asset_status = 'active'`. The app validates this at assembly time, not on write. |
| `alt_text`   | No       | Plain text description for accessibility and SEO. Strongly recommended. Copied from `assets.alt_text` as a fallback when asset is assigned. |
| `caption`    | No       | Plain text displayed below the image. |
| `image_plan` | No       | Human-readable art direction note for the image sourcer or GPT image planner. Only used when `asset_id` is null. |
| `width_hint` | No       | Layout rendering guidance: `"full"`, `"half"`, `"third"`, `"inset"`. Slot config in `layout_slots.slot_config` takes precedence. |
| `link_url`   | No       | Full URL or null. Wraps the image in an anchor when present. |

**Validation notes:**
- `asset_id` being null is valid through `raw`, `editing`, and
  `proofread_queued` statuses. The admin panel should surface a warning at
  `in_review` and block advancement to `layout_approved` if required image
  slots are unfilled.
- Do not store resolved public URLs in `body_structured`. Always resolve from
  `assets.storage_bucket` + `assets.storage_path` at render time to keep CDN
  URLs manageable.

---

### 3.6 `callout`

**Purpose:** Highlighted aside — tips, warnings, key facts, or summary points.
Visually distinct from body prose in layout rendering.

```json
{
  "id": "b_Yk8sFh3rNq",
  "type": "callout",
  "slot": "body",
  "order": 7,
  "data": {
    "variant": "tip",
    "heading": "Pro Tip",
    "html": "<p>Always test your CRM integration in a sandbox environment before going live.</p>"
  }
}
```

| Field     | Required | Validation |
|-----------|----------|------------|
| `variant` | Yes      | One of: `"tip"`, `"warning"`, `"note"`, `"key_fact"`. Controls styling. |
| `heading` | No       | Short label displayed above the callout body. Plain text. |
| `html`    | Yes      | Same inline tag rules as `paragraph`. Max 600 characters recommended. |

---

### Decision: No `section` wrapper block for MVP

A `section` (grouping) block type would add nesting complexity without a clear
editorial payoff at this stage. Grouping is handled structurally by `slot`
assignment — blocks that belong to the same layout region share the same `slot`
value. The renderer uses `order` within a slot to sequence them. If a specific
layout requires grouped sub-sections, that is solved at layout slot definition
time, not in the block schema.

Revisit if any of the 10 layouts demonstrate a concrete need for recursive
nesting that cannot be expressed through slot assignment alone.

---

## 4. Asset References Without Forced Assignment

`image` blocks carry an `asset_id` field that is intentionally nullable for the
entire lifecycle until layout assembly. The design rules are:

1. GPT-2 populates `image_plan` (art direction text). `asset_id` is `null`.
2. Editors or a future asset automation step assigns an `asset_id` by updating
   the block's `data.asset_id` in place.
3. At publish time, the publish payload builder resolves `asset_id` →
   `assets.storage_bucket` + `assets.storage_path` and emits resolved URLs in
   `publish_jobs.payload_snapshot`. The raw `asset_id` UUID is what is stored
   in `body_structured`.
4. `assets.metadata` may store additional CDN variants (`.webp`, responsive
   sizes). The rendering layer reads those at publish time, not at draft edit
   time.
5. The top-level `article_drafts.featured_image_plan` column handles hero image
   art direction separately from `body_structured` image blocks. A hero `image`
   block with `slot = "featured_image"` is the structured counterpart; the two
   must remain consistent. When an asset is assigned, update both.

---

## 5. Stable Block IDs and Ordering

### ID Format

Use a short prefixed random string: `b_` + 10 cryptographically random
alphanumeric characters (case-sensitive, 60-bit entropy).

```
b_kR3mXp9qLz
b_Lq7nWs2tYm
```

Generation: `"b_" + nanoid(10)` or equivalent. Never use sequential integers
or UUIDs as block IDs — short random IDs are human-readable in diffs and
compact in database storage.

List item IDs use `li_` + 8 characters following the same convention.

### Why stable IDs matter

- Version diffs become reliable: compare `article_versions.body_structured`
  between two snapshots by matching `id` fields. Additions are new IDs,
  deletions are absent IDs, edits are changed `data` fields on the same ID.
- The admin panel can track cursor position and editor state by block ID
  without relying on array index.
- `slot` reassignment and `order` changes are non-destructive ID operations.

### Ordering

- `order` is a 1-based integer, globally sequential across the entire block
  array (not per-slot).
- The app re-sequences `order` on every save: after any insert, delete, or
  reorder operation, emit the full array with `order` values 1, 2, 3 …
  without gaps.
- Never rely on array index position. Always use `order` for render sequence
  within a slot, sorted ascending.
- Per-slot ordering for the renderer:
  `blocks.filter(b => b.slot === slotKey).sort((a, b) => a.order - b.order)`

---

## 6. What Belongs in `body_structured` vs. Article-Level Fields

This boundary is critical. Violating it creates duplication, sync bugs, and
layout coupling.

### Stays in `body_structured`

| Content | Block type |
|---------|-----------|
| Section headings | `heading` |
| Body prose paragraphs | `paragraph` |
| Bulleted or numbered lists | `list` |
| Pull quotes and citations | `quote` |
| Inline images with captions | `image` |
| Tips, warnings, highlights | `callout` |
| Layout slot assignments | `blocks[].slot` |
| Layout selection intent | `layout_hint` |

### Stays in article-level columns on `article_drafts`

| Field | Column |
|-------|--------|
| Article title | `title` |
| URL identifier | `slug` |
| Summary sentence | `excerpt` |
| SEO page title | `seo_title` |
| SEO meta description | `seo_description` |
| SEO keywords array | `seo_keywords` |
| Hero image art direction | `featured_image_plan` |
| GPT generation metadata | `metadata` |
| Draft workflow status | `draft_status` |

**Rule:** If a field is used for routing, filtering, SEO emission, or list-view
display independent of layout rendering, it belongs in an article-level column.
If it is part of the rendered article body and its position depends on layout
slot placement, it belongs in `body_structured`.

---

## 7. Minimal Schema Follow-Up Needed After This Spec

Do not implement these now. These are the next incremental steps after this
schema is adopted.

| # | Item | Reason |
|---|------|---------|
| 1 | Add `article_drafts.layout_id uuid REFERENCES layouts(id)` | Formalises the loose `layout_hint` string into a real FK. Enables join-based validation of slot completeness at status transitions. |
| 2 | Add a GIN index on `article_drafts.body_structured` | Enables efficient queries such as "all drafts containing an unassigned image block" (`body_structured @> '[{"type":"image","data":{"asset_id":null}}]'`). Deferrable until query patterns are known. |
| 3 | Add `body_structured` schema validation function | A Postgres function or app-layer validator that checks: `schema_version` is present, all blocks have `id`, `type`, `order`, and `data`; `type` is in the permitted set; `order` values are unique within the document. Run on insert/update in the app layer before write. |
| 4 | Define `layout_slots.slot_config` for the first 2–3 layouts | `slot_config` already exists on `layout_slots`. Populate it with `allowed_block_types` and `is_required` semantics once layouts are seeded in Phase 4. This enables the admin panel to validate slot completeness at `layout_approved`. |
| 5 | Decide on the per-site `body_structured` divergence policy | Currently one `body_structured` per draft serves all sites. If sites need different body content (beyond locale), a per-target `body_structured` per `content_request_target` will be required. Define this before adding a third site. |

---

## 8. Annotated Full Example

A realistic `body_structured` value for a standard article with one featured
image, an intro heading, three body paragraphs, a list, a callout, and a quote:

```json
{
  "schema_version": 1,
  "layout_hint": "standard_article",
  "blocks": [
    {
      "id": "b_Aa1bBc2dDe",
      "type": "image",
      "slot": "featured_image",
      "order": 1,
      "data": {
        "asset_id": null,
        "alt_text": "Business professional reviewing software on a laptop",
        "caption": null,
        "image_plan": "Clean desk, warm lighting, person focused on screen, modern office",
        "width_hint": "full",
        "link_url": null
      }
    },
    {
      "id": "b_Ee3fFg4hHi",
      "type": "heading",
      "slot": "intro",
      "order": 2,
      "data": {
        "level": 2,
        "text": "What to Look For in a CRM in 2026",
        "anchor": "what-to-look-for-in-a-crm-in-2026"
      }
    },
    {
      "id": "b_Jj5kKl6mMn",
      "type": "paragraph",
      "slot": "intro",
      "order": 3,
      "data": {
        "html": "<p>Choosing the right CRM can feel overwhelming with dozens of options on the market. This guide cuts through the noise and focuses on what actually matters for growing teams.</p>"
      }
    },
    {
      "id": "b_Oo7pPq8rRs",
      "type": "heading",
      "slot": "body",
      "order": 4,
      "data": {
        "level": 3,
        "text": "Core Features to Prioritise",
        "anchor": "core-features-to-prioritise"
      }
    },
    {
      "id": "b_Tt9uUv0vWw",
      "type": "paragraph",
      "slot": "body",
      "order": 5,
      "data": {
        "html": "<p>Not all CRM platforms are built the same. Before comparing pricing, evaluate whether the platform delivers on three fundamental capabilities.</p>"
      }
    },
    {
      "id": "b_Xx1yYz2zAb",
      "type": "list",
      "slot": "body",
      "order": 6,
      "data": {
        "style": "unordered",
        "items": [
          { "id": "li_a1b2c3d4", "html": "Pipeline visibility across all deal stages" },
          { "id": "li_e5f6g7h8", "html": "Native email and calendar integration" },
          { "id": "li_i9j0k1l2", "html": "Reporting that does not require a data analyst" }
        ]
      }
    },
    {
      "id": "b_Cc3dDe4eEf",
      "type": "callout",
      "slot": "body",
      "order": 7,
      "data": {
        "variant": "tip",
        "heading": "Evaluation Tip",
        "html": "<p>Request a <strong>live demo using your own data</strong> before committing to any platform. Generic demos hide integration complexity.</p>"
      }
    },
    {
      "id": "b_Gg5hHi6iJj",
      "type": "quote",
      "slot": "body",
      "order": 8,
      "data": {
        "text": "CRM adoption fails when the tool is chosen for the CFO and not for the sales rep.",
        "attribution": "Sarah Lin, VP Sales Operations",
        "source_url": null
      }
    },
    {
      "id": "b_Kk7lLm8mNn",
      "type": "paragraph",
      "slot": "conclusion",
      "order": 9,
      "data": {
        "html": "<p>The right CRM is the one your team will actually use. Start with the feature requirements that map to your current bottlenecks, not the ones on a vendor's feature comparison sheet.</p>"
      }
    }
  ]
}
```
