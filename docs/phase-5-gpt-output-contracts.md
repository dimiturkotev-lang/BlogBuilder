# Phase 5 — GPT Output Contracts

## Context

Phases 1–4 established the full content pipeline:

- **Phase 1:** Core schema — content requests, briefs, sources, claims, handoffs, drafts, versions, approvals, layouts, slots, assets, publish jobs, logs
- **Phase 2:** Editorial workflow and approval state machine
- **Phase 3:** Canonical `body_structured` block schema, 10 predefined layouts, slot assignments, readiness validation, and preview payload assembly
- **Phase 4:** Monorepo website rendering architecture with shared `@shelly/rendering` package

Phase 5 begins with defining the AI output contracts so GPT 1 and GPT 2 produce data that maps directly into the existing Supabase schema and editorial workflow — with no ambiguity, no loose text blobs, and no pipeline guesswork.

**In scope:**
- GPT 1 output contract (research, briefing, handoff preparation)
- GPT 2 output contract (draft content, SEO, structured body, image plan)
- Field-by-field schema mapping
- Ingestion validation expectations
- Next implementation step

**Out of scope:**
- Changes to the database schema
- Changes to the editorial workflow or approval state machine
- Publishing automation (covered separately in Phase 5)
- Admin panel frontend

---

## 1. Role Definitions

### GPT 1 — Research and Brief Agent

GPT 1 is responsible for the **research phase** of the content pipeline. It takes a content request and produces a structured brief, a graded sources list, a claims registry, and a writer handoff package.

GPT 1 does **not**:
- Write article prose
- Produce SEO metadata
- Select a layout
- Trigger any publishing action

GPT 1 output is always **pending human review** before any downstream job runs. An operator reviews the brief and sources before GPT 2 is invoked.

---

### GPT 2 — Article Writer Agent

GPT 2 is responsible for the **content production phase**. It receives the human-approved GPT 1 output (brief + sources + claims) and produces a structured article draft including title, excerpt, SEO metadata, a fully structured `body_structured` body, and an image plan.

GPT 2 does **not**:
- Bypass the editorial approval workflow
- Select a final layout (it may suggest one via `layout_hint` only)
- Upload or assign assets — it proposes image slots, not live asset references
- Publish or trigger publishing

GPT 2 output enters the editorial system as a **new `article_drafts` row at `raw` status**, subject to full proofreading, editing, and approval before it can advance.

---

## 2. GPT 1 Output Contract

### 2a. Top-Level Payload Shape

```jsonc
{
  "contract_version": 1,
  "agent": "gpt1",
  "content_request_id": "uuid",                       // required — FK into content_requests
  "generated_at": "2026-03-11T09:00:00Z",             // required — ISO 8601 UTC

  "brief": { /* Section 2b */ },
  "sources": [ /* Section 2c */ ],
  "claims": [ /* Section 2d */ ],
  "handoff": { /* Section 2e */ }
}
```

| Field                 | Required | Notes |
|-----------------------|----------|-------|
| `contract_version`    | Yes      | Always `1` for this version of the contract. Increment only on breaking changes. |
| `agent`               | Yes      | Always `"gpt1"`. Used by the ingestion layer to route the payload. |
| `content_request_id`  | Yes      | Must resolve to an existing `content_requests.id` row. Validated at ingestion. |
| `generated_at`        | Yes      | Timestamp at which GPT 1 completed its run. Stored for audit purposes. |
| `brief`               | Yes      | See Section 2b. |
| `sources`             | Yes      | Array. May be empty if no external sources were found. |
| `claims`              | Yes      | Array. May be empty on very short briefs. |
| `handoff`             | Yes      | See Section 2e. |

---

### 2b. `brief` Object

Maps to the `article_briefs` table.

```jsonc
{
  "topic": "How to Choose the Right CRM for a Growing SaaS Company",
  "target_audience": "SaaS founders and operations leads at companies with 10–100 employees",
  "content_goal": "informational",
  "search_intent": "navigational",
  "primary_keyword": "best CRM for SaaS",
  "secondary_keywords": ["CRM comparison", "HubSpot vs Salesforce", "CRM for startups"],
  "suggested_word_count": 1800,
  "tone": "professional and direct, no jargon",
  "competing_urls": [
    "https://example.com/crm-guide",
    "https://example2.com/best-saas-crm"
  ],
  "key_questions": [
    "What features matter most for SaaS CRM selection?",
    "How does pricing scale with team size?",
    "What integration requirements are common?"
  ],
  "brief_notes": "Focus on mid-market SaaS; avoid enterprise tools like Dynamics."
}
```

