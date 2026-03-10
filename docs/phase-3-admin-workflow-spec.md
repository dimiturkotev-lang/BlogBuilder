# Phase 3 — Admin Workflow: Layout Selection, Slot Assignment, Preview, and Approval

## Context

This document defines the operational admin workflow for the layout/preview
stage of the Shelly content pipeline. It follows Phase 2 (editorial workflow,
drafts, versions, approval, publishing scaffolding) and the Phase 3 schema
layer (block schema, layout definitions, slot assignments, readiness views,
render payload assembler).

This spec:
- Defines all admin screens/panels needed for the layout/preview stage
- Defines user actions and their backend effects
- Defines when layout changes require a new version
- Identifies minimal backend follow-up items still needed
- Does **not** specify React components or frontend implementation
- Does **not** implement publishing automation

---

## 1. Draft Status Flow in the Layout/Preview Stage

The following statuses are relevant during this stage. They build on the
Phase 2 editorial workflow; only the new transitions are described here.

```
editing ──────────────────────────────────────────────────────────────────────┐
  │                                                                            │
  │  admin selects layout → saves to article_drafts.layout_id               │
  │  admin assigns blocks to slots → body_structured.blocks[].slot updated  │
  │  admin assigns assets to media slots → article_slot_assignments updated  │
  │                                                                            │
  ▼                                                                            │
layout_approved    ← validate_draft_slot_completeness() passes               │
  │                   readiness view: is_preview_ready = true                │
  │                                                                            │
  ▼                                                                            │
preview_approved   ← admin reviews build_render_payload output,              │
  │                   marks as preview-approved                               │
  │                                                                            │
  ▼                                                                            │
ready_to_publish   ← Phase 4 entry point; publishing automation begins       │
                     (not implemented in Phase 3)                             │
                                                                              │
Any stage can return to editing if revision is needed ─────────────────────── ┘
```

**Status values used in this stage:**
- `editing` — layout selection and slot assignment happen here
- `layout_approved` — all required slots filled; readiness check passes
- `preview_approved` — human has reviewed rendered preview and signed off
- `ready_to_publish` — Phase 4 entry point; out of scope for Phase 3

**Who advances status:**
- `layout_approved` — any user with editor role (system validates first)
- `preview_approved` — editor or admin role (full human sign-off)
- `ready_to_publish` — admin role only

---

## 2. Layout Selection: When and How

### 2a. Level of Selection

Layout selection is **draft-level**, stored on `article_drafts.layout_id`.

This is the correct level because:
- A draft's structural intent (which layout template it targets) is a property
  of the work-in-progress, not of any specific snapshot.
- When a version is snapshotted, `article_versions.layout_id` and
  `article_versions.layout_key_snap` are copied from the draft at that moment.
- Slot assignments embedded in `body_structured.blocks[].slot` are also frozen
  into the version snapshot automatically.

### 2b. When Layout Can Be Selected

| Draft Status | Can Select Layout |
|---|---|
| `raw` | Yes — layout can be chosen early to guide writing |
| `editing` | Yes — this is the primary window for layout selection |
| `layout_approved` | No — locked; changing layout requires reverting to editing first |
| `preview_approved` | No — locked |
| `ready_to_publish` | No — locked |

### 2c. When Changing Layout Requires a New Version

A layout change on a draft that **has no published version** does not require
a new version. The draft's `layout_id` is updated in place; the existing
working content is re-slotted.

A layout change **after a version has been approved** (status
`layout_approved` or higher) requires the admin to first reset the draft to
`editing`. This clears the layout-approved gate and invalidates the previous
readiness assessment. No new `article_versions` row is created automatically —
a new version is only created when the admin explicitly snapshots the revised
draft.

**Rule**: changing `layout_id` on a draft whose status is `layout_approved` or
higher is blocked at the API level. The admin must explicitly use
"Return to Editing" before changing the layout.

### 2d. Backend Effect of Layout Selection

```
PATCH article_drafts
  SET layout_id         = :layout_id,
      draft_status      = 'editing',   -- reset if already layout_approved
      updated_at        = now()

-- app layer also patches body_structured envelope:
body_structured.layout_hint = layouts.layout_key   -- kept in sync
```

No new `article_versions` row is created at layout selection time.
`layout_hint` is updated via a targeted JSONB patch on `article_drafts.body_structured`.

---

## 3. Admin Screens and Panels

---

### Panel 1 — Layout Selection Panel

