# First Two Shared Layout Specs

This document pre-fills the template for the first two production layouts:
1. standard_article
2. comparison

Both specs are constrained to the existing shared rendering architecture.

---

## A) Layout Spec: standard_article

## 1) Layout Identity
- Layout key: standard_article
- Layout name: Standard Article
- Primary use case: General editorial article with optional hero and supporting content
- Existing renderer component path: packages/rendering/src/layouts/StandardArticleLayout.tsx
- Owner: Rendering team
- Date: 2026-03-18

## 2) Visual Exploration (No Production Code)
### 2.1 Inspiration Sources
- Source references: editorial magazine article pages; long-form knowledge-base posts
- Visual direction summary: clean high-legibility reading surface, clear title hierarchy, subtle container treatment, optional support rail
- Borrow: hierarchy, spacing rhythm, hero-to-body transition
- Do not borrow: hardcoded widgets, ad modules, per-site branding chrome

### 2.2 Mockups (Required)
- Desktop mockup: required before coding polish pass
- Mobile mockup: required before coding polish pass
- Reading flow: title/excerpt/date -> hero media -> intro/body/conclusion -> optional supporting rail (or stacked below on mobile)

### 2.3 Structural Annotation on Mockups
- Hero region: hero_image
- Main narrative region: intro, body, conclusion
- Supporting region(s): all non-main slots that contain assignments
- Media region(s): hero_image and media blocks in any mixed/supporting slot

## 3) Rendering Contract Mapping
### 3.1 Required Inputs
- article.title, article.excerpt
- layout.layout_key, layout.slot_order
- slot_definitions[] and slots[slot_key][]
- delivery.published_at, delivery.canonical_url

No extra payload fields required.

### 3.2 Slot Map
| slot_key | required? | slot_type | visual region | empty-state behavior | mobile behavior |
|---|---|---|---|---|---|
| hero_image | no | media | header media panel | hide panel when empty | stack below copy |
| intro | yes | content | main column | must render if present; no special fallback | full-width main |
| body | yes | content | main column | must render if present | full-width main |
| conclusion | yes | content | main column | must render if present | full-width main |
| any other slot | varies | content/media/mixed | supporting rail | rail hidden if all empty | stacked section below main |

### 3.3 Block Usage Plan by Slot
| slot_key | allowed block types | expected sequence | constraints |
|---|---|---|---|
| hero_image | image, asset_ref | 1 primary visual | no text blocks |
| intro | heading, paragraph | heading then short narrative | avoid deep nesting |
| body | heading, paragraph, list, quote, callout, image in mixed cases | repeated sections | preserve authored order |
| conclusion | paragraph, callout | concise close | avoid new major sectioning |

### 3.4 Media and Asset Rules
- Hero image optional; hide region when empty.
- Missing asset must degrade silently to no visual or placeholder behavior already supported in slot/block renderers.
- Multiple images allowed only where slot type permits.

### 3.5 SEO and Meta Compatibility
- Continue using article SEO fields in page metadata pipeline.
- Canonical URL rendered from delivery.canonical_url when present.
- version_notes remains excluded from website content.

## 4) Visual System Notes
### 4.1 Typography
- Strong h1 prominence, restrained body text measure, high contrast.
- Keep heading rhythm consistent between intro/body/conclusion.

### 4.2 Spacing and Layout Rhythm
- Header panel distinct from content body.
- Consistent vertical spacing between slot sections.

### 4.3 Responsive Rules
- Header transitions from two-column to single-column.
- Supporting rail collapses under main narrative.

## 5) Implementation Plan (Shared Package Only)
1. Refine structure and classes inside packages/rendering/src/layouts/StandardArticleLayout.tsx.
2. Keep all slot payload rendering through packages/rendering/src/slots/SlotRenderer.tsx.
3. Do not add article-page-specific JSX in apps/site-a or apps/site-b.

## 6) Gate Checks Before Merge
- [ ] Desktop mockup approved
- [ ] Mobile mockup approved
- [ ] Slot map validated against layout definition
- [ ] Empty optional slots reviewed
- [ ] No payload contract expansion

---

## B) Layout Spec: comparison