| Field                | Required | Human-Editable | Notes |
|----------------------|----------|----------------|-------|
| `topic`              | Yes      | Yes            | Plain text. The editorial team may refine this before passing to GPT 2. |
| `target_audience`    | Yes      | Yes            | Plain text description. |
| `content_goal`       | Yes      | Yes            | Enum: `"informational"` \| `"commercial"` \| `"transactional"` \| `"navigational"`. |
| `search_intent`      | No       | Yes            | Same enum. May overlap with `content_goal`. |
| `primary_keyword`    | Yes      | Yes            | Main SEO keyword phrase. Used by GPT 2 for title and H1 optimisation. |
| `secondary_keywords` | No       | Yes            | Array of strings. May be empty. |
| `suggested_word_count` | No     | Yes            | Integer. Advisory only — GPT 2 decides actual length. |
| `tone`               | No       | Yes            | Free text. Passed to GPT 2 verbatim. |
| `competing_urls`     | No       | Yes            | Array of strings. Used for content gap analysis by GPT 2. |
| `key_questions`      | No       | Yes            | Array of plain text questions. Shapes the article's H2 structure. |
| `brief_notes`        | No       | Yes            | Free text operator notes. |

**Schema target:** `article_briefs` — most fields map to named columns or to a `brief_data` JSONB column if the table is extended. `content_request_id` is the FK.

---

### 2c. `sources` Array

Each element maps to one row in the `sources` table.

```jsonc
[
  {
    "url": "https://example.com/crm-guide",
    "title": "The Complete CRM Guide for SaaS Teams",
    "domain": "example.com",
    "relevance_score": 0.87,
    "source_type": "article",
    "excerpt": "HubSpot leads in deal pipeline visibility for teams under 50 users...",
    "date_published": "2025-11-01",
    "is_primary": true,
    "notes": "Use the pricing section. Competitor data from Q4 2025."
  }
]
```

| Field              | Required | Notes |
|--------------------|----------|-------|
| `url`              | Yes      | Unique per source. Validated as a syntactically valid URL at ingestion. |
| `title`            | Yes      | Plain text title of the source page. |
| `domain`           | No       | Derived from `url` if absent. |
| `relevance_score`  | No       | Float 0.0–1.0. Advisory. Not used by the editorial workflow logic. |
| `source_type`      | No       | Enum: `"article"` \| `"study"` \| `"product_page"` \| `"forum"` \| `"other"`. |
| `excerpt`          | No       | Short plain-text extract. Stored in `sources.excerpt` or equivalent JSONB field. |
| `date_published`   | No       | ISO 8601 date string. |
| `is_primary`       | No       | Boolean. Flags the most important sources. Used by GPT 2 to prioritise citations. |
| `notes`            | No       | Operator-editable note. |

**Schema target:** `sources` table. One INSERT per array element. FK: `content_request_id`.

---

### 2d. `claims` Array

Each element maps to one row in the `claims` table.

```jsonc
[
  {
    "claim_text": "HubSpot's free tier supports up to 1,000 contacts with no time limit.",
    "source_url": "https://hubspot.com/pricing",
    "confidence": "high",
    "claim_type": "factual",
    "needs_verification": false
  },
  {
    "claim_text": "Salesforce requires a minimum 3-seat annual contract.",
    "source_url": "https://salesforce.com/editions-pricing",
    "confidence": "medium",
    "claim_type": "factual",
    "needs_verification": true
  }
]
```

| Field                | Required | Notes |
|----------------------|----------|-------|
| `claim_text`         | Yes      | Plain text. The specific assertion being made. |
| `source_url`         | Yes      | Must match a URL already in the `sources` array. Validated at ingestion. |
| `confidence`         | No       | Enum: `"high"` \| `"medium"` \| `"low"`. Advisory for editorial review. |
| `claim_type`         | No       | Enum: `"factual"` \| `"statistical"` \| `"opinion"` \| `"expert_quote"`. |
| `needs_verification` | No       | Boolean. When `true`, the editorial review checklist must include source verification before the draft advances. |

**Schema target:** `claims` table. One INSERT per array element. FK: `content_request_id`, `source_url` → resolved to the corresponding `sources.id` inserted in the previous step.

---

### 2e. `handoff` Object

Maps to the `writer_handoffs` table. This is GPT 1's formal summary package passed to the next stage — either a human writer or GPT 2.