**Purpose:**
Allow an editor to browse and select one of the 10 predefined layouts for the
current draft. Displays structural information (slot count, required slots,
expected block types) to help editors choose the right template before final
slot assignment.

**Primary data sources:**
- `layouts` — all rows with `is_active = true`, ordered by `name`
- `layout_slots` — slot definitions for each layout (joined for the selected layout)
- `article_drafts` — current `layout_id` to show the active selection

**Key fields shown:**

| Field | Source |
|---|---|
| Layout name | `layouts.name` |
| Layout key | `layouts.layout_key` |
| Description | `layouts.description` |
| Total slot count | COUNT(`layout_slots`) per layout |
| Required slot count | COUNT(`layout_slots WHERE is_required = true`) |
| Slot names and types | `layout_slots.slot_name`, `layout_slots.slot_type` |
| Currently selected | highlighted if `article_drafts.layout_id` matches |

**Allowed actions:**

| Action | Condition |
|---|---|
| Select layout | Draft in `raw` or `editing` status |
| Confirm selection | User clicks "Use This Layout" |
| View slot structure | Always; opens layout slot detail without selecting |
| Change layout | Allowed in `editing`/`raw`; blocked if status is `layout_approved` or higher |

**Backend effects on selection:**
1. `UPDATE article_drafts SET layout_id = :layout_id, updated_at = now()`
2. `UPDATE article_drafts SET body_structured = jsonb_set(body_structured, '{layout_hint}', :layout_key_json)` — keep envelope in sync
3. Insert log entry: `action_type = 'layout_selected'`, `payload = { layout_id, layout_key }`

**Backend effects on layout change (after previous selection):**
1. All `article_slot_assignments` rows for the latest draft version where the
   layout slot belongs to the OLD layout are deleted (or orphaned, depending on
   whether any are reusable). Safest MVP behaviour: delete all and re-assign.
2. Steps 1–3 above apply as normal.

---

### Panel 2 — Slot Assignment Editor

**Purpose:**
For the selected layout, display each slot and allow the editor to assign
content blocks from `body_structured` to those slots. The editor sees
which slots are required, which are filled, and which are empty. This is
the primary workspace for structuring the article's presentation.

**Primary data sources:**
- `layout_slots` — slot definitions for the draft's selected layout
- `article_drafts.body_structured` — the live block array (updated in real time)
- `article_slot_assignments` — normalized assignment records (populated at
  version snapshot time; may be pre-populated during editing for referential
  convenience, but `body_structured.blocks[].slot` is the live source of truth
  during the editing phase)

**Key fields shown per slot row:**

| Field | Source |
|---|---|
| Slot name | `layout_slots.slot_name` |
| Slot key | `layout_slots.slot_key` |
| Slot type | `layout_slots.slot_type` (content / media / mixed) |
| Required badge | `layout_slots.is_required` |
| Assigned blocks | Blocks from `body_structured` where `block.slot = slot_key` |
| Block type | `block.type` for each assigned block |
| Block preview | First ~100 chars of `block.data.text` or `[image]` indicator |
| Fill status | filled / partially-filled / empty |

**Allowed actions:**

| Action | Description |
|---|---|
| Assign block | Drag or select a block from the unassigned block list; sets `block.slot = slot_key` |
| Remove assignment | Clears `block.slot`; block returns to the unassigned pool |
| Reorder blocks within slot | Changes `block.order` among blocks sharing the same `slot_key` |
| View unassigned block pool | Blocks in `body_structured` where `slot` is null or empty string |

**Slot type compatibility enforced by the UI:**
- `content` slots: only `heading`, `paragraph`, `list`, `quote`, `callout` blocks
- `media` slots: only `image` blocks
- `mixed` slots: all block types

**Repeatable slots:**
Some slots are flagged `is_repeatable = true` in `layout_slots.slot_config`.
For these, the editor may assign multiple blocks. The slot panel shows an
ordered list of assigned blocks with drag-to-reorder. For non-repeatable slots,
only one block may be assigned; attempting to assign a second replaces the first
with a confirmation prompt.

**Required vs optional surfacing:**
- Required slots display a persistent red/amber badge until filled.
- The panel header shows: "X of Y required slots filled."
- The "Mark Layout Ready" button (advances to `layout_approved`) is disabled
  unless all required slots are filled.

**When assignments are saved:**
On each block assignment or removal, the app immediately:
1. PATCHes `article_drafts.body_structured` with the updated block array (setting
   or clearing `block.slot` in place via `jsonb_set`).
