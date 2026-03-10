# Phase 3 — Predefined Layout Definitions and Slot Models

## Context

The `layouts` and `layout_slots` tables already exist in the Supabase schema.
The canonical block schema for `body_structured` has been defined (see
`phase-3-body-structured-schema.md`). This document specifies the 10
predefined system article layouts, their slot structures, and how they are
stored in the database.

Layouts are **content structure contracts**. They describe which regions
an article is expected to fill, what block types belong in each region,
and how those regions will eventually be rendered. They do not prescribe visual
styling — that is the renderer's responsibility.

---

## Conceptual Model Before the Definitions

### How slots relate to blocks

A `slot_key` in `layout_slots` is a named region of a layout. An editor
assigns one or more blocks to that region by setting `blocks[].slot` to the
matching `slot_key`. One slot can hold multiple blocks sequenced by `order`.

```
layout: standard_article
  slot: hero_image   → one image block
  slot: intro        → one heading + one or two paragraph blocks
  slot: body         → many headings, paragraphs, lists, callouts, quotes
  slot: conclusion   → one or two paragraph blocks
```

### Slot types

These match the `slot_type` CHECK constraint on `layout_slots`:

| Value     | Meaning |
|-----------|---------|
| `content` | Accepts only text-based blocks: `heading`, `paragraph`, `list`, `quote`, `callout` |
| `media`   | Accepts only `image` blocks |
| `mixed`   | Accepts both text blocks and `image` blocks |

### What goes in `slot_config`

`layout_slots.slot_config` is a jsonb column. For MVP, store:

```json
{
  "allowed_block_types": ["heading", "paragraph", "list", "callout", "quote"],
  "min_blocks": 1,
  "max_blocks": null,
  "word_limit_hint": 300,
  "image_dimension_hint": null
}
```

| Key | Type | Purpose |
|-----|------|---------|
| `allowed_block_types` | string[] | Superset of permitted block `type` values for this slot. Admin panel shows only these block creation options. |
| `min_blocks` | integer\|null | If set, admin panel warns when slot has fewer blocks. Enforced at `layout_approved` transition. |
| `max_blocks` | integer\|null | If set, admin panel prevents adding more blocks. Null = unlimited. |
| `word_limit_hint` | integer\|null | Word count guidance displayed in the admin panel. Not a hard constraint for MVP. |
| `image_dimension_hint` | string\|null | Human-readable hint for asset sourcing: e.g. `"1200x630"`, `"square"`. |

### What goes in `layout_definition`

`layouts.layout_definition` is a jsonb column for rendering hints and admin
panel metadata that does not belong in table columns:

```json
{
  "estimated_word_count": "800-1200",
  "complexity": "simple",
  "primary_use_case": "General informational blog post",
  "admin_description": "A flexible all-purpose article layout suitable for most content types.",
  "slot_display_order_hint": ["hero_image", "intro", "body", "conclusion"]
}
```

| Key | Purpose |
|-----|---------|
| `estimated_word_count` | Editorial guidance for content length. Displayed in admin panel layout picker. |
| `complexity` | One of `simple`, `moderate`, `complex`. Used for admin panel filtering and recommendations. |
| `primary_use_case` | Short sentence for admin panel tooltips. |
| `admin_description` | Longer help text shown in the layout selection screen. |
| `slot_display_order_hint` | Ordered array of `slot_key` values. The admin panel uses this to present slots in a logical editing sequence independent of `display_order` on each slot row. |

---

## The 10 Predefined Layouts

---

### Layout 1 — `standard_article`

**Name:** Standard Article
**Use case:** General-purpose informational blog post covering a single topic.
**Content pattern:** Hero image → intro section → flowing body content → conclusion.
**Type:** General-purpose. The default layout. Should be selected when no other layout fits.

#### Slots

| # | `slot_key` | Slot Name | `slot_type` | Required | Notes |
|---|-----------|-----------|------------|----------|-------|
| 1 | `hero_image` | Hero Image | `media` | No | Full-width featured image. One `image` block. |
| 2 | `intro` | Introduction | `content` | Yes | One `heading` (h2) + 1–2 `paragraph` blocks. Sets context before body. |
| 3 | `body` | Body | `content` | Yes | Primary content region. Unrestricted mix of `heading`, `paragraph`, `list`, `callout`, `quote`. |
| 4 | `conclusion` | Conclusion | `content` | Yes | 1–2 `paragraph` blocks. No new headings in this slot. |