```jsonc
{
  "content_type": "gpt2",
  "summary": "This article targets SaaS founders evaluating CRM options. Prioritise HubSpot and Pipedrive for the mid-market focus. Use the Q4 2025 pricing data from source 1 and avoid Dynamics/Salesforce enterprise tier.",
  "must_include": [
    "Comparison of at least 3 CRM tools",
    "Pricing tier breakdown",
    "Integration requirements section"
  ],
  "must_avoid": [
    "Enterprise tools (>500 seats)",
    "Specific revenue figures without citation"
  ],
  "preferred_structure": "standard_article",
  "target_length": 1800,
  "target_locale": "en",
  "handoff_notes": "Operator has confirmed the brief. GPT 2 may proceed after source review is complete."
}
```

| Field                | Required | Notes |
|----------------------|----------|-------|
| `content_type`       | Yes      | Enum: `"gpt2"` \| `"human_writer"`. Tells the ingestion layer what the next step is. |
| `summary`            | Yes      | Plain text. The core editorial guidance for the next stage. |
| `must_include`       | No       | Array of plain text strings. Hard requirements. |
| `must_avoid`         | No       | Array of plain text strings. Editorial constraints. |
| `preferred_structure`| No       | Loose string hinting at a `layouts.layout_key`. Not binding — layout selection happens in the editorial workflow, not here. |
| `target_length`      | No       | Integer word count. Advisory. |
| `target_locale`      | Yes      | BCP 47 locale string, e.g. `"en"`, `"de"`. Passed to GPT 2 unchanged. |
| `handoff_notes`      | No       | Free text. Operator-visible only — never shown in article output. |

**Schema target:** `writer_handoffs` table. One INSERT. FK: `content_request_id`.

---

## 3. GPT 2 Output Contract

### 3a. Top-Level Payload Shape

```jsonc
{
  "contract_version": 1,
  "agent": "gpt2",
  "content_request_id": "uuid",                         // required — FK into content_requests
  "handoff_id": "uuid",                                 // required — FK into writer_handoffs
  "generated_at": "2026-03-11T10:30:00Z",               // required — ISO 8601 UTC

  "article": { /* Section 3b */ },
  "body_structured": { /* Section 3c */ },
  "image_plan": [ /* Section 3d */ ]
}
```

| Field                | Required | Notes |
|----------------------|----------|-------|
| `contract_version`   | Yes      | Always `1`. |
| `agent`              | Yes      | Always `"gpt2"`. |
| `content_request_id` | Yes      | Must match the `content_request_id` from the GPT 1 payload that triggered this run. |
| `handoff_id`         | Yes      | Must resolve to the `writer_handoffs.id` row that GPT 2 read. Validated at ingestion. |
| `generated_at`       | Yes      | Timestamp of GPT 2 completion. |
| `article`            | Yes      | See Section 3b. Article-level metadata. |
| `body_structured`    | Yes      | See Section 3c. The canonical block body. |
| `image_plan`         | Yes      | Array. See Section 3d. May be empty if no images are recommended. |

---

### 3b. `article` Object

Maps to `article_drafts` and is snapshotted into `article_versions`.

```jsonc
{
  "title": "How to Choose the Right CRM for a Growing SaaS Company",
  "slug": "how-to-choose-right-crm-saas-2026",
  "excerpt": "Picking the wrong CRM costs SaaS teams months of lost pipeline visibility. Here is how to evaluate your options without the enterprise sales pitch.",
  "seo_title": "Best CRM for SaaS Companies in 2026 — Honest Comparison",
  "seo_description": "Compare HubSpot, Pipedrive, and Close for growing SaaS teams. Pricing, integrations, and pipeline tracking reviewed for the 10–100 seat range.",
  "seo_keywords": ["best CRM for SaaS", "HubSpot vs Pipedrive", "CRM for startups 2026"],
  "target_locale": "en",
  "version_notes": "Initial GPT 2 draft. Awaiting editorial review."
}
```

| Field              | Required | Human-Editable | System-Generated | Notes |
|--------------------|----------|----------------|------------------|-------|
| `title`            | Yes      | Yes            | No               | Plain text. The article H1 / display title. Max 120 chars recommended. |
| `slug`             | Yes      | Yes            | No               | URL-safe lowercase string. Hyphens only. Must be unique per site. The editorial team should verify before publishing. |
| `excerpt`          | Yes      | Yes            | No               | 1–3 sentence plain text summary. Used in article listings and as OG/meta fallback. |
| `seo_title`        | No       | Yes            | No               | If absent, the ingestion layer defaults to `title`. Max 60 chars for Google compliance. |
| `seo_description`  | No       | Yes            | No               | If absent, `excerpt` is used as fallback by the renderer. Max 160 chars recommended. |
| `seo_keywords`     | No       | Yes            | No               | Array of strings. 3–7 keywords. |
| `target_locale`    | Yes      | No             | No               | Passed through from the `handoff.target_locale` value. |
| `version_notes`    | No       | Yes            | No               | Stored on `article_versions.version_notes` only. Never rendered on the website. |