2. Updates `article_drafts.updated_at`.

No separate `article_slot_assignments` rows are written at this point.
`article_slot_assignments` is populated at version snapshot time only (see
Section 5 — Versioning Checkpoint).

---

### Panel 3 — Asset / Media Assignment Panel

**Purpose:**
Allow editors to attach image assets to `media` or `mixed` slots. Specifically:
- Assign an uploaded asset to an `image` block that already lives in a slot
- Or assign a standalone `asset_ref` to a media slot that has no block yet

This panel is the bridge between the slot assignment editor and the asset
library.

**Primary data sources:**
- `assets` — filtered to `asset_type = 'image'` and `asset_status = 'approved'`
- `layout_slots` — to identify which slots are media-type
- `article_drafts.body_structured` — current block array, for image blocks
  already assigned to slots

**Key fields shown per asset in the picker:**

| Field | Source |
|---|---|
| Thumbnail | Derived from `storage_bucket` + `storage_path` (signed URL generated client-side) |
| File name | `assets.file_name` |
| Alt text | `assets.alt_text` (highlighted in red if null) |
| Caption | `assets.caption` |
| Dimensions | `assets.width_px × assets.height_px` |
| File size | `assets.file_size_bytes` |
| Status | `assets.asset_status` |

**How media slot assignment works:**

Two sub-flows exist:

**Sub-flow A — Image block already exists in slot:**
The editor previously assigned an `image` block to a media slot in Panel 2.
The block has `type = 'image'` and `data.asset_id` may be null (not yet linked)
or already set. In Panel 3, the editor clicks the slot, sees the asset picker,
selects an asset, and the app writes:

```
PATCH body_structured:
  blocks[<idx>].data.asset_id = :asset_id
  blocks[<idx>].data.alt_text = :alt_text  (pre-filled from asset; editable)
  blocks[<idx>].data.caption  = :caption   (pre-filled from asset; editable)
```

**Sub-flow B — Media slot has no block yet (direct asset_ref):**
The slot is a `media`-type slot flagged `allow_direct_asset_ref = true`
(in `layout_slots.slot_config`). The editor assigns an asset directly without
creating a block. Used for layouts like `product_spotlight` where a hero image
is structural, not a body block.

The app writes:
```
INSERT article_slot_assignments (
  article_version_id = :latest_version_id,  -- or a draft-stage staging row
  layout_slot_id     = :slot_id,
  assignment_type    = 'asset_ref',
  asset_id           = :asset_id,
  display_order      = 0
)
```

> **MVP Implementation Note:** For Sub-flow B during the editing stage (before
> version snapshot), the admin panel may store `asset_ref` assignments in a
> draft-level staging structure (e.g. a JSONB column on `article_drafts` named
> `draft_slot_overrides`) or write them speculatively into
> `article_slot_assignments` with a draft-version mapping. The spec recommends
> the `draft_slot_overrides` JSONB approach to avoid populating the versioned
> assignment table before a version exists. This decision is deferred to the
> backend follow-up list in Section 9.

**Missing alt text / caption handling:**

| Situation | Behaviour |
|---|---|
| Asset has no `alt_text` | Asset picker shows warning badge; asset is selectable but triggers a warning on save |
| Asset is assigned to a slot, `alt_text` is still null | Readiness view (`article_preview_readiness_issues_v`) surfaces `issue_type = 'missing_alt_text'` |
| Editor provides inline alt text override | Stored in `blocks[].data.alt_text` (overrides asset default at render time) or `article_slot_assignments.assignment_data.alt_text_override` for asset_ref assignments |

Alt text is therefore never blocking at the assignment UI level, but is blocking
at the readiness gate before preview approval.

---

### Panel 4 — Preview Readiness Issues Panel

**Purpose:**
Surface a clear, actionable list of all issues preventing the article from
reaching `preview_approved`. Called continuously during the editing session
(polling or on-demand refresh) and shown prominently before the "Mark Ready"
action is attempted.

**Primary data source:**
- `article_preview_readiness_v` — summary row: `is_preview_ready`, counts
- `article_preview_readiness_issues_v` — per-issue detail rows

**Key fields shown:**