**`layout_definition` highlights:**
- `complexity`: `simple`
- `estimated_word_count`: `"600–1 200"`
- `slot_display_order_hint`: `["hero_image", "intro", "body", "conclusion"]`

**Media notes:** `hero_image` supports future `assets` assignment. `asset_id` is null at draft creation; filled during asset review step.

---

### Layout 2 — `how_to_guide`

**Name:** How-To Guide
**Use case:** Step-by-step instructional content. Teaches the reader to accomplish a specific task.
**Content pattern:** Hero → overview → prerequisites → numbered steps → tips → summary.
**Type:** General-purpose instructional.

#### Slots

| # | `slot_key` | Slot Name | `slot_type` | Required | Notes |
|---|-----------|-----------|------------|----------|-------|
| 1 | `hero_image` | Hero Image | `media` | No | Header visual. |
| 2 | `intro` | Overview | `content` | Yes | 1–2 `paragraph` blocks explaining what the reader will accomplish. |
| 3 | `prerequisites` | Prerequisites | `content` | No | `list` or `callout` blocks. What the reader needs before starting. |
| 4 | `steps` | Steps | `content` | Yes | The core instructional region. Editors use `heading` (h3) per step + `paragraph` for detail. Optionally inline `image` blocks — use `mixed` if needed (see note). |
| 5 | `tips` | Tips & Warnings | `content` | No | `callout` blocks only. Variant `tip` or `warning`. |
| 6 | `summary` | Summary | `content` | Yes | `paragraph` recap of outcomes. Max 2 blocks. |

**Note on `steps` slot type:** Set to `content` for MVP. If inline step images are required, upgrade to `mixed` in `slot_config`. This is a `slot_config` change, not a schema change.

**`layout_definition` highlights:**
- `complexity`: `moderate`
- `estimated_word_count`: `"800–1 500"`

---

### Layout 3 — `comparison`

**Name:** Comparison Article
**Use case:** Side-by-side evaluation of two or more products, services, tools, or approaches.
**Content pattern:** Hero → intro → evaluation criteria → comparison body → verdict.
**Type:** General-purpose evaluative.

#### Slots

| # | `slot_key` | Slot Name | `slot_type` | Required | Notes |
|---|-----------|-----------|------------|----------|-------|
| 1 | `hero_image` | Hero Image | `media` | No | Header visual. |
| 2 | `intro` | Introduction | `content` | Yes | 1–2 `paragraph` blocks framing what is being compared and why. |
| 3 | `criteria` | Evaluation Criteria | `content` | Yes | A `list` block (or `callout`) setting the scoring dimensions. Forms the structural anchor for the comparison body. |
| 4 | `comparison_body` | Comparison | `content` | Yes | Main region. Editors use `heading` (h3) per criterion + `paragraph` per subject being compared. `callout` blocks highlight winners. `quote` for expert opinions. |
| 5 | `comparison_media` | Comparison Images | `media` | No | Optional screenshots or product images. Multiple `image` blocks permitted. |
| 6 | `verdict` | Verdict | `content` | Yes | Clear recommendation. `heading` (h2) + 1–2 `paragraph` blocks. May include a `callout` with variant `key_fact` for the final pick. |

**`layout_definition` highlights:**
- `complexity`: `moderate`
- `estimated_word_count`: `"900–1 800"`

---

### Layout 4 — `listicle`

**Name:** Listicle
**Use case:** List-format article with a numbered or themed entry per item. Examples: top-10 style, best-of, ranked recommendations.
**Content pattern:** Hero → intro → repeating item sections → conclusion.
**Type:** General-purpose. High engagement format for multi-site use.

#### Slots

| # | `slot_key` | Slot Name | `slot_type` | Required | Notes |
|---|-----------|-----------|------------|----------|-------|
| 1 | `hero_image` | Hero Image | `media` | No | Header visual. |
| 2 | `intro` | Introduction | `content` | Yes | 1–2 `paragraph` blocks. State what the list covers and how it was selected. |
| 3 | `list_items` | List Items | `mixed` | Yes | Primary region. Each item: `heading` (h3 numbered or titled) + `paragraph` + optional `image` + optional `callout`. All items live in this one slot, sequenced by `order`. |
| 4 | `conclusion` | Conclusion | `content` | Yes | `paragraph` wrap-up. Summarise the theme. 1–2 blocks. |