**Schema targets:**
- `article_drafts`: `title`, `slug`, `excerpt`, `seo_title`, `seo_description`, `seo_keywords`, `target_locale` — stored at draft creation
- `article_versions`: full snapshot of all fields at version creation, plus `version_notes`

**System-generated fields added by the ingestion layer (not from GPT 2):**
- `article_drafts.id` — UUID generated by Supabase
- `article_drafts.status` — always `"raw"` for a new GPT 2 draft
- `article_drafts.content_request_id` — copied from the payload's `content_request_id`
- `article_drafts.created_at`, `updated_at` — Supabase timestamps
- `article_versions.version_number` — auto-incremented by the ingestion layer
- `article_versions.created_by` — the system service account that ran ingestion

---

### 3c. `body_structured` Object

This is the full body of the article, conforming exactly to the Phase 3 canonical block schema. The ingestion layer stores this verbatim in `article_drafts.body_structured` and snapshots it into `article_versions.body_structured`.

```jsonc
{
  "schema_version": 1,
  "layout_hint": "standard_article",
  "blocks": [
    {
      "id": "b_Gx7mKp2qRt",
      "type": "heading",
      "slot": "intro",
      "order": 1,
      "data": {
        "level": 2,
        "text": "Why CRM Selection Matters More Than You Think",
        "anchor": "why-crm-selection-matters"
      }
    },
    {
      "id": "b_Lq4nWs8tYm",
      "type": "paragraph",
      "slot": "intro",
      "order": 2,
      "data": {
        "html": "Choosing a CRM when your SaaS company is between 10 and 100 people is one of the most consequential infrastructure decisions you will make. The wrong tool creates <strong>pipeline blind spots</strong> that compound for years."
      }
    },
    {
      "id": "b_Rm2xJk6hNp",
      "type": "image",
      "slot": "intro",
      "order": 3,
      "data": {
        "asset_id": null,
        "image_plan_ref": "img_hero_crm_comparison",
        "alt_text": "A side-by-side CRM dashboard comparison for SaaS teams",
        "caption": "CRM dashboard comparison — HubSpot vs Pipedrive vs Close",
        "width_hint": "full",
        "link_url": null
      }
    },
    {
      "id": "b_Tn9pQr1vLw",
      "type": "heading",
      "slot": "body",
      "order": 4,
      "data": {
        "level": 2,
        "text": "The Three CRMs Worth Evaluating",
        "anchor": "three-crms-worth-evaluating"
      }
    },
    {
      "id": "b_Wk5sZd3mBx",
      "type": "paragraph",
      "slot": "body",
      "order": 5,
      "data": {
        "html": "After removing enterprise-only tools, three platforms consistently surface for growing SaaS teams: <strong>HubSpot</strong>, <strong>Pipedrive</strong>, and <strong>Close</strong>."
      }
    },
    {
      "id": "b_Vc8tMr4jGy",
      "type": "list",
      "slot": "body",
      "order": 6,
      "data": {
        "style": "unordered",
        "items": [
          { "id": "li_01", "html": "<strong>HubSpot:</strong> Best for teams that want built-in marketing automation alongside CRM." },
          { "id": "li_02", "html": "<strong>Pipedrive:</strong> Best for pure-play pipeline management with minimal overhead." },
          { "id": "li_03", "html": "<strong>Close:</strong> Best for high-volume outbound sales teams needing built-in calling." }
        ]
      }
    },
    {
      "id": "b_Qp6uNs7kHz",
      "type": "callout",
      "slot": "body",
      "order": 7,
      "data": {
        "variant": "tip",
        "heading": "Pricing Reality Check",
        "html": "HubSpot's free tier caps at 1,000 contacts with no time limit — but paid tiers jump significantly. Verify current pricing before committing."
      }
    },
    {
      "id": "b_Xj3vFm9oIa",
      "type": "quote",
      "slot": "body",
      "order": 8,
      "data": {
        "html": "We switched from Salesforce to Pipedrive and cut our CRM admin time by 40%.",
        "attribution": "VP Sales, unnamed SaaS company",
        "source_url": null
      }
    },
    {
      "id": "b_Yd2wEn5pJb",
      "type": "heading",
      "slot": "conclusion",
      "order": 9,
      "data": {
        "level": 2,
        "text": "How to Make Your Final Decision",
        "anchor": "how-to-make-final-decision"
      }
    },
    {
      "id": "b_Zr1xDo4qKc",
      "type": "paragraph",
      "slot": "conclusion",
      "order": 10,
      "data": {
        "html": "Run a 14-day trial with your actual pipeline data before committing. The tool that feels fastest for your team's daily input rhythm — not the one with the longest feature list — will win long-term."
      }
    }
  ]
}
```