| Field | Source |
|---|---|
| Overall readiness badge | `article_preview_readiness_v.is_preview_ready` |
| Readiness status label | `article_preview_readiness_v.readiness_status` |
| Missing required slot count | `article_preview_readiness_v.missing_required_slot_count` |
| Invalid assignment count | `article_preview_readiness_v.invalid_assignment_count` |
| Per-issue row: slot name | join `layout_slots` on `layout_slot_id` |
| Per-issue row: issue type | `article_preview_readiness_issues_v.issue_type` |
| Per-issue row: message | `article_preview_readiness_issues_v.issue_message` |

**Issue types and their resolution paths:**

| Issue Type | Meaning | Resolution |
|---|---|---|
| `no_layout` | No layout selected | Go to Layout Selection Panel |
| `inactive_layout` | Selected layout is inactive | Select a different layout |
| `missing_required_slot` | Required slot has no assignments | Go to Slot Assignment Editor |
| `malformed_assignment` | Assignment row present but invalid | Go to Slot/Asset panel and re-assign |
| `invalid_block_ref` | `block_id` in assignment not found in `body_structured` | Reassign the slot (block may have been deleted) |
| `unresolved_asset_ref` | `asset_id` points to a missing or inactive asset | Replace the asset in Asset panel |
| `orphan_block` | Block has a `slot` value that has no matching `layout_slots` row | Clear the block's slot or re-select layout |

**Allowed actions:**
- Refresh issues list (on-demand)
- Click per-issue row → navigate directly to the relevant panel
- Dismiss (issues remain; navigation only)

**How the admin panel checks readiness:**

On entering Panel 4, the app fires:
```sql
SELECT * FROM article_preview_readiness_v
WHERE article_version_id = :version_id;

SELECT * FROM article_preview_readiness_issues_v
WHERE article_version_id = :version_id
ORDER BY issue_type, slot_key;
```

These views are always current (no caching layer needed at MVP scale).
The readiness check is also embedded in `build_render_payload()` so that the
preview screen shows the same issues inline if the payload fetch is performed
before readiness is confirmed.

**When preview is blocked:**

If `is_preview_ready = false`, the "Open Preview" button is disabled. The panel
shows the issue list with issue counts. The admin must resolve all issues before
preview can be opened. There is no bypass.

---

### Panel 5 — Article Preview Screen

**Purpose:**
Show the assembled render payload in a human-readable preview. The admin
reviews the article's structure, slot content, block order, asset rendering,
and metadata before approving it.

This is NOT a pixel-perfect website preview — it is a structural content
preview showing that all slots are filled correctly and the content reads as
intended. Website-specific rendering (CSS, templates) is a Phase 4 concern.

**Prerequisite:**
`article_preview_readiness_v.is_preview_ready = true`

**Primary data source:**
```sql
SELECT build_render_payload(:version_id::uuid);
```

Called via Supabase RPC:
```ts
const { data: payload } = await supabase.rpc('build_render_payload', {
  p_version_id: versionId
})
```

**What is shown:**

*Header section:*
- Article title (`payload.article.title`)
- Slug (`payload.article.slug`)
- Excerpt (`payload.article.excerpt`)
- SEO title and description (`payload.article.seo_title`, `payload.article.seo_description`)
- Selected layout name and key (`payload.layout.name`, `payload.layout.layout_key`)
- Version number and status (`payload.version_number`, `payload.version_status`)
- `assembled_at` timestamp

*Slots section (rendered in `slot_order` sequence):*
For each slot in `payload.slot_definitions` (ordered by `display_order`):
- Slot label and type badge
- Required / optional badge
- Each assignment rendered by type:
  - `block_ref` / heading: heading text and level
  - `block_ref` / paragraph: text body
  - `block_ref` / list: list items
  - `block_ref` / quote: quote text and attribution
  - `block_ref` / callout: callout type and body
  - `block_ref` / image: thumbnail + alt text + caption
  - `asset_ref`: thumbnail + file name + alt text + caption
  - `text_override`: plain text value

*Readiness badge:*
Even on the preview screen, the readiness status is shown (should always be
"ready" at this point, but shown for confidence).

*Action buttons:*
- "Approve Preview" — advances to `preview_approved` (see Panel 6)
- "Return to Editing" — resets draft to `editing`, clears approvals
- "Download Payload JSON" — developer utility; exports raw `build_render_payload` output

**When preview is called but returns not-ready:**
If `build_render_payload` returns `is_preview_ready = false` (e.g. a race
condition or stale nav), the preview screen does not attempt to render slots.
Instead it shows the readiness issues panel inline and a "Fix Issues" button
that returns the user to Panel 4.