**Slot type note:** `list_items` uses `mixed` because individual item entries often benefit from an accompanying image (product shot, tool screenshot). `image` blocks in this slot should have `width_hint = "half"` or `"inset"` rather than `"full"`.

**`layout_definition` highlights:**
- `complexity`: `simple`
- `estimated_word_count`: `"800–2 000"` (scales with item count)

---

### Layout 5 — `faq_explainer`

**Name:** FAQ / Explainer
**Use case:** Answers a set of specific questions about a topic. Targets informational and navigational search intent. Naturally generates FAQ schema markup later.
**Content pattern:** Hero → topic overview → Q&A body → summary.
**Type:** General-purpose. High SEO value for all sites.

#### Slots

| # | `slot_key` | Slot Name | `slot_type` | Required | Notes |
|---|-----------|-----------|------------|----------|-------|
| 1 | `hero_image` | Hero Image | `media` | No | Header visual. |
| 2 | `intro` | Topic Overview | `content` | Yes | 1–2 `paragraph` blocks. Covers the topic before the questions. |
| 3 | `faq_body` | FAQ Body | `content` | Yes | Main region. Per question: `heading` (h3, the question) + `paragraph` (the answer). Optionally `callout` for extra emphasis. No `image` blocks here — keep it text-focused. |
| 4 | `summary` | Summary | `content` | No | Optional `callout` (variant `key_fact`) or `paragraph` with a final takeaway. |

**Note on FAQ schema:** The `heading` text in `faq_body` becomes the question and the `paragraph` text becomes the answer when FAQ structured data (JSON-LD) is generated at publish time. The renderer / publish adapter reads block `type` and `slot` to identify Q&A pairs automatically. This is a rendering concern, not a block schema concern.

**`layout_definition` highlights:**
- `complexity`: `simple`
- `estimated_word_count`: `"600–1 200"`

---

### Layout 6 — `opinion_editorial`

**Name:** Opinion / Editorial
**Use case:** First-person or editorial opinion piece. Argues a position, provides commentary, or takes a clear stance.
**Content pattern:** Hero → thesis statement → supporting arguments + evidence → closing call-to-action or reflection.
**Type:** Specialised. Best suited to sites with editorial voice or thought leadership content.

#### Slots

| # | `slot_key` | Slot Name | `slot_type` | Required | Notes |
|---|-----------|-----------|------------|----------|-------|
| 1 | `hero_image` | Hero Image | `media` | No | Optional editorial illustration. |
| 2 | `thesis` | Thesis | `content` | Yes | 1–2 `paragraph` blocks. The central argument stated plainly. |
| 3 | `body` | Supporting Arguments | `content` | Yes | Main region. `heading` per argument + `paragraph` + `quote` for citations or expert voices. `callout` for key points. |
| 4 | `evidence` | Evidence & Data | `content` | No | `quote` or `callout` blocks with supporting facts. Kept separate from body to signal a distinct evidence tier to the renderer. |
| 5 | `closing` | Closing | `content` | Yes | 1–2 `paragraph` blocks. Restate the thesis, issue a recommendation, or reflect on implications. |

**`layout_definition` highlights:**
- `complexity`: `moderate`
- `estimated_word_count`: `"700–1 400"`

---

### Layout 7 — `case_study`

**Name:** Case Study
**Use case:** Documents a real-world problem, the solution applied, and the measurable results. Used for credibility and conversion content.
**Content pattern:** Hero → executive summary → challenge → solution → results → testimonial → CTA.
**Type:** Specialised. Common across B2B and service-focused sites.

#### Slots