#### `body_structured` field rules

| Field                      | Required | Notes |
|----------------------------|----------|-------|
| `schema_version`           | Yes      | Always `1`. Ingestion layer rejects payloads with unknown schema versions. |
| `layout_hint`              | No       | Loose string. Must match a known `layouts.layout_key` if present. If absent, defaults to `null` in storage. Ingestion warns (not errors) if the value does not match any known layout key. Layout binding is not finalised by GPT 2 — a hard FK is set by the editorial team during layout assignment. |
| `blocks`                   | Yes      | Ordered array. May be empty on creation but must be a valid array. |
| Block `id`                 | Yes      | Unique within the document. GPT 2 generates stable opaque IDs (e.g. `b_` + 10-char alphanumeric). Ingestion layer validates uniqueness and rejects duplicates. |
| Block `type`               | Yes      | Must be one of: `"heading"`, `"paragraph"`, `"list"`, `"quote"`, `"image"`, `"callout"`. Any other value causes ingestion failure for that block (with fallback behaviour defined in Section 5). |
| Block `slot`               | No       | Set by GPT 2 as a hint. Validated as part of layout readiness, not at ingestion. May be `null`. |
| Block `order`              | Yes      | Unique positive integer within the document. Ingestion layer re-sequences to 1, 2, 3 … on save, normalising any gaps. |
| Image block `asset_id`     | No       | **Always `null` from GPT 2.** Real asset assignment is done by the editorial team after upload. |
| Image block `image_plan_ref` | No     | String key referencing an entry in the `image_plan` array (see Section 3d). Not a database FK — used only to link the block's image intent to the image plan before assets exist. The editorial team replaces this with `asset_id` during asset assignment. |

---

### 3d. `image_plan` Array

The image plan describes what images the article needs. It is stored alongside the draft and used by the editorial team to brief the visual asset creation or to search the existing asset library. It does **not** contain actual uploaded asset references.

```jsonc
[
  {
    "ref": "img_hero_crm_comparison",
    "purpose": "hero",
    "description": "Side-by-side screenshot comparison of HubSpot and Pipedrive dashboards, cropped to show the deal pipeline view only.",
    "suggested_slot": "intro",
    "aspect_ratio": "16:9",
    "style_note": "Use a clean, minimal screencap without personal data visible.",
    "alt_text_suggestion": "A side-by-side CRM dashboard comparison for SaaS teams",
    "caption_suggestion": "CRM dashboard comparison — HubSpot vs Pipedrive vs Close"
  },
  {
    "ref": "img_pricing_table",
    "purpose": "supporting",
    "description": "Simple visual pricing table comparing HubSpot (free, Starter $15/mo, Pro $90/mo), Pipedrive (Essential $12/mo, Advanced $24/mo), and Close (Starter $29/mo).",
    "suggested_slot": "body",
    "aspect_ratio": "4:3",
    "style_note": "Plain table graphic with brand colours muted — editorial style.",
    "alt_text_suggestion": "CRM pricing comparison table for 2026",
    "caption_suggestion": null
  }
]
```

| Field                  | Required | Notes |
|------------------------|----------|-------|
| `ref`                  | Yes      | Unique string within the image plan. Matches `image_plan_ref` in image blocks within `body_structured`. |
| `purpose`              | Yes      | Enum: `"hero"` \| `"supporting"` \| `"inline"` \| `"thumbnail"`. |
| `description`          | Yes      | Plain text. Specific brief for the image creator or asset search. |
| `suggested_slot`       | No       | Advisory slot hint. Maps to a `layout_slots.slot_key` if a layout has been chosen. |
| `aspect_ratio`         | No       | String, e.g. `"16:9"`, `"4:3"`, `"1:1"`. Advisory for the asset creator. |
| `style_note`           | No       | Plain text. Visual direction note. |
| `alt_text_suggestion`  | No       | Pre-written alt text. The editorial team confirms or replaces this when assigning the real asset. |
| `caption_suggestion`   | No       | Pre-written caption. Same handling as alt text. |

**Schema target:** `article_drafts.image_plan` JSONB column (or equivalent). Stored verbatim. Not resolved to `assets` rows until the editorial team performs asset assignment.

---