---

### Panel 6 — Final Preview Approval Checkpoint

**Purpose:**
A deliberate, human approval gate before an article is eligible for publishing.
The admin (or a designated editor with approval rights) confirms that the
preview represents the intended final state. This step is not automatic. It
requires conscious action.

**Prerequisite:**
- Draft in `layout_approved` status (readiness check has passed)
- `article_preview_readiness_v.is_preview_ready = true` (re-verified at
  approval time, not assumed from earlier session)
- User role: `editor` or `admin`

**Trigger:**
Admin clicks "Approve Preview" from the Article Preview Screen (Panel 5) or
from the article's timeline/status bar.

**Backend action sequence:**

```
1. Re-verify readiness:
   SELECT is_preview_ready FROM article_preview_readiness_v
   WHERE article_version_id = :version_id;
   → Abort if false; show issues.

2. Snapshot assignment table (if not already done for this version):
   -- Populate article_slot_assignments for this version from body_structured
   -- (see Section 5 — Versioning Checkpoint for full logic)

3. Record approval:
   INSERT INTO approvals (
     article_version_id = :version_id,
     approved_by        = :user_id,
     approval_stage     = 'preview_approved',
     approved_at        = now(),
     notes              = :optional_notes
   )

4. Advance draft status:
   UPDATE article_drafts
   SET draft_status = 'preview_approved',
       updated_at   = now()
   WHERE id = :draft_id;

5. Log the event:
   INSERT INTO logs (
     entity_type  = 'article_draft',
     entity_id    = :draft_id,
     action_type  = 'preview_approved',
     performed_by = :user_id,
     payload      = { version_id, layout_key, assembled_at }
   )
```

**What happens to layout/slot changes after this point:**
Any changes to layout, slot assignments, or body_structured require returning
the draft to `editing`, which is an explicit destructive action (requires
confirmation) that:
- Clears `draft_status` back to `editing`
- Soft-invalidates the approval record (`approvals.invalidated_at = now()`)
- Does NOT delete `article_slot_assignments` — those remain as a historical record

**Who can approve:**
- `editor` role — can approve their own draft's preview if the org policy allows
- `admin` role — can approve any draft's preview

_Note: A self-approval restriction (editors cannot approve their own work) is a
common content governance requirement but is out of scope for Phase 3 MVP. Add
as a column `allow_self_approval boolean` to `sites` or as a policy on
`approvals` in a later phase._

---

## 4. Version Snapshot at Status Transitions

### When is `article_versions` created?

A new `article_versions` row is created when a human explicitly requests it.
This is typically:
- Before advancing from `editing` → `layout_approved` (snapshot of current work)
- Before `preview_approved` if no version exists for the current draft state

The snapshot action copies:
- All `article_drafts` columns into the new `article_versions` row
- `article_drafts.layout_id` → `article_versions.layout_id`
- `layouts.layout_key` at that moment → `article_versions.layout_key_snap`
- `article_drafts.body_structured` (full frozen copy) → `article_versions.body_structured`

### Versioning Checkpoint — Populating `article_slot_assignments`

At version snapshot time (not during editing), the app walks the frozen
`body_structured.blocks` array and writes normalized `article_slot_assignments`
rows:

```
FOR each block in version.body_structured.blocks:
  IF block.slot IS NOT NULL AND block.slot != '':
    INSERT INTO article_slot_assignments (
      article_version_id = :version_id,
      layout_slot_id     = (SELECT id FROM layout_slots
                             WHERE layout_id = :layout_id
                               AND slot_key = block.slot),
      assignment_type    = 'block_ref',
      block_id           = block.id,
      display_order      = block.order
    )
    ON CONFLICT DO NOTHING;

FOR each asset_ref in draft_slot_overrides (if used):
    INSERT INTO article_slot_assignments (
      article_version_id = :version_id,
      layout_slot_id     = :slot_id,
      assignment_type    = 'asset_ref',
      asset_id           = :asset_id,
      display_order      = :display_order
    )
    ON CONFLICT DO NOTHING;
```

This walk happens exactly once per version. After it completes, the
`article_slot_assignments` rows for that version are immutable unless the draft
is returned to `editing` (which creates a new version on the next advance).

---

## 5. Activity Log Events During This Stage

All events are written to the `logs` table with `entity_type = 'article_draft'`
and the relevant `entity_id` and `performed_by` values.