| # | `slot_key` | Slot Name | `slot_type` | Required | Notes |
|---|-----------|-----------|------------|----------|-------|
| 1 | `hero_image` | Hero Image | `media` | No | Client logo, product image, or scene shot. |
| 2 | `executive_summary` | Executive Summary | `content` | Yes | 2–3 `paragraph` blocks or a `callout` (variant `key_fact`). TL;DR for time-poor readers. |
| 3 | `challenge` | The Challenge | `content` | Yes | `heading` (h2) + `paragraph` blocks describing the problem. |
| 4 | `solution` | The Solution | `content` | Yes | `heading` (h2) + `paragraph` + optional `list` describing what was done. |
| 5 | `results` | Results | `content` | Yes | `heading` (h2) + `list` or `callout` blocks with concrete metrics. Editors should use `callout` with variant `key_fact` for standout numbers. |
| 6 | `results_media` | Results Media | `media` | No | Charts, screenshots, or outcome visuals. |
| 7 | `testimonial` | Testimonial | `content` | No | A single `quote` block. Attribution = subject name and title. |
| 8 | `cta` | Call to Action | `content` | No | 1–2 `paragraph` blocks or a `callout` with a next step. |

**`layout_definition` highlights:**
- `complexity`: `complex`
- `estimated_word_count`: `"800–1 600"`

---

### Layout 8 — `product_spotlight`

**Name:** Product / Service Spotlight
**Use case:** Highlights a single product, tool, or service. Combines features, use cases, and a recommendation. Works as a review or branded spotlight.
**Content pattern:** Hero product image → intro → feature breakdown → additional images → pricing or availability notes → verdict.
**Type:** Specialised. Suited to e-commerce adjacent or affiliate sites.

#### Slots

| # | `slot_key` | Slot Name | `slot_type` | Required | Notes |
|---|-----------|-----------|------------|----------|-------|
| 1 | `hero_image` | Product Image | `media` | Yes | Primary product shot. `is_required = true`. Must have `asset_id` assigned before `layout_approved`. |
| 2 | `intro` | Product Overview | `content` | Yes | `heading` (h2) + 1–2 `paragraph` blocks. What it is and who it is for. |
| 3 | `features` | Feature Breakdown | `content` | Yes | `heading` per feature group + `paragraph` + `list`. `callout` with `key_fact` for standout capabilities. |
| 4 | `product_media` | Product Images | `media` | No | Additional screenshots, lifestyle images, or detail shots. Multiple `image` blocks. |
| 5 | `pricing_notes` | Pricing & Availability | `content` | No | `paragraph` or `callout`. Pricing info, tiers, or trial options. Kept optional — not all spotlights include pricing. |
| 6 | `verdict` | Verdict | `content` | Yes | `heading` (h2) + 1–2 `paragraph` blocks. Who should buy it and who should not. Clear recommendation. |

**`layout_definition` highlights:**
- `complexity`: `moderate`
- `estimated_word_count`: `"700–1 400"`

**Media notes:** `hero_image` is the only slot in the entire layout set with `is_required = true` AND `slot_type = media`. The admin panel must gate `layout_approved` on `asset_id` being non-null on the `hero_image` block.

---

### Layout 9 — `trend_news_summary`

**Name:** Trend / News Summary
**Use case:** Rapid-format coverage of a news development, emerging trend, or market update. Prioritises scannability and speed.
**Content pattern:** Hero → one-paragraph summary → context → key points → brief analysis → source note.
**Type:** General-purpose. Applies to all sites that publish timely content.

#### Slots

| # | `slot_key` | Slot Name | `slot_type` | Required | Notes |
|---|-----------|-----------|------------|----------|-------|
| 1 | `hero_image` | Hero Image | `media` | No | News or trend visual. |
| 2 | `headline_intro` | Headline Summary | `content` | Yes | One `paragraph` block only (`max_blocks: 1` in `slot_config`). The core development in plain language. |
| 3 | `context` | Background & Context | `content` | Yes | `heading` (h2) + `paragraph` blocks. Why this development matters. |
| 4 | `key_points` | Key Points | `content` | Yes | One or two `list` blocks or `callout` blocks with `key_fact`. The facts a reader needs to know. |
| 5 | `analysis` | Analysis | `content` | No | `paragraph` blocks with editorial commentary or interpretation. |
| 6 | `sources_note` | Sources | `content` | No | A `callout` (variant `note`) or `paragraph` with attribution to primary sources. |

**`layout_definition` highlights:**
- `complexity`: `simple`
- `estimated_word_count`: `"400–800"`

---

### Layout 10 — `pillar_page`

