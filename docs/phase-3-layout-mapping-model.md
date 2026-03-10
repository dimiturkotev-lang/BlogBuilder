# Phase 3 — Article-to-Layout Mapping and Slot Assignment Model

## Context

The block schema for `body_structured` is defined. The 10 predefined layouts
and their slot models are defined. This document specifies how an article draft
selects a layout, how its blocks are assigned into that layout's slots, and how
that assignment is versioned, validated, and prepared for future preview and
publishing.

---

## 1. Design Decision: Hybrid Approach

Three possible approaches were evaluated:

| Approach | Description | Verdict |
|----------|-------------|---------|
| **A — New mapping tables** | Separate `article_slot_assignments` table with one row per block-slot pair | Too heavy for MVP. Every block edit requires two writes; risks drift between `body_structured` and the mapping table. More surface area with no benefit at this scale. |
| **B — Pure JSONB** | All slot assignment data lives inside `body_structured.blocks[].slot` only | Already implemented. The slot field is embedded in every block. No relational anchor and no FK to validate layout selection. Insufficient on its own. |
| **C — Hybrid (recommended)** | Layout selection is a real FK column on `article_drafts`. Slot assignments stay embedded in `body_structured` blocks via `blocks[].slot`. Validation runs at status transitions via app logic reading `layout_slots`. | Simple, correct, no duplication. Single source of truth for content. Real FK for layout. |

**Recommendation: Hybrid (Option C).**

This is the right MVP choice because:
- `body_structured.blocks[].slot` already carries every slot assignment; there
  is nothing to add to reach a working model.
- Adding `article_drafts.layout_id` as a real FK gives the system a queryable,
  validated layout anchor without a new join table.
- `article_versions` snapshots `body_structured` in full at each version — slot
  assignments are captured automatically, at zero additional cost.
- Required-slot validation is one SQL query against `layout_slots` rows plus
  a JSONB scan of `body_structured` — implementable in the app layer or as a
  Postgres function.

---

## 2. Where Layout Selection Lives

### On `article_drafts`

Add a new column:

```
layout_id  uuid  NULLABLE  REFERENCES layouts(id) ON DELETE SET NULL
```

- `NULL` = no layout selected yet. Valid through `raw` and `editing` status.
- Must be non-null before a draft can advance to `layout_approved`.
- The app layer enforces this; a CHECK constraint is not practical here because
  the rule depends on `draft_status`.
- `ON DELETE SET NULL`: if a layout is ever removed from the system (unlikely
  for `is_system = true` layouts), the drafts lose their layout reference rather
  than being cascade-deleted.

`body_structured.layout_hint` (the loose string already present) is kept in
sync with `layout_id` by the app layer on every layout selection action. It is
not the source of truth — `layout_id` is. `layout_hint` exists for
self-contained readability of the JSONB envelope and for snapshots.

### On `article_versions`

Add a matching snapshot column:

```
layout_id         uuid  NULLABLE  REFERENCES layouts(id) ON DELETE SET NULL
layout_key_snap   text  NULLABLE
```

- `layout_id` is copied from `article_drafts.layout_id` at snapshot time.
- `layout_key_snap` stores `layouts.layout_key` as a text copy at snapshot
  time. This makes a version fully self-describing: even if the `layouts` row
  is altered or the layout is deprecated, the snapshot retains the key that was
  active when the version was created.
- `body_structured` (already present on `article_versions`) contains the full
  block array with all `slot` assignments embedded. The slot assignments are
  therefore **automatically versioned** at no extra cost.

---

## 3. Where Slot Assignments Live

Slot assignments are **embedded in blocks**, not in a separate table.

Each block in `body_structured.blocks[]` carries a `slot` field:

```json
{ "id": "b_kR3mXp9qLz", "type": "paragraph", "slot": "intro", "order": 2, "data": { ... } }
```

This is the slot assignment. It is a loose string matching
`layout_slots.slot_key` for the selected layout. The app validates that every
`slot` value in the block array matches a known `slot_key` for the selected
layout at the `layout_approved` transition.

### Why not a separate slot assignments table?

A separate `article_slot_assignments` table would store `(draft_id, slot_key,
block_id)` triples. This creates a three-way sync problem:

1. Editing a block in `body_structured` must update the block's content.
2. Reassigning a block to a different slot must update both the block's `slot`
   field and the assignment table row.
3. Deleting a block must cascade to the assignment row.

All three operations must stay consistent, or the system silently produces
rendering failures. For MVP with one admin panel, the embedded approach
eliminates this class of bug entirely.

The tradeoff is that slot-level SQL queries (e.g. "show me all drafts with an
unfilled required slot") require JSONB operators. This is accepted for MVP and
addressed with a GIN index (see Section 7).

---

## 4. Asset Assignment in Media Slots

Media slots (`slot_type = 'media'` or `'mixed'`) are filled by `image` blocks.
An `image` block references an asset via `data.asset_id`.

```json
{
  "id": "b_Jx2wCg6mFp",
  "type": "image",
  "slot": "hero_image",
  "order": 1,
  "data": {
    "asset_id": "a1b2c3d4-e5f6-7890-abcd-ef1234567890",
    "alt_text": "...",
    "caption": null,
    "image_plan": "...",
    "width_hint": "full",
    "link_url": null
  }
}
```

### Rules

| State | `asset_id` | Behaviour |
|-------|-----------|-----------|
| Draft created by GPT | `null` | `image_plan` contains art direction. Block is valid. |
| Asset sourced, assigned | UUID | App layer validates `assets.id` exists and `asset_status = 'active'`. |
| Required slot, no asset | `null` | Admin panel warns. Blocks advance to `layout_approved` only if non-required, or if asset is supplied for required slots. |
| Publishing | UUID | Publish adapter resolves `asset_id` to a public URL from `assets.storage_bucket` + `assets.storage_path`. Never store resolved URLs in `body_structured`. |

### Asset assignment does not need a separate join table for MVP

`image.data.asset_id` is the assignment. There is no `article_asset_assignments`
table. This is intentional. The publish adapter reads `body_structured` blocks
at publish time and resolves asset references inline. The future asset workflow
will update `asset_id` values in `body_structured` blocks directly through the
admin panel.

If multi-site asset variant mapping is needed later (e.g. site A gets a webp,
site B gets a jpeg), that is handled in `assets.metadata` at the assets level,
not in `body_structured`.

---

## 5. Slot Assignment Type Classification

Each block assignment falls into one of three types. These are not stored
as an explicit enum — they are derived from the block's `type` field:

| Assignment Type | Block `type` values | Description |
|----------------|-------------------|-------------|
| **Content block** | `heading`, `paragraph`, `list`, `quote`, `callout` | Text-based block assigned to a `content` or `mixed` slot. |
| **Media block** | `image` | Asset-referencing block assigned to a `media` or `mixed` slot. `data.asset_id` is the asset reference. |
| **Manual override** | — | Not supported for MVP. If an editor needs to override a block's content for a specific site, they create a new draft version for that site's `content_request_target`. |

Manual text override per site is explicitly deferred. The clean approach at
MVP scale is one `body_structured` per article draft, applied consistently to
all `content_request_targets` for that draft. Site-specific divergence is
handled via separate drafts or at the renderer level via site adapter config.

---

## 6. Versioning Behaviour When Layout Mapping Changes

### Existing behaviour (unchanged)

`article_versions` stores an immutable copy of `body_structured` at every
snapshot. Slot assignments embedded in blocks are therefore already versioned.

### New behaviour with `layout_id`

When `layout_id` is added to both tables, the version snapshot must copy:

```
article_versions.layout_id       ← current article_drafts.layout_id
article_versions.layout_key_snap ← layouts.layout_key at snapshot time
article_versions.body_structured ← full body_structured with slot assignments
```

This means every `article_versions` row is fully self-describing: no join to
`layouts` is required to know which layout governed a specific version.

### Layout change workflow

If an editor changes the layout selection on a draft (e.g. from
`standard_article` to `how_to_guide`):

1. App layer updates `article_drafts.layout_id` to the new layout.
2. App layer updates `body_structured.layout_hint` to the new `layout_key`.
3. The admin panel presents the new slot structure and highlights blocks whose
   `slot` values no longer match any slot in the new layout (slot orphans).
4. Editor reassigns orphaned blocks to valid slots in the new layout.
5. New slot validation is run before advancing to `layout_approved`.
6. A new `article_versions` snapshot is taken, capturing the layout change.

A layout change does not invalidate or delete any blocks. Block content is
preserved. Only `blocks[].slot` values need to be updated for orphaned blocks.

**A draft must never advance to `layout_approved` with orphaned block slot
values** (i.e. `slot` values that do not match any `layout_slots.slot_key` for
the selected layout). This is enforced at the status transition, not on save.

---

## 7. Required Slot Validation

Validation is enforced at two points:

### Point A — `in_review` → `layout_approved` transition

The app layer runs the following checks before allowing the transition:

1. `article_drafts.layout_id` is not null.
2. For every `layout_slots` row where `layout_id` matches and `is_required = true`:
   - Count blocks in `body_structured.blocks` where `slot = slot_key`.
   - Count must be ≥ `slot_config.min_blocks` (default 1 if not set).
3. For every required media slot (slot_type = `media` and `is_required = true`):
   - All `image` blocks in that slot must have `data.asset_id` non-null.
4. No block in `body_structured.blocks` has a `slot` value that does not match
   any `slot_key` in the selected layout's `layout_slots` (no orphans).

If any check fails, the transition is rejected with an error payload that names
the failing slots. The draft remains in `in_review`.

### Point B — Admin panel, pre-submission warnings

The admin panel runs a soft version of the same checks during editing and
shows per-slot warnings:

- Yellow: Required slot has fewer blocks than `min_blocks`.
- Orange: Required media slot has an `image` block with `asset_id = null`.
- Red: Block has a `slot` value that does not match any slot in the selected
  layout (orphan).

These are warnings only during editing — the editor can save at any time.

### Postgres helper function (recommended, not mandatory for MVP day 1)

A Postgres function `validate_draft_slot_completeness(draft_id uuid)` can
serve both the app layer and any future admin RPC calls. It returns a JSON
array of validation failures. Example signature:

```sql
CREATE OR REPLACE FUNCTION validate_draft_slot_completeness(p_draft_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
AS $$
-- Implementation reads article_drafts + layout_slots for the selected layout
-- and scans body_structured.blocks for slot coverage.
-- Returns: [] on success, or array of { slot_key, issue } objects on failure.
$$;
```

Writing this function is part of the follow-up schema step (see Section 9).

---

## 8. Full Data Flow Summary

```
Editor selects layout
  → article_drafts.layout_id = <layout FK>
  → body_structured.layout_hint = layout_key (kept in sync by app)

Editor assigns blocks to slots
  → body_structured.blocks[].slot = slot_key (one per block)
  → No other table updated

Editor assigns assets to image blocks
  → body_structured.blocks[n].data.asset_id = <assets.id>
  → No other table updated

Transition to layout_approved
  → App runs validate_draft_slot_completeness()
  → Rejection returns list of failing slots
  → Success advances draft_status

Snapshot taken (any status transition)
  → article_versions row inserted with:
       layout_id        = article_drafts.layout_id
       layout_key_snap  = layouts.layout_key at that moment
       body_structured  = full copy (slots + asset_ids embedded)

Publish job created
  → publish_jobs references article_version_id
  → Publish adapter reads article_versions.body_structured
  → Resolves asset_id → public URL for each image block
  → Emits publish_jobs.payload_snapshot with resolved URLs
```

---

## 9. Minimal Schema Changes Needed Next

These are the exact changes required to implement the mapping model. Do not
implement anything beyond this list. Write the migration after this spec is
accepted.

| # | Change | Table | Details |
|---|--------|-------|---------|
| 1 | Add `layout_id` column | `article_drafts` | `uuid NULLABLE REFERENCES layouts(id) ON DELETE SET NULL`. Default `NULL`. |
| 2 | Add `layout_id` column | `article_versions` | `uuid NULLABLE REFERENCES layouts(id) ON DELETE SET NULL`. Populated at snapshot time. |
| 3 | Add `layout_key_snap` column | `article_versions` | `text NULLABLE`. Copy of `layouts.layout_key` at snapshot time. Makes versions self-describing. |
| 4 | Add GIN index | `article_drafts` | `CREATE INDEX ON article_drafts USING gin(body_structured)`. Enables efficient slot-level JSONB queries such as finding all drafts with unassigned image slots. |
| 5 | Write `validate_draft_slot_completeness` | (function) | Postgres function that reads `layout_slots` for the selected layout and validates block slot coverage. Returns JSONB failure list. Called by app layer at `layout_approved` transition. |
| 6 | Seed the 10 layouts | `layouts`, `layout_slots` | Insert the 10 layout rows and all slot rows per the layout definitions spec. This is a data migration, not a schema migration, but it must land before validation can run. Tier 1 layouts set to `active`; Tiers 2–3 set to `inactive` until staged rollout. |

---

## 10. What This Model Does Not Do (Intentionally)

These are out of scope for this mapping model and must not be added under the
guise of "completing" this design:

| Out of scope | Reason |
|-------------|--------|
| Per-site slot assignment divergence | One `body_structured` per draft serves all sites at MVP. Divergence handled by separate drafts or site adapter config at publish time. |
| Preview rendering | Preview reads the same `body_structured` + `layout_id` data. The renderer is a separate concern. |
| Slot ordering overrides per-layout | `order` on blocks handles sequence within a slot. No additional ordering table is needed. |
| Block duplication across slots | A block belongs to exactly one slot. If content must appear in two slots, the editor creates two blocks. |
| `article_slot_assignments` table | Explicitly rejected. Slot assignments live in `body_structured` blocks. No join table. |

---

## 11. Annotated Example: Full Mapped Draft State

### `article_drafts` row (relevant fields after layout selection)

```json
{
  "id": "d_...",
  "draft_status": "in_review",
  "layout_id": "<uuid of standard_article layout>",
  "body_structured": {
    "schema_version": 1,
    "layout_hint": "standard_article",
    "blocks": [
      {
        "id": "b_Aa1bBc2dDe",
        "type": "image",
        "slot": "hero_image",
        "order": 1,
        "data": {
          "asset_id": "fa3b...",
          "alt_text": "Office professional reviewing analytics",
          "caption": null,
          "image_plan": "Warm office tone, laptop screen visible",
          "width_hint": "full",
          "link_url": null
        }
      },
      {
        "id": "b_Ee3fFg4hHi",
        "type": "heading",
        "slot": "intro",
        "order": 2,
        "data": { "level": 2, "text": "How Modern Analytics Works", "anchor": "how-modern-analytics-works" }
      },
      {
        "id": "b_Jj5kKl6mMn",
        "type": "paragraph",
        "slot": "intro",
        "order": 3,
        "data": { "html": "<p>Analytics tools have changed dramatically since 2020...</p>" }
      },
      {
        "id": "b_Oo7pPq8rRs",
        "type": "paragraph",
        "slot": "body",
        "order": 4,
        "data": { "html": "<p>The shift to real-time data pipelines has...</p>" }
      },
      {
        "id": "b_Tt9uUv0vWw",
        "type": "callout",
        "slot": "body",
        "order": 5,
        "data": { "variant": "key_fact", "heading": "Key Stat", "html": "<p>73% of enterprise teams now use real-time dashboards.</p>" }
      },
      {
        "id": "b_Xx1yYz2zAb",
        "type": "paragraph",
        "slot": "conclusion",
        "order": 6,
        "data": { "html": "<p>The next five years will see further consolidation...</p>" }
      }
    ]
  }
}
```

### Validation result for `standard_article`

| Slot | Required | Blocks present | Asset assigned | Status |
|------|----------|---------------|---------------|--------|
| `hero_image` | No | 1 (`image`) | ✓ `asset_id` set | ✅ |
| `intro` | Yes | 2 (`heading` + `paragraph`) | n/a | ✅ |
| `body` | Yes | 2 (`paragraph` + `callout`) | n/a | ✅ |
| `conclusion` | Yes | 1 (`paragraph`) | n/a | ✅ |

**`validate_draft_slot_completeness()` result:** `[]` — no failures. Draft
may advance to `layout_approved`.