## 4. Field-by-Field Schema Mapping

### 4a. GPT 1 → Supabase

| GPT 1 Field | Target Table | Target Column / Notes |
|---|---|---|
| `content_request_id` | `content_requests` | FK validation only — verified at ingestion |
| `brief.topic` | `article_briefs` | `topic` column or `brief_data->>'topic'` |
| `brief.target_audience` | `article_briefs` | `target_audience` / `brief_data` JSONB |
| `brief.content_goal` | `article_briefs` | `content_goal` |
| `brief.search_intent` | `article_briefs` | `search_intent` |
| `brief.primary_keyword` | `article_briefs` | `primary_keyword` |
| `brief.secondary_keywords` | `article_briefs` | `secondary_keywords` (text array or JSONB) |
| `brief.suggested_word_count` | `article_briefs` | `suggested_word_count` |
| `brief.tone` | `article_briefs` | `tone` |
| `brief.competing_urls` | `article_briefs` | `competing_urls` (JSONB array) |
| `brief.key_questions` | `article_briefs` | `key_questions` (JSONB array) |
| `brief.brief_notes` | `article_briefs` | `brief_notes` |
| `sources[*].url` | `sources` | `url` (unique per `content_request_id`) |
| `sources[*].title` | `sources` | `title` |
| `sources[*].domain` | `sources` | `domain` (derived if absent) |
| `sources[*].relevance_score` | `sources` | `relevance_score` |
| `sources[*].source_type` | `sources` | `source_type` |
| `sources[*].excerpt` | `sources` | `excerpt` |
| `sources[*].date_published` | `sources` | `date_published` |
| `sources[*].is_primary` | `sources` | `is_primary` |
| `sources[*].notes` | `sources` | `notes` |
| `claims[*].claim_text` | `claims` | `claim_text` |
| `claims[*].source_url` | `claims` | `source_id` (resolved from `sources.url` → `sources.id`) |
| `claims[*].confidence` | `claims` | `confidence` |
| `claims[*].claim_type` | `claims` | `claim_type` |
| `claims[*].needs_verification` | `claims` | `needs_verification` |
| `handoff.content_type` | `writer_handoffs` | `content_type` |
| `handoff.summary` | `writer_handoffs` | `summary` |
| `handoff.must_include` | `writer_handoffs` | `must_include` (JSONB array) |
| `handoff.must_avoid` | `writer_handoffs` | `must_avoid` (JSONB array) |
| `handoff.preferred_structure` | `writer_handoffs` | `preferred_structure` |
| `handoff.target_length` | `writer_handoffs` | `target_length` |
| `handoff.target_locale` | `writer_handoffs` | `target_locale` |
| `handoff.handoff_notes` | `writer_handoffs` | `handoff_notes` |
| `generated_at` | `article_briefs` | `gpt1_generated_at` or `metadata` JSONB |

**System-generated fields (not from GPT 1):**
| Field | Table | Notes |
|---|---|---|
| `id` (all rows) | all | UUID, Supabase default |
| `content_request_id` | all joined tables | Propagated from payload |
| `created_at` | all | Supabase timestamp |
| `status` | `article_briefs` | Set to `"pending_review"` by ingestion layer |
| `brief_id` | `sources`, `claims` | FK to the newly created `article_briefs.id` |
| `handoff_id` | `writer_handoffs` | FK; references the brief just created |

---

### 4b. GPT 2 → Supabase

| GPT 2 Field | Target Table | Target Column / Notes |
|---|---|---|
| `content_request_id` | `content_requests` | FK validation only |
| `handoff_id` | `writer_handoffs` | FK validation only |
| `article.title` | `article_drafts` | `title` |
| `article.slug` | `article_drafts` | `slug` — must be unique per `site_id` at publish time; uniqueness checked by the editorial team before publishing, not at draft ingestion |
| `article.excerpt` | `article_drafts` | `excerpt` |
| `article.seo_title` | `article_drafts` | `seo_title` |
| `article.seo_description` | `article_drafts` | `seo_description` |
| `article.seo_keywords` | `article_drafts` | `seo_keywords` (text array) |
| `article.target_locale` | `article_drafts` | `target_locale` |
| `article.version_notes` | `article_versions` | `version_notes` on the initial version snapshot |
| `body_structured` | `article_drafts` | `body_structured` (JSONB, verbatim) |
| `body_structured` (snapshot) | `article_versions` | `body_structured` — immutable copy created when the version row is inserted |
| `image_plan` | `article_drafts` | `image_plan` (JSONB, verbatim) |
| `generated_at` | `article_drafts` | `gpt2_generated_at` or `metadata` JSONB |