**Name:** Pillar Page
**Use case:** Comprehensive long-form reference article covering a topic in full. Serves as a content hub. Targets broad head-term keywords. May link to cluster content later.
**Content pattern:** Hero → executive summary → TOC callout → multiple deep-dive sections → supporting media → conclusion.
**Type:** Specialised. Typically one per major topic cluster per site.

#### Slots

| # | `slot_key` | Slot Name | `slot_type` | Required | Notes |
|---|-----------|-----------|------------|----------|-------|
| 1 | `hero_image` | Hero Image | `media` | No | Wide editorial image. |
| 2 | `exec_summary` | Executive Summary | `content` | Yes | 2–3 `paragraph` blocks or a `callout` with variant `key_fact`. Above-fold hook for long-form readers. |
| 3 | `toc` | Table of Contents | `content` | No | One `callout` block (variant `note`) whose `html` contains an ordered list of anchor links. The admin panel generates this from `heading` blocks in `body` automatically. |
| 4 | `body` | Main Content | `content` | Yes | The primary region. Editors use `heading` (h2/h3) to structure sections, `paragraph`, `list`, `quote`, and `callout`. This slot is designed to be long — no `max_blocks` cap. |
| 5 | `supporting_media` | Supporting Media | `media` | No | Images, diagrams, or charts embedded within the long-form content. Multiple `image` blocks. Positioned relative to `body` content by the renderer using `order` values. |
| 6 | `conclusion` | Conclusion | `content` | Yes | `heading` (h2) + 2–4 `paragraph` blocks. Full synthesis. May include `callout` with next steps. |

**Note on `toc` slot:** The table of contents block is the only slot in the system that is explicitly auto-generated by the admin panel. Editors do not manually write it — the panel scans `heading` blocks in `body` and produces the `callout` html. This is an admin panel behaviour, not a schema constraint.

**`layout_definition` highlights:**
- `complexity`: `complex`
- `estimated_word_count`: `"2 000–5 000+"`

---

## Slot-to-Block Type Compatibility Matrix

This table shows which block types are appropriate for each slot type at a
glance. `slot_config.allowed_block_types` should reflect a subset of this per
layout — not every slot needs every permitted type.

| Block Type | `content` slot | `media` slot | `mixed` slot |
|-----------|:--------------:|:------------:|:------------:|
| `heading` | ✓ | — | ✓ |
| `paragraph` | ✓ | — | ✓ |
| `list` | ✓ | — | ✓ |
| `quote` | ✓ | — | ✓ |
| `callout` | ✓ | — | ✓ |
| `image` | — | ✓ | ✓ |

Slots that accept `image` blocks are always candidates for future `assets`
assignment via `image.data.asset_id`. Any slot with `slot_type = media` or
`mixed` must be accounted for in the asset review step of the editorial
workflow.

---

## Storage in `layouts` and `layout_slots`

### `layouts` table — one row per layout

Each layout is a system-defined seed row. It should be inserted in the
layout seed migration with `is_system = true` and `layout_status = 'active'`.

The columns map as follows:

| Column | Value source |
|--------|-------------|
| `layout_key` | The snake_case key defined in this spec (e.g. `standard_article`) |
| `name` | Human-readable name (e.g. `Standard Article`) |
| `description` | Short sentence from the use case description above |
| `layout_status` | `active` for all 10 at seed time |
| `schema_version` | `1` for all at seed time |
| `is_system` | `true` for all 10 |
| `layout_definition` | JSON object per the `layout_definition` structure above |

### `layout_slots` table — one row per slot per layout

Each slot definition row stores:

| Column | Value source |
|--------|-------------|
| `layout_id` | FK to the parent `layouts.id` |
| `slot_key` | The snake_case key from this spec (e.g. `hero_image`, `intro`) |
| `slot_name` | The human-readable name from the slot tables above |
| `slot_type` | `content`, `media`, or `mixed` per the spec |
| `is_required` | `true` or `false` per the Required column above |
| `display_order` | The `#` column from each layout's slot table |
| `slot_config` | JSON object per the `slot_config` structure above |

**Example `slot_config` for the `hero_image` slot on `standard_article`:**

```json
{
  "allowed_block_types": ["image"],
  "min_blocks": 0,
  "max_blocks": 1,
  "word_limit_hint": null,
  "image_dimension_hint": "1200x630"
}
```