## 1) Layout Identity
- Layout key: comparison
- Layout name: Comparison Article
- Primary use case: Side-by-side analysis with summary panel and supporting media
- Existing renderer component path: packages/rendering/src/layouts/ComparisonLayout.tsx
- Owner: Rendering team
- Date: 2026-03-18

## 2) Visual Exploration (No Production Code)
### 2.1 Inspiration Sources
- Source references: product comparison editorial pages, buyer-guide formats
- Visual direction summary: analysis-first content area with clear "at a glance" summary and optional supporting visuals
- Borrow: comparative scanning structure, summary emphasis, section labels
- Do not borrow: score widgets requiring new schema, dynamic calculators, vendor-specific modules

### 2.2 Mockups (Required)
- Desktop mockup: required before coding polish pass
- Mobile mockup: required before coding polish pass
- Reading flow: title/excerpt/date -> hero -> main comparison body -> optional supporting visuals -> summary panel (desktop side, mobile stacked)

### 2.3 Structural Annotation on Mockups
- Hero region: hero_image
- Main narrative region: comparison_body
- Supporting region(s): intro, criteria, verdict (summary panel), plus remaining slots
- Media region(s): comparison_media

## 3) Rendering Contract Mapping
### 3.1 Required Inputs
- article.title, article.excerpt
- layout.layout_key, layout.slot_order
- slot_definitions[] and slots[slot_key][]
- delivery.published_at, delivery.canonical_url

No extra payload fields required.

### 3.2 Slot Map
| slot_key | required? | slot_type | visual region | empty-state behavior | mobile behavior |
|---|---|---|---|---|---|
| hero_image | no | media | top hero section | hide section when empty | single-column stack |
| comparison_body | yes | content | primary analysis column | must render if present | render first |
| intro | yes | content | summary panel | omit section if empty assignment set | stacked below main |
| criteria | yes | content | summary panel | omit section if empty assignment set | stacked below main |
| verdict | yes | content | summary panel | omit section if empty assignment set | stacked below main |
| comparison_media | no | media | supporting visuals in main column | hide section when empty | keep below main body |
| remaining slots | varies | varies | appended in main column | hide if empty | appended in order |

### 3.3 Block Usage Plan by Slot
| slot_key | allowed block types | expected sequence | constraints |
|---|---|---|---|
| comparison_body | heading, paragraph, list, quote, callout | criterion or category sections | preserve authored order |
| intro | paragraph, heading | framing context | concise summary copy |
| criteria | list, callout, paragraph | scoring/evaluation dimensions | prioritize scanability |
| verdict | heading, paragraph, callout | final recommendation | keep decision explicit |
| comparison_media | image, asset_ref | one or more supporting visuals | no dependence on custom widgets |

### 3.4 Media and Asset Rules
- comparison_media optional; hide whole section if empty.
- Missing media assets must not break main narrative rendering.
- Hero and supporting visuals stay independent of comparison text flow.

### 3.5 SEO and Meta Compatibility
- Article-level SEO remains from article envelope.
- Canonical URL from delivery.canonical_url.
- version_notes not rendered.

## 4) Visual System Notes
### 4.1 Typography
- Strong section labels and side-panel subheads for scanability.
- Balanced contrast between analytical body and summary panel.

### 4.2 Spacing and Layout Rhythm
- Distinct panel boundaries for comparison body vs summary.
- Adequate spacing for list/callout-heavy content.

### 4.3 Responsive Rules
- Two-column desktop grid collapses to single-column mobile.
- Main analysis remains before summary for reading continuity.

## 5) Implementation Plan (Shared Package Only)
1. Refine structure and classes inside packages/rendering/src/layouts/ComparisonLayout.tsx.
2. Keep summary/content/media routing by slot keys only.
3. Keep all slot and block rendering in shared package primitives.
4. Do not duplicate layout rendering logic in site apps.

## 6) Gate Checks Before Merge
- [ ] Desktop mockup approved
- [ ] Mobile mockup approved
- [ ] Slot map validated against layout definition
- [ ] Summary panel empty-state behavior validated
- [ ] No payload contract expansion

---

## Implementation Translation Checklist (Both Layouts)
1. Start with semantic skeleton and slot mapping.
2. Add class names and responsive regions.
3. Verify optional-slot collapse and missing media behavior.
4. Validate with real payloads from both sites.
5. Apply visual polish once contract behavior is stable.