| `action_type` | When triggered | `payload` fields |
|---|---|---|
| `layout_selected` | Editor selects a layout | `{ layout_id, layout_key, previous_layout_id }` |
| `layout_changed` | Editor replaces an already-selected layout | `{ old_layout_id, new_layout_id, old_layout_key, new_layout_key }` |
| `slot_assigned` | Block assigned to a slot | `{ slot_key, block_id, block_type }` |
| `slot_unassigned` | Block removed from a slot | `{ slot_key, block_id }` |
| `asset_assigned` | Asset linked to an image block or media slot | `{ slot_key, asset_id, assignment_type }` |
| `asset_replaced` | Asset replaced in a slot | `{ slot_key, old_asset_id, new_asset_id }` |
| `readiness_checked` | Admin opens Panel 4 or clicks Refresh | `{ is_preview_ready, total_issue_count, readiness_status }` |
| `version_snapshot` | New `article_versions` row created | `{ version_id, version_number, layout_id, layout_key_snap }` |
| `layout_approved` | Draft advanced to `layout_approved` | `{ version_id, layout_key, slot_count }` |
| `preview_opened` | Admin opens Preview screen | `{ version_id, assembled_at }` |
| `preview_approved` | Admin approves preview | `{ version_id, approved_by, approval_id }` |
| `returned_to_editing` | Draft reset from any approval state | `{ previous_status, reason }` |

---

## 6. Layout Change Decision Matrix

| Current Status | Layout Not Yet Selected | Change to Different Layout |
|---|---|---|
| `raw` | ✅ Select freely | ✅ Select freely |
| `editing` | ✅ Select freely | ✅ Change freely; all slot assignments reset |
| `layout_approved` | N/A | ❌ Blocked; must return draft to `editing` first |
| `preview_approved` | N/A | ❌ Blocked; must return draft to `editing` first |
| `ready_to_publish` | N/A | ❌ Hard blocked; return to `editing` clears publish queue |

**When a layout change clears slot assignments:**
Changing from Layout A to Layout B on a draft in `editing` status:
1. All blocks' `slot` values in `body_structured` are cleared (set to `null`)
2. Any `draft_slot_overrides` JSONB on `article_drafts` is cleared
3. No `article_slot_assignments` rows need to be deleted during editing (they are
   only written at snapshot time)
4. Editor must re-assign all slots in the new layout

This is an intentional destructive action. The admin panel must display a
confirmation dialog: "Changing the layout will clear all current slot
assignments. Are you sure?"

---

## 7. Multi-Website Support Considerations

The Shelly system supports publishing to multiple websites from a single admin.
The layout/preview workflow is website-agnostic: the render payload produced by
`build_render_payload()` is identical regardless of the target website. The
website adapter (Phase 4) is responsible for mapping the payload to its specific
template. The following applies during the layout/preview stage:

- `content_request_targets` (linking `content_requests` to `sites`) is already
  established in the schema.
- The admin panel should surface the target site(s) on the article preview screen
  so editors are aware which website(s) the article is destined for.
- Layout selection should not be constrained by target site in Phase 3 MVP.
  In a future phase, `layouts` can carry a `supported_sites` jsonb array to
  restrict which layouts are available for which sites.
- The `build_render_payload()` function output does not include site-specific
  metadata. The publishing adapter will enrich it with site config at publish time.

Fields to surface in the preview screen header (from existing schema):
```sql
SELECT s.name AS site_name, s.domain, cr.target_url
FROM content_request_targets crt
JOIN sites s ON s.id = crt.site_id
JOIN content_requests cr ON cr.id = crt.content_request_id
JOIN article_briefs ab ON ab.content_request_id = cr.id
WHERE ab.article_draft_id = :draft_id;
```

---

## 8. Error States and Edge Cases