**System-generated fields (not from GPT 2):**
| Field | Table | Notes |
|---|---|---|
| `id` | `article_drafts`, `article_versions` | UUID, Supabase default |
| `status` | `article_drafts` | Always `"raw"` at ingestion |
| `layout_id` | `article_drafts` | `null` at ingestion — set by editorial team during layout assignment |
| `version_number` | `article_versions` | `1` for the initial ingestion version; auto-incremented subsequently |
| `created_by` | `article_versions` | System service account UUID |
| `created_at`, `updated_at` | both | Supabase timestamps |
| `content_request_id` | `article_drafts` | Propagated from payload |

---

## 5. Ingestion Validation

The ingestion layer (a Supabase Edge Function or server-side handler) must validate both GPT outputs before writing anything to the database. Validation is **all-or-nothing per top-level payload** — if any required field is missing or any FK is invalid, the entire payload is rejected with a structured error. Nothing is partially inserted.

### 5a. GPT 1 Validation Checklist

| Check | Failure behaviour |
|---|---|
| `contract_version` is `1` | Reject with `"unsupported_contract_version"` |
| `agent` is `"gpt1"` | Reject with `"wrong_agent"` |
| `content_request_id` resolves to an existing `content_requests` row | Reject with `"invalid_content_request_id"` |
| `brief.topic` is non-empty string | Reject with `"brief_topic_required"` |
| `brief.primary_keyword` is non-empty string | Reject with `"brief_primary_keyword_required"` |
| `brief.content_goal` is one of the allowed enum values | Reject with `"invalid_content_goal"` |
| `brief.target_locale` from `handoff.target_locale` is a valid BCP 47 string | Reject with `"invalid_locale"` |
| `handoff.content_type` is one of the allowed enum values | Reject with `"invalid_handoff_content_type"` |
| `handoff.summary` is non-empty string | Reject with `"handoff_summary_required"` |
| Each `sources[*].url` is a syntactically valid URL | Reject that source entry; log warning; if all sources fail, treat `sources` as empty array  |
| Each `claims[*].source_url` matches a URL in the `sources` array | Log warning for unresolvable claim; exclude that claim from insertion; do not reject the whole payload |
| No duplicate `sources[*].url` within the payload | Deduplicate silently; log |
| A `content_request_id` already has an `article_briefs` row | Reject with `"brief_already_exists"` — GPT 1 may not overwrite an existing brief without an explicit re-run flag |

### 5b. GPT 2 Validation Checklist

| Check | Failure behaviour |
|---|---|
| `contract_version` is `1` | Reject with `"unsupported_contract_version"` |
| `agent` is `"gpt2"` | Reject with `"wrong_agent"` |
| `content_request_id` resolves to an existing `content_requests` row | Reject with `"invalid_content_request_id"` |
| `handoff_id` resolves to an existing `writer_handoffs` row | Reject with `"invalid_handoff_id"` |
| `handoff_id` is associated with the given `content_request_id` | Reject with `"handoff_request_mismatch"` |
| `article.title` is non-empty string | Reject with `"article_title_required"` |
| `article.slug` is non-empty, lowercase, URL-safe string | Reject with `"invalid_slug"` |
| `article.excerpt` is non-empty string | Reject with `"excerpt_required"` |
| `article.target_locale` is a valid BCP 47 string | Reject with `"invalid_locale"` |
| `body_structured.schema_version` is `1` | Reject with `"unsupported_body_schema_version"` |
| `body_structured.blocks` is a valid array | Reject with `"invalid_blocks_array"` |
| Each block `type` is one of the 6 canonical types | Exclude invalid block; log warning; if the block is the only one in the document, reject the payload with `"empty_body"` |
| Each block `id` is unique within the document | Reject with `"duplicate_block_id"` |
| Each block `order` is a positive integer | Reject with `"invalid_block_order"` |
| Image block `asset_id` is `null` | Warn if non-null — GPT 2 must not reference real assets; strip the value and set to `null` |
| `image_plan[*].ref` is unique within the plan | Deduplicate silently; log |
| `image_plan[*].purpose` is one of the allowed enum values | Log warning; store as-is with `purpose: "other"` fallback |
| `body_structured.layout_hint` matches a known `layouts.layout_key` | Log warning if unknown; store value as-is; do not reject |
| An `article_drafts` row already exists for this `content_request_id` | Reject with `"draft_already_exists"` unless an explicit `"force_new_version": true` flag is present in the payload |

### 5c. Post-Validation Insertion Order

To satisfy all FK constraints, the ingestion layer must insert records in this order:

**GPT 1:**
1. `article_briefs` row
2. `sources` rows (FK: `article_briefs.id`)
3. `claims` rows (FK: `sources.id`, `article_briefs.id`)
4. `writer_handoffs` row (FK: `article_briefs.id`)

**GPT 2:**
1. `article_drafts` row (FK: `content_requests.id`)
2. `article_versions` row (version 1, FK: `article_drafts.id`) — snapshot of the full draft at ingestion time, `status: "raw"`

---

## 6. What Should Not Be in GPT Output

The following fields must **never** appear in a GPT output payload. If they are present, the ingestion layer strips them silently and logs the occurrence.

| Field | Reason |
|---|---|
| Any `id` (UUIDs) for rows to be created | IDs are system-generated. GPT 2 cannot predict or set them. |
| `article_drafts.status` | Status is always `"raw"` at ingestion. The editorial workflow controls transitions. |
| `article_drafts.layout_id` | Layout selection is performed by the editorial team, not GPT 2. |
| `article_versions.version_number` | Auto-assigned by the ingestion layer. |
| `publish_jobs` data of any kind | Publishing is not a GPT responsibility. |
| `assets.id` or any real asset reference | Assets do not exist yet at GPT 2 run time. Image blocks use `image_plan_ref`, not `asset_id`. |
| `approval_log` entries | Approvals are human actions. |

---

## 7. Compatibility Notes

### Human proofreading middleware

The editorial workflow (Phase 2) already defines the state machine. After ingestion:
- `article_drafts.status` starts at `"raw"`
- Editors progress the draft through `"editing"` → `"review"` → `"approved"` before layout assignment and publishing
- GPT 2 output is the **starting point** for editorial work — not the final deliverable

GPT 2 output is explicitly designed to be fully editable at every field. No field from GPT 2 is treated as immutable once it is in the system.

### Version history

Every time an editor saves a meaningful change to a draft, a new `article_versions` row is created. The initial GPT 2 output becomes version 1. All subsequent edits create version 2, 3, etc. The GPT 2 `body_structured` is the version 1 snapshot.

### Layout and preview workflow

`body_structured.layout_hint` from GPT 2 is an advisory input for the editorial team. The hard `layout_id` FK on `article_drafts` is set by the editorial team during the layout assignment step (Phase 3 workflow). Until `layout_id` is set and all blocks have valid `slot` assignments, the draft cannot advance to `layout_approved`.

### Multi-site publishing

Nothing in the GPT 1 or GPT 2 contracts is site-specific. The `content_request_id` already carries the site targeting information (via `content_request_targets`). When the editorial team publishes, the publish job picks up the target site(s) from the content request — GPT output does not encode this.

### Monorepo / frontend architecture

The `body_structured` format GPT 2 produces is the identical format consumed by the `@shelly/rendering` package. Block types, slot names, and `schema_version` must stay in sync. Any new block type added to the canonical schema in Phase 3 must be added to the GPT 2 prompt template at the same time.

---

## 8. Next Implementation Step

After these contracts are approved, the immediate deliverable is the **GPT 1 and GPT 2 ingestion Edge Functions**.

### Priority order

1. **`ingest_gpt1_output` Edge Function**
   - Accepts the GPT 1 JSON payload via POST
   - Runs the Section 5a validation checklist
   - Inserts `article_briefs`, `sources`, `claims`, `writer_handoffs` in the Section 5c order
   - Returns a structured result: `{ success: true, brief_id, handoff_id }` or `{ success: false, error_code, details }`
   - Secured with the Supabase service role key — never exposed to unauthenticated callers

2. **`ingest_gpt2_output` Edge Function**
   - Accepts the GPT 2 JSON payload via POST
   - Runs the Section 5b validation checklist
   - Inserts `article_drafts` and `article_versions` (version 1 snapshot) in the Section 5c order
   - Returns `{ success: true, draft_id, version_id }` or `{ success: false, error_code, details }`
   - Same security model as above

3. **GPT prompt templates** — Updated to produce output conforming exactly to these contracts. The prompts are outside Supabase but must be written in parallel with the Edge Functions so contract compliance can be tested end-to-end.

4. **Admin panel ingestion review panel** — A simple view in the admin UI (Phase 5 admin app) showing the ingestion log for each content request: which GPT ran, when, what was stored, and any validation warnings. Enables operators to catch and correct GPT output problems before editing begins.

Once both Edge Functions are live and tested with sample GPT outputs, the editorial workflow (Phase 2 state machine) can be driven end-to-end from a real content request through GPT 1 → brief review → GPT 2 → draft editing → approval → publish.