**Example `slot_config` for the `body` slot on `standard_article`:**

```json
{
  "allowed_block_types": ["heading", "paragraph", "list", "callout", "quote"],
  "min_blocks": 1,
  "max_blocks": null,
  "word_limit_hint": null,
  "image_dimension_hint": null
}
```

**Example `slot_config` for the `headline_intro` slot on `trend_news_summary`:**

```json
{
  "allowed_block_types": ["paragraph"],
  "min_blocks": 1,
  "max_blocks": 1,
  "word_limit_hint": 80,
  "image_dimension_hint": null
}
```

### Slot key uniqueness

`slot_key` values are **unique within a layout** but may repeat across layouts.
For example, `hero_image`, `intro`, `body`, and `conclusion` appear in multiple
layouts. This is intentional: the slot keys form a reusable vocabulary, and
the renderer resolves the correct slot definition by joining
`article_drafts.body_structured` → `layout_key` → `layouts.layout_key` →
`layout_slots.slot_key`.

**Do not make slot keys globally unique.** Shared names reduce admin panel
complexity when editors move blocks between layouts.

---

## Layout-Agnostic Block Design

Blocks in `body_structured` are layout-agnostic by design. A `paragraph`
block does not know or care which layout it will be rendered in. The `slot`
field on each block is the only coupling point — and even that is a loose
string that is only validated against `layout_slots.slot_key` at the
`layout_approved` transition.

This means:

1. **Layout changes do not invalidate blocks.** If an article is reassigned to
   a different layout, the editor re-assigns `slot` values on affected blocks.
   Block content (`id`, `type`, `data`) is unchanged.

2. **New layouts do not require block schema changes.** Adding Layout 11 in the
   future is a database seed operation only: new rows in `layouts` and
   `layout_slots`. No changes to `body_structured` structure are needed.

3. **Multi-site compatibility is preserved.** All 10 layouts are site-agnostic.
   A layout selection on a draft applies across all target sites in
   `content_request_targets`. Site-specific rendering differences are handled
   in the renderer by the site adapter, not in the layout or block model.

---

## MVP Rollout Priority

If you want to stage layout enablement rather than seeding all 10 at once,
use this priority order:

### Tier 1 — Enable First (foundation coverage)

These three cover the majority of blog content types and have the simplest
slot models. Enable these before building any admin panel layout tooling.

| Priority | `layout_key` | Reason |
|----------|-------------|--------|
| 1 | `standard_article` | Default fallback; every site needs it; simplest slot model |
| 2 | `how_to_guide` | High search volume content type; reliable slot structure |
| 3 | `listicle` | High engagement; simple `mixed` slot model; frequent content need |

### Tier 2 — Enable Second (editorial variety)

Add these once the admin panel can handle slot assignment and `layout_approved`
validation.

| Priority | `layout_key` | Reason |
|----------|-------------|--------|
| 4 | `faq_explainer` | High SEO value; enables future FAQ schema markup |
| 5 | `trend_news_summary` | Short-form; fast to produce; tests rapid content flow |
| 6 | `comparison` | High commercial intent; tests multi-slot editing |

### Tier 3 — Enable When Ready (complex or specialised)

These require more editor time and have stricter slot requirements.

| Priority | `layout_key` | Reason |
|----------|-------------|--------|
| 7 | `opinion_editorial` | Needs editorial voice standards to be established first |
| 8 | `product_spotlight` | Only layout with a required media slot; needs asset workflow ready |
| 9 | `case_study` | Most slots; requires client approval process outside the system |
| 10 | `pillar_page` | Long-form; highest editorial cost; best after site content strategy is set |

---

## Next Phase 3 Step

This document completes the Phase 3 specification layer:

1. ✅ Canonical block schema for `body_structured` — defined
2. ✅ Layout definitions and slot models — defined (this document)

**Next step:** Write the layout seed migration.

This migration should:
- Insert all 10 rows into `layouts` with `is_system = true`
- Insert all slot rows into `layout_slots` with correct `slot_config` values
- Start with Tier 1 layouts in `layout_status = 'active'`; optionally set
  Tier 2 and Tier 3 to `layout_status = 'inactive'` until staged rollout

**Do not** include any article-to-layout assignment logic, admin panel code,
or rendering logic in this migration. It is a pure data seed operation.