| Scenario | Handling |
|---|---|
| Layout deleted after selection | `article_drafts.layout_id` becomes NULL (ON DELETE SET NULL). Readiness view returns `no_layout` issue. Admin must re-select. |
| Layout deactivated (`is_active = false`) | Readiness view returns `inactive_layout` issue. Admin must select a different layout. Existing `layout_id` FK remains — layout is not deleted. |
| Block deleted after slot assignment | `block.slot` assignment disappears with the block. Readiness view detects `invalid_block_ref` if a corresponding `article_slot_assignments` row exists for a snapshot version. For the live draft (pre-snapshot), the slot simply appears empty. |
| Asset deleted after assignment | `assets` row deleted or soft-deleted → `asset_id` reference remains. Readiness view surfaces `unresolved_asset_ref`. Admin must replace the asset. |
| Preview approval by unauthorized user | Backend enforces role check before `approvals` INSERT. Return 403. Admin panel hides the "Approve Preview" button for unauthorized roles. |
| Race condition: two editors approve simultaneously | `approvals` rows allow multiple rows per version/stage. The system records both. Only the draft status update is a single-row mutation; whichever write wins is the final state. Non-winning approval row is retained as audit trail. |
| Version snapshot attempted with missing required slots | `validate_draft_slot_completeness()` must pass before snapshot. Backend blocks the snapshot if completeness check fails. Returns the issue array to the admin panel. |

---

## 9. Minimal Backend Follow-Up Items

These items were identified during spec writing as necessary for clean admin
panel implementation. **No migrations should be written yet** — they are
captured here for Phase 4 planning.

| # | Item | Priority | Notes |
|---|---|---|---|
| 1 | **Layout seed migration** | P0 | INSERT 10 rows into `layouts` and all slot rows into `layout_slots` with `slot_config`. This must exist before any admin panel layout selection works. Readiness views return `no_layout` for all drafts until this is done. |
| 2 | **`draft_slot_overrides` JSONB column on `article_drafts`** | P1 | Staging area for `asset_ref` and `text_override` slot assignments during the editing phase (before a version exists). Avoids polluting `article_slot_assignments` with pre-snapshot data. Alternatively: create a "draft version" concept (version_number = 0, status = `draft_working`) to allow early assignment writes into the version table. Decision needed before Panel 3 Sub-flow B can be built. |
| 3 | **`validate_draft_slot_completeness()` called as pre-snapshot gate** | P1 | Wire this function into the "Create Version Snapshot" API endpoint. Block the snapshot if the function returns issues. Return the issues array in the API response so the admin panel can render them. |
| 4 | **`approvals` stage column** | P1 | The `approvals` table needs a `approval_stage text` column (`layout_approved`, `preview_approved`, `publish_approved`) to distinguish approval types. Verify this column exists; add it if not. |
| 5 | **`returned_to_editing` status reset function** | P2 | A PL/pgSQL function or RPC that atomically: (a) updates `draft_status` to `editing`, (b) soft-invalidates current approvals, (c) logs the action. Prevents partial resets from concurrent API calls. |
| 6 | **`build_render_payload` callable without published version** | P2 | Currently the function requires `article_version_id`. The admin panel typically calls it with the latest version for a draft. Add a companion `build_render_payload_for_draft(p_draft_id uuid)` wrapper that auto-resolves the latest version and calls through, or expose a draft-version lookup helper. |
| 7 | **Slot `min_blocks` / `max_blocks` enforcement** | P2 | `layout_slots.slot_config` carries `min_blocks` and `max_blocks` numbers. The readiness view checks `min_blocks`; the UI should also enforce `max_blocks` client-side to prevent over-assignment. Confirm the readiness view covers the `max_blocks` path; add if missing. |
| 8 | **Site target surfacing query** | P3 | The multi-site query in Section 7 needs to be confirmed against the actual schema linkage: `article_drafts → article_briefs → content_requests → content_request_targets → sites`. Verify the FK chain is intact; create a view `article_site_targets_v` if the join is used in more than one place. |

---

## 10. Phase 4 Starting Point

Phase 4 begins with:

1. **Layout seed migration** — the P0 item above. Without real layout data, no
   part of the Phase 3 workflow is testable end-to-end.

2. **Admin panel BFF / Edge Functions** — implement the backend action endpoints
   for: layout selection, slot assignment (block patch), asset assignment, version
   snapshot, and status transitions. These become the API surface that the admin
   panel React pages (Phase 5) call.

3. **Admin panel layout/preview screens** — build the six panels defined in
   this document as React pages in the admin panel, consuming the Supabase RPC
   and REST endpoints established in step 2.

4. **Publishing payload adapter** — the `build_render_payload()` output is the
   source of truth for publishing. Phase 4 defines how each target site's
   adapter consumes it (static site gen, CMS API push, or webhook delivery).

The architectural principle for Phase 4: the admin panel is a thin client. All
validation, status transitions, versioning, and payload assembly logic lives in
Supabase (SQL functions, views) or in Edge Functions. React pages only render
and call APIs — they do not implement business logic.
