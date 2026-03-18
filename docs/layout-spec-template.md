# Shared Layout Spec Template (Mockup -> Contract -> Implementation)

## Purpose
Use this template to convert visual inspiration into production-ready shared layouts without breaking the rendering contract.

This template enforces three separate lanes:
1. Visual exploration (inspiration only)
2. Layout specification (contract mapping)
3. Shared implementation in packages/rendering

Do not begin coding until the Required Artifacts and Gate Checks are complete.

---

## 1) Layout Identity
- Layout key:
- Layout name:
- Primary use case:
- Existing or new renderer component path:
- Owner:
- Date:

## 2) Visual Exploration (No Production Code)
### 2.1 Inspiration Sources
- Source links / references:
- Visual direction summary (2-4 lines):
- What we are borrowing (composition, hierarchy, rhythm):
- What we are not borrowing (site-specific branding, copy, brittle widgets):

### 2.2 Mockups (Required)
- Desktop mockup link:
- Mobile mockup link:
- Notes on intended reading flow:

### 2.3 Structural Annotation on Mockups
Annotate mockups with slot regions and label each region by slot_key.
- Hero region:
- Main narrative region:
- Supporting region(s):
- Media region(s):

---

## 3) Rendering Contract Mapping
### 3.1 Required Inputs (must come from current payload)
- article.title
- article.excerpt
- article.seo_*
- layout.layout_key
- layout.slot_order
- slot_definitions[]
- slots[slot_key][]
- delivery.*
- site.*

If any visual element requires data outside this contract, list it as out-of-scope.

### 3.2 Slot Map
| slot_key | required? | slot_type | visual region | empty-state behavior | mobile behavior |
|---|---|---|---|---|---|
|  |  |  |  |  |  |

### 3.3 Block Usage Plan by Slot
| slot_key | allowed block types | expected sequence | constraints |
|---|---|---|---|
|  |  |  |  |

### 3.4 Media and Asset Rules
- Which slots may show images:
- Required media dimensions / aspect hints:
- Fallback when asset missing:
- Behavior for multiple images in one slot:

### 3.5 SEO and Meta Compatibility
- Title strategy (article.title / article.seo_title):
- Description strategy (article.excerpt / article.seo_description):
- Canonical URL placement (delivery.canonical_url):
- Explicit confirmation that version_notes is not rendered.

---

## 4) Visual System Notes
### 4.1 Typography
- Font families:
- Type scale:
- Heading levels and rhythm:

### 4.2 Spacing and Layout Rhythm
- Container width rules:
- Vertical spacing scale:
- Column gap behavior:

### 4.3 Responsive Rules
- Breakpoints:
- Region reflow strategy:
- Reading-order guarantee after reflow:

---

## 5) Implementation Plan (Shared Package Only)
### 5.1 Component and Registry Tasks
- Create/update layout component in packages/rendering/src/layouts
- Register layout key in packages/rendering/src/layouts/LayoutResolver.tsx
- Ensure descriptor updates for admin UX

### 5.2 Slot and Block Integration Tasks
- Keep slot rendering via packages/rendering/src/slots/SlotRenderer.tsx
- Keep block rendering via packages/rendering/src/blocks/BlockRenderer.tsx
- Do not duplicate rendering logic in apps/site-a or apps/site-b

### 5.3 Styling Tasks
- Define semantic class names and structure in shared layout component
- Avoid one-off inline visual hacks tied to a single article
- Keep styling resilient when optional slots are empty

### 5.4 Validation Tasks
- Render with full-content payload
- Render with missing optional slots
- Render with missing hero media
- Render with long title/excerpt
- Render with mixed block density

---

## 6) Gate Checks Before Merge
Mark each as pass/fail:
- [ ] Desktop mockup approved
- [ ] Mobile mockup approved
- [ ] Slot map complete
- [ ] Block usage plan complete
- [ ] SEO/meta compatibility confirmed
- [ ] No new payload fields required
- [ ] Implementation remains in packages/rendering only
- [ ] Site apps still use shared ArticleRenderer entry point

---

## 7) Translation Rules (Anti-Brittle-Code)
- Treat generated visual code as disposable reference, not production output.
- Rebuild layout manually from contract primitives (layout props, slots, blocks).
- Preserve slot semantics first, then match visual polish.
- Prefer compositional CSS classes over hardcoded content-dependent selectors.
- Avoid copy-pasting full generated pages into app folders.
