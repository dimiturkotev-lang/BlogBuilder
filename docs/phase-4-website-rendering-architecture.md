# Phase 4 — Website Rendering Architecture and Rendering Contract

## Context

Phases 1–3 established the full content pipeline:
- Phase 1: Core schema (drafts, versions, assets, sites, publish jobs)
- Phase 2: Editorial workflow, approvals, status transitions
- Phase 3: Canonical block schema, 10 predefined layouts, slot assignments,
  readiness validation, and the preview/rendering payload assembler

This document defines how approved, published articles are consumed and
rendered on the MVP websites. It establishes the frontend architecture,
the live rendering contract (extending Phase 3's preview contract), the
published article lookup strategy, and the minimum modules needed.

**In scope:**
- Architecture for 2 MVP websites, designed to scale to 5–10
- Shared rendering contract and module structure
- Published article lookup
- Site-specific branding boundaries
- Minimum rendering modules

**Out of scope:**
- Publishing automation (Phase 5)
- Admin panel frontend (Phase 5)
- CMS push / webhook delivery adapters
- Pixel-perfect design implementation
- Localization beyond the architecture note in Section 10

---

## 1. Recommended Architecture: Monorepo with Shared Rendering Package

### Decision

**Monorepo — pnpm workspaces with a shared `@shelly/rendering` package and
separate Next.js apps per site.**

### Structure

```
BlogBuilder/
├── packages/
│   └── rendering/          # @shelly/rendering
│       ├── src/
│       │   ├── types/      # TypeScript types for the rendering contract
│       │   ├── blocks/     # Block renderer components (one per block type)
│       │   ├── slots/      # Slot container renderer
│       │   ├── layouts/    # Layout components (one per layout_key)
│       │   ├── media/      # Asset/image renderer
│       │   ├── seo/        # Head metadata mapper
│       │   └── index.ts    # Barrel export
│       ├── package.json    # name: "@shelly/rendering"
│       └── tsconfig.json
│
├── apps/
│   ├── site-a/             # Next.js app — Website A
│   │   ├── app/
│   │   │   ├── layout.tsx          # Site-A root layout (nav, footer, fonts)
│   │   │   ├── articles/
│   │   │   │   └── [slug]/
│   │   │   │       └── page.tsx    # Article page loader
│   │   │   └── not-found.tsx
│   │   ├── lib/
│   │   │   ├── api.ts              # Published article fetch (site-A domain)
│   │   │   └── site-config.ts      # Site-A branding tokens
│   │   ├── styles/
│   │   │   └── globals.css         # Site-A theme variables
│   │   └── package.json
│   │
│   ├── site-b/             # Next.js app — Website B (same structure, different branding)
│   │   └── ...
│   │
│   └── admin/              # Admin panel — Phase 5; placeholder only in Phase 4
│       └── package.json
│
├── pnpm-workspace.yaml
├── turbo.json              # Turborepo pipeline config (optional but recommended)
└── tsconfig.base.json
```

### Why this approach

| Factor | Rationale |
|---|---|
| **One repo, shared types** | The rendering contract TypeScript types live in `@shelly/rendering`. Any change to the contract (e.g. new block type) propagates via a type error to all site apps immediately — no API drift. |
| **Independent deployability** | Each site app is its own Next.js deployment (Vercel, Netlify, self-hosted). Sites share code but not runtime. Deploying site-B does not affect site-A. |
| **Site isolation** | Branding, fonts, nav, and layout chrome are strictly inside each site app. `@shelly/rendering` has zero knowledge of any site's visual style. |
| **Scale path** | Adding a third site is `pnpm create next-app apps/site-c` + wrapping `@shelly/rendering` components in site-C's theme. No changes to the shared package. |
| **Not a micro-frontend** | Sites do not share runtime. This is compile-time sharing only (package imports). Simpler, more debuggable, and sufficient for MVP scale. |

### Why Next.js

- **App Router** (Next.js 14+) with React Server Components enables per-page
  data fetching without client-side JavaScript overhead for article pages.
- `generateStaticParams` enables static generation of all published article
  slugs at build time, with `revalidate` for incremental updates.
- Built-in `<Image>` component optimises asset rendering from public URLs.
- `generateMetadata()` supports dynamic SEO head tags per article without
  a separate metadata API.
- Every site app remains independently deployable via a standard Next.js build.

---

## 2. Live Rendering Contract

The Phase 3 preview contract is the foundation. The live website rendering
contract **extends** it with delivery and site context. The core `article`,
`layout`, `slots`, and `slot_definitions` objects are identical — the renderer
reuses the same block and slot logic for both preview and production.

### 2a. What differs from the preview contract

| Field | Preview contract | Live contract |
|---|---|---|
| `is_preview_ready` | Always present; may be false | Always `true` (only published articles are served) |
| `readiness_issues` | May be populated | Always `[]` (published = passed all gates) |
| `version_status` | Any status | `preview_approved` or `ready_to_publish` |
| `slots` | `null` when not ready | Never `null` |
| `assembled_at` | Assembly time | Same semantics; may be the `publish_jobs.completed_at` time |
| `delivery` | Absent | New envelope — see below |
| `site` | Absent | New envelope — see below |

### 2b. Full live rendering contract shape

```jsonc
{
  // ── Core (identical to Phase 3 preview contract) ──────────────────────────
  "schema_version":  1,
  "assembled_at":    "2026-03-10T14:00:00Z",

  "version_id":      "uuid",
  "draft_id":        "uuid",
  "version_number":  2,
  "version_status":  "preview_approved",

  "is_preview_ready": true,
  "readiness_status": "ready",
  "readiness_issues": [],

  "article":          { /* identical to Phase 3 — see Section 2c */ },
  "layout":           { /* identical to Phase 3 */ },
  "slot_definitions": [ /* identical to Phase 3 */ ],
  "slots":            { /* identical to Phase 3 — never null */ },

  // ── Delivery context (new in Phase 4) ────────────────────────────────────
  // Added by the publishing adapter or the website API layer.
  // The core assembler (build_render_payload) does not include this.
  "delivery": {
    "publish_job_id": "uuid",
    "published_at":   "2026-03-10T14:05:00Z",    // publish_jobs.completed_at
    "canonical_url":  "https://site-a.com/articles/how-to-choose-right-crm-2026",
    "publish_mode":   "static"                    // "static" | "dynamic"
  },

  // ── Site context (new in Phase 4) ─────────────────────────────────────────
  // Tells the renderer which site this payload belongs to.
  // Site-specific rendering decisions (branding, locale) are made by the
  // site app using site.default_locale and its own theme config; they are
  // not encoded in this payload.
  "site": {
    "site_id":        "uuid",
    "site_slug":      "site-a",
    "name":           "Shelly — Site A",
    "domain":         "site-a.com",
    "default_locale": "en"
  }
}
```

### 2c. `article` envelope — unchanged

All fields are identical to Phase 3. The live rendering contract does not
add or change article-level fields. The published slug is the URL path segment.

```ts
article: {
  title:           string
  slug:            string   // used as URL path segment
  excerpt:         string | null
  seo_title:       string | null
  seo_description: string | null
  seo_keywords:    string[]
  version_notes:   string | null   // admin annotation; not rendered on site
}
```

`version_notes` must never be rendered in website HTML output.

### 2d. `asset.public_url` in the live contract

The Phase 3 assembler (`build_render_payload`) does not compute `public_url`
from `storage_bucket` + `storage_path` — it returns storage fields only.
For the live contract, `public_url` must be resolved before the payload is
served to the website. Two implementation options:

**Option A (recommended for MVP):** The website's `api.ts` fetch function
resolves `public_url` client-side using the Supabase Storage helper after
fetching the payload:

```ts
// lib/api.ts (inside each site app)
import { createClient } from '@supabase/supabase-js'

function resolvePublicUrl(bucket: string, path: string): string {
  const { data } = supabase.storage.from(bucket).getPublicUrl(path)
  return data.publicUrl
}

function enrichAsset(asset: RawAsset): ResolvedAsset {
  return {
    ...asset,
    public_url: resolvePublicUrl(asset.storage_bucket, asset.storage_path)
  }
}
```

This is a synchronous URL computation (no network call) — Supabase Storage
`getPublicUrl` constructs the URL locally from the bucket + path.

**Option B (future):** A Supabase Edge Function wrapping `build_render_payload`
enriches the payload with `public_url` server-side before returning it to
the website. Preferred when the website fetches the payload via a dedicated
API gateway rather than direct Supabase access.

For Phase 4, **Option A** is used. The media renderer in `@shelly/rendering`
expects `asset.public_url` to be present and never constructs URLs itself.

---

## 3. Published Article Lookup Strategy

### 3a. Input

Every article page request arrives with two pieces of context:
- **Site identity** — derived from the request's `Host` header (the domain)
- **Slug** — the URL path segment, e.g. `/articles/how-to-choose-right-crm-2026`

### 3b. Lookup query

The website API layer runs:

```sql
-- Get the most recently completed publish job for this site + slug
SELECT
  pj.id                    AS publish_job_id,
  pj.payload_snapshot,
  pj.published_url,
  pj.completed_at          AS published_at,
  pj.publish_mode,
  s.id                     AS site_id,
  s.slug                   AS site_slug,
  s.name                   AS site_name,
  s.domain,
  s.default_locale,
  av.slug                  AS article_slug,
  av.version_number
FROM publish_jobs pj
JOIN article_versions av
  ON av.id = pj.article_version_id
JOIN content_request_targets crt
  ON crt.id = pj.content_request_target_id
JOIN sites s
  ON s.id = crt.site_id
WHERE s.domain    = :domain          -- from Host header
  AND av.slug     = :slug            -- from URL path
  AND pj.job_status = 'completed'
ORDER BY pj.completed_at DESC
LIMIT 1;
```

If `payload_snapshot` is populated on the `publish_jobs` row, it is returned
directly. If `payload_snapshot` is null (job completed but snapshot was not
stored), the website calls `build_render_payload(pj.article_version_id)` to
reconstruct it on the fly.

**Recommendation:** Always persist `payload_snapshot` on `publish_jobs` at
publish time. This makes website serving independent of the admin database
state — a draft can be updated or unpublished after the fact without affecting
the published article's payload.

### 3c. Site identity from domain

The website app does not hardcode its own `site_id`. Its domain is the identity.

```ts
// apps/site-a/lib/api.ts
const SITE_DOMAIN = process.env.NEXT_PUBLIC_SITE_DOMAIN // 'site-a.com'

export async function getPublishedArticle(slug: string): Promise<LiveRenderPayload | null> {
  const { data, error } = await supabase
    .rpc('get_published_article', { p_domain: SITE_DOMAIN, p_slug: slug })
  if (error || !data) return null
  return enrichPayloadAssets(data)   // resolves public_url for all assets
}
```

### 3d. Not-found and unpublished handling

| Situation | Website response |
|---|---|
| No completed `publish_jobs` row found | `notFound()` → 404 page |
| `publish_jobs` row found, `payload_snapshot` is null, `build_render_payload` returns not-found error | `notFound()` → 404 page |
| Site domain does not match any `sites.domain` | `notFound()` → 404 page |
| `sites.status != 'active'` | 503 or redirect, configured at infra level |

### 3e. Future: Supabase Edge Function wrapper

For Phase 5+, wrap the lookup in a Supabase Edge Function
`get_published_article(p_domain, p_slug)` that:
1. Runs the lookup query
2. Calls `build_render_payload` if `payload_snapshot` is null
3. Resolves all `public_url` fields
4. Injects `delivery` and `site` envelopes
5. Returns the complete `LiveRenderPayload`

This makes the website app's fetch a single RPC call with no secondary logic.

---

## 4. Rendering Module Breakdown

All modules in `packages/rendering/src/`. They are React components (for use
in Next.js) but have no site-specific state, no direct API calls, and no CSS
variables from any site theme. They receive rendered data as props only.

---

### Module 1 — `types/` — Rendering Contract Types

**File:** `src/types/index.ts`

Canonical TypeScript definitions for the rendering contract. Used in all
downstream modules and in the site apps' fetch functions.

```ts
// Core types (subset shown for illustration)

export type BlockType = 'heading' | 'paragraph' | 'list' | 'quote' | 'image' | 'callout'

export interface ResolvedAsset {
  asset_id: string
  storage_bucket: string
  storage_path: string
  public_url: string       // resolved before the payload reaches the renderer
  alt_text: string | null
  caption: string | null
  attribution: string | null
  mime_type: string
  width_px: number | null
  height_px: number | null
  file_size_bytes: number | null
}

export interface BlockPayload {
  id: string
  type: BlockType
  slot: string
  order: number
  data: Record<string, unknown>   // typed per block in block renderer modules
}

export interface SlotAssignment {
  assignment_id: string
  assignment_type: 'block_ref' | 'asset_ref' | 'text_override'
  display_order: number
  block: BlockPayload | null
  asset: ResolvedAsset | null
  text_override: string | null
  assignment_data: Record<string, unknown>
}

export interface SlotDefinition {
  slot_key: string
  slot_name: string
  slot_type: 'content' | 'media' | 'mixed'
  is_required: boolean
  display_order: number
  slot_config: Record<string, unknown>
}

export interface LayoutPayload {
  layout_id: string
  layout_key: string
  name: string
  schema_version: number
  slot_order: string[]
}

export interface ArticleMetadata {
  title: string
  slug: string
  excerpt: string | null
  seo_title: string | null
  seo_description: string | null
  seo_keywords: string[]
  version_notes: string | null   // never rendered on website
}

export interface DeliveryContext {
  publish_job_id: string
  published_at: string
  canonical_url: string
  publish_mode: string
}

export interface SiteContext {
  site_id: string
  site_slug: string
  name: string
  domain: string
  default_locale: string
}

export interface LiveRenderPayload {
  schema_version: number
  assembled_at: string
  version_id: string
  draft_id: string
  version_number: number
  version_status: string
  is_preview_ready: true
  readiness_status: 'ready'
  readiness_issues: []
  article: ArticleMetadata
  layout: LayoutPayload
  slot_definitions: SlotDefinition[]
  slots: Record<string, SlotAssignment[]>
  delivery: DeliveryContext
  site: SiteContext
}
```

---

### Module 2 — `seo/` — Head Metadata Mapper

**File:** `src/seo/mapArticleMeta.ts`

Pure function. Takes `ArticleMetadata`, `DeliveryContext`, and `SiteContext`.
Returns a `Metadata` object shaped for Next.js `generateMetadata()`.

```ts
import type { Metadata } from 'next'
import type { ArticleMetadata, DeliveryContext, SiteContext } from '../types'

export function mapArticleMeta(
  article: ArticleMetadata,
  delivery: DeliveryContext,
  site: SiteContext
): Metadata {
  const title = article.seo_title ?? article.title
  const description = article.seo_description ?? article.excerpt ?? undefined

  return {
    title,
    description,
    keywords: article.seo_keywords,
    alternates: {
      canonical: delivery.canonical_url
    },
    openGraph: {
      title,
      description,
      url: delivery.canonical_url,
      siteName: site.name,
      type: 'article',
      publishedTime: delivery.published_at
    }
  }
}
```

Used in each site app's `[slug]/page.tsx`:
```ts
export async function generateMetadata({ params }): Promise<Metadata> {
  const payload = await getPublishedArticle(params.slug)
  if (!payload) return {}
  return mapArticleMeta(payload.article, payload.delivery, payload.site)
}
```

---

### Module 3 — `media/` — Asset / Image Renderer

**File:** `src/media/AssetImage.tsx`

Wraps Next.js `<Image>` with the resolved asset object. Handles missing assets
gracefully. Never constructs its own public URL.

```tsx
import Image from 'next/image'
import type { ResolvedAsset } from '../types'

interface Props {
  asset: ResolvedAsset | null
  widthHint?: 'full' | 'half' | 'inline'
  className?: string
}

export function AssetImage({ asset, widthHint = 'full', className }: Props) {
  if (!asset || !asset.public_url) {
    // Missing asset: render nothing. Readiness gate should have caught this,
    // but the renderer must not hard-fail production pages.
    return null
  }

  return (
    <figure className={className}>
      <Image
        src={asset.public_url}
        alt={asset.alt_text ?? ''}
        width={asset.width_px ?? 1200}
        height={asset.height_px ?? 630}
        sizes={widthHint === 'full' ? '100vw' : '(max-width: 768px) 100vw, 50vw'}
      />
      {asset.caption && <figcaption>{asset.caption}</figcaption>}
      {asset.attribution && <small>{asset.attribution}</small>}
    </figure>
  )
}
```

---

### Module 4 — `blocks/` — Block Renderers

One React component per block type. Each receives the strongly-typed `data`
object for its block type plus the resolved `asset` if applicable.

**Files:**
```
src/blocks/
  HeadingBlock.tsx      // data: { level, text, anchor }
  ParagraphBlock.tsx    // data: { html }
  ListBlock.tsx         // data: { style, items: [{ id, html }] }
  QuoteBlock.tsx        // data: { html, attribution, source_url }
  ImageBlock.tsx        // data: { asset_id, alt_text, caption, width_hint, link_url }
                        //        + resolved asset from assignment.asset
  CalloutBlock.tsx      // data: { variant, heading, html }
  index.ts              // barrel + BLOCK_RENDERERS map
```

**Block renderer map (the dispatch table):**

```ts
// src/blocks/index.ts
import { HeadingBlock } from './HeadingBlock'
import { ParagraphBlock } from './ParagraphBlock'
import { ListBlock } from './ListBlock'
import { QuoteBlock } from './QuoteBlock'
import { ImageBlock } from './ImageBlock'
import { CalloutBlock } from './CalloutBlock'
import type { BlockType } from '../types'
import type { ComponentType } from 'react'

export const BLOCK_RENDERERS: Record<BlockType, ComponentType<any>> = {
  heading:   HeadingBlock,
  paragraph: ParagraphBlock,
  list:      ListBlock,
  quote:     QuoteBlock,
  image:     ImageBlock,
  callout:   CalloutBlock
}
```

Block renderers must:
- Render valid, semantic HTML (e.g. `<h2>`, `<p>`, `<ul>`, `<blockquote>`)
- Apply no colour/font/spacing CSS — only structural classes or `data-*` attributes
- Accept a `className` prop for site-app style injection

Block renderers must never:
- Fetch data
- Access site context
- Apply site-specific styles directly

---

### Module 5 — `slots/` — Slot Renderer

**File:** `src/slots/SlotRenderer.tsx`

Renders one slot's ordered array of `SlotAssignment` objects. Dispatches each
assignment to the correct block renderer or asset renderer.

```tsx
import { BLOCK_RENDERERS } from '../blocks'
import { AssetImage } from '../media/AssetImage'
import type { SlotAssignment } from '../types'

interface Props {
  slotKey: string
  assignments: SlotAssignment[]
  className?: string
}

export function SlotRenderer({ slotKey, assignments, className }: Props) {
  if (!assignments?.length) return null

  return (
    <div data-slot={slotKey} className={className}>
      {assignments.map((assignment) => {
        const key = assignment.assignment_id

        if (assignment.assignment_type === 'text_override') {
          return (
            <div
              key={key}
              data-assignment-type="text_override"
              dangerouslySetInnerHTML={{ __html: assignment.text_override ?? '' }}
            />
          )
        }

        if (assignment.assignment_type === 'asset_ref') {
          return (
            <AssetImage key={key} asset={assignment.asset} />
          )
        }

        // block_ref: dispatch to block renderer
        const block = assignment.block
        if (!block) return null

        const BlockComponent = BLOCK_RENDERERS[block.type]
        if (!BlockComponent) return null

        return (
          <BlockComponent
            key={key}
            data={block.data}
            asset={assignment.asset}
          />
        )
      })}
    </div>
  )
}
```

---

### Module 6 — `layouts/` — Layout Resolver and Layout Components

**Layout resolver:** maps `layout_key` string → layout component.

**File:** `src/layouts/index.ts`

```ts
import { StandardArticleLayout } from './StandardArticleLayout'
import { HowToGuideLayout } from './HowToGuideLayout'
// ... one per layout_key

export const LAYOUT_COMPONENTS: Record<string, ComponentType<LayoutProps>> = {
  standard_article:     StandardArticleLayout,
  how_to_guide:         HowToGuideLayout,
  comparison:           ComparisonLayout,
  listicle:             ListicleLayout,
  faq_explainer:        FaqExplainerLayout,
  opinion_editorial:    OpinionEditorialLayout,
  case_study:           CaseStudyLayout,
  product_spotlight:    ProductSpotlightLayout,
  trend_news_summary:   TrendNewsSummaryLayout,
  pillar_page:          PillarPageLayout
}

export function resolveLayout(layoutKey: string): ComponentType<LayoutProps> {
  return LAYOUT_COMPONENTS[layoutKey] ?? StandardArticleLayout  // fallback
}
```

**Layout component contract:**

Each layout component receives the full `LiveRenderPayload` and is responsible
for:
1. Reading `slot_order` from `payload.layout.slot_order`
2. Rendering each slot using `<SlotRenderer>` in the correct sequence
3. Applying structural HTML semantics (e.g. `<article>`, `<header>`, `<main>`,
   `<section>`) appropriate for its layout type
4. Accepting and forwarding `className` for site-level styling

Each layout component must not:
- Apply colour, font, or spacing styles
- Fetch data
- Render navigation or site chrome

**Example — `StandardArticleLayout`:**

```tsx
// src/layouts/StandardArticleLayout.tsx
import { SlotRenderer } from '../slots/SlotRenderer'
import type { LiveRenderPayload } from '../types'

interface LayoutProps {
  payload: LiveRenderPayload
}

export function StandardArticleLayout({ payload }: LayoutProps) {
  const { slots, layout } = payload

  return (
    <article data-layout={layout.layout_key}>
      {slots.hero_image && (
        <header>
          <SlotRenderer slotKey="hero_image" assignments={slots.hero_image} />
        </header>
      )}
      <div data-region="content">
        <SlotRenderer slotKey="intro"       assignments={slots.intro ?? []} />
        <SlotRenderer slotKey="body"        assignments={slots.body ?? []} />
        <SlotRenderer slotKey="conclusion"  assignments={slots.conclusion ?? []} />
      </div>
    </article>
  )
}
```

**For Phase 4 MVP:** only `standard_article` needs a fully implemented layout
component. The other 9 can be stubs that render all slots sequentially in
`slot_order` order using a generic loop — the generic fallback component is
sufficient until each layout gets its specific structural treatment.

---

### Module 7 — Article Page Loader (in each site app)

This is **not** in `@shelly/rendering`. It lives in each site app's `app/`
directory. It is the integration point between the site app and the shared
rendering package.

**File:** `apps/site-a/app/articles/[slug]/page.tsx`

```tsx
import { notFound } from 'next/navigation'
import { resolveLayout } from '@shelly/rendering/layouts'
import { mapArticleMeta } from '@shelly/rendering/seo'
import { getPublishedArticle } from '../../../lib/api'
import type { Metadata } from 'next'

interface Props {
  params: { slug: string }
}

// Static generation: pre-render all published slugs at build time
export async function generateStaticParams() {
  const slugs = await getAllPublishedSlugs()   // lib/api.ts
  return slugs.map((slug) => ({ slug }))
}

// Revalidate every 60 seconds for near-real-time updates (ISR)
export const revalidate = 60

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const payload = await getPublishedArticle(params.slug)
  if (!payload) return {}
  return mapArticleMeta(payload.article, payload.delivery, payload.site)
}

export default async function ArticlePage({ params }: Props) {
  const payload = await getPublishedArticle(params.slug)
  if (!payload) notFound()

  const LayoutComponent = resolveLayout(payload.layout.layout_key)

  return (
    // Site-A applies its own wrapper class for theme tokens
    <div className="site-a-article-wrapper">
      <LayoutComponent payload={payload} />
    </div>
  )
}
```

---

## 5. Shared vs Site-Specific Responsibilities

### `@shelly/rendering` (shared — pure rendering logic)

| Responsibility | Module |
|---|---|
| Rendering contract TypeScript types | `types/` |
| SEO head metadata mapping | `seo/mapArticleMeta` |
| Block rendering (all 6 block types) | `blocks/` |
| Slot assembly rendering | `slots/SlotRenderer` |
| Layout component per layout_key | `layouts/` |
| Asset/image rendering | `media/AssetImage` |
| Layout resolver (key → component) | `layouts/index.ts` |

### Each site app (site-specific)

| Responsibility | Where |
|---|---|
| Published article fetch function | `lib/api.ts` |
| Site config (domain, branding tokens) | `lib/site-config.ts` + env vars |
| Theme CSS variables (colours, fonts, spacing) | `styles/globals.css` |
| Root layout (nav, footer, cookie banner, analytics) | `app/layout.tsx` |
| Not-found page | `app/not-found.tsx` |
| Article page loader (data fetch + layout dispatch) | `app/articles/[slug]/page.tsx` |
| ISR/SSG slug generation | `lib/api.ts` → `getAllPublishedSlugs()` |
| Environment variables | `.env.local` |

### Boundary rule

> **`@shelly/rendering` receives data and returns markup. It has no knowledge
> of any site, no API access, and no CSS variables.** Every styling decision
> that varies between sites is applied by the site app wrapping the shared
> components with its own `className` props or CSS custom properties.

---

## 6. Site-Specific Branding

Each site app's `styles/globals.css` defines CSS custom properties that the
block and layout components reference via structural classes:

```css
/* apps/site-a/styles/globals.css */
:root {
  --font-body: 'Inter', sans-serif;
  --font-heading: 'Poppins', sans-serif;
  --color-primary: #1a56db;
  --color-text: #111827;
  --color-muted: #6b7280;
  --color-bg: #ffffff;
  --max-content-width: 720px;
}
```

Block components use only structural/semantic class names (e.g.
`data-block-type="heading"` or `className="block-heading"`), never inline
styles or hardcoded colours. Site-A applies its theme by targeting these
selector hooks in its CSS.

Site-B overrides the same custom properties with different values without
touching `@shelly/rendering` at all.

---

## 7. Routing Strategy

Each site app uses the Next.js App Router with the following route structure:

```
app/
  layout.tsx               → /           (site chrome: nav + footer)
  page.tsx                 → /           (site home; managed separately from articles)
  articles/
    [slug]/
      page.tsx             → /articles/{slug}
  not-found.tsx            → any unmatched route
```

**Slug uniqueness is per-site.** Two different sites may publish articles with
the same slug — the domain is the first dimension of the lookup (Section 3b).

**URL structure note:** The `/articles/` path prefix is Site-A's convention.
Site-B could use `/blog/[slug]` — the shared rendering layer is agnostic to
URL structure. The `delivery.canonical_url` in the payload always reflects the
actual production URL, and `article.slug` is just the path segment.

**Static generation with ISR:**
- `generateStaticParams` pre-renders all published slugs at build time.
- `revalidate = 60` triggers Incremental Static Regeneration every 60 seconds
  so newly published articles become available without a full redeploy.
- During the revalidation window, the previous page version is served.
- A full redeploy (triggered by publish webhook in Phase 5) forces immediate
  regeneration for newly published articles.

---

## 8. Fallback and Error Handling

| Scenario | Behaviour |
|---|---|
| Slug not found | `notFound()` → site-specific 404 page |
| `payload.slots` is null (should not reach live site) | Treated as not-found; 404 |
| Asset `public_url` is empty | `<AssetImage>` returns `null`; page renders without image |
| Unknown `layout_key` in payload | `resolveLayout` falls back to `StandardArticleLayout` |
| Unknown `block.type` in payload | `BlockComponent` resolves to `undefined`; that block is skipped |
| Supabase API timeout during `getPublishedArticle` | Next.js error boundary → 500 with retry on next request |
| `payload_snapshot` null on `publish_jobs` row | Website calls `build_render_payload` as fallback (see Section 3b) |

The cardinal rule: **a rendering failure for one article must never cause the
website to go offline.** Block-level and slot-level rendering is wrapped in
error boundaries so a single malformed block does not crash the article page.

---

## 9. Minimum Backend / API Contract Needed from the Content System

The following backend items must exist before the website rendering layer can
be built. None require new schema changes — they use existing tables.

| # | Item | What's needed | Status |
|---|---|---|---|
| 1 | `get_published_article(p_domain, p_slug)` | Supabase Edge Function or DB function wrapping the lookup query from Section 3b. Returns `LiveRenderPayload` or null. | To build in Phase 4 |
| 2 | `get_all_published_slugs(p_domain)` | Query returning `[{ slug }]` for all completed `publish_jobs` for a given site domain. Used by `generateStaticParams`. | To build in Phase 4 |
| 3 | `sites.site_config` JSONB column | Optional brand config stored per-site in the DB (logo URL, nav items, social links). Makes sites table-driven. Sites can be onboarded without a code deploy. | Schema addition — Phase 4 |
| 4 | `publish_jobs.payload_snapshot` populated | The publish job must store the assembled payload at job completion time. Currently nullable — must be required for the website-serves-snapshot approach to work reliably. | Phase 5 publishing automation |
| 5 | `NEXT_PUBLIC_SUPABASE_URL` + anon key per site | Each site app needs environment variables for its own Supabase endpoint. Until CDN serving is in place, the website reads directly from Supabase (Row Level Security is the access gate). | Config — per deployment |

---

## 10. Locale Compatibility Note

The schema already includes `sites.default_locale`. The rendering architecture
is locale-compatible from day 1:

- `site.default_locale` is included in the live rendering contract (Section 2b)
- The article's `slug` and content already live inside the payload — adding a
  locale-prefixed URL (`/en/articles/{slug}`) is a routing-layer concern in
  the site app, not a contract change
- Multi-locale articles would be separate `article_drafts` rows (one per
  locale), sharing the same `content_request_id` — no rendering contract
  changes needed
- Next.js i18n routing (`next.config.js` `i18n` config) can be added to each
  site app independently without changes to `@shelly/rendering`

---

## 11. Phase 5 Starting Point

Phase 5 begins with four parallel tracks, in priority order:

1. **Publishing automation** — the backend pipeline that transitions
   `ready_to_publish` → `publish_jobs` → `job_status = 'completed'` +
   `payload_snapshot` stored. Until this exists, articles cannot reach the
   lookup query in Section 3b.

2. **`get_published_article` Edge Function** — the API wrapper that the site
   apps' `lib/api.ts` calls. This is the contract boundary between the content
   system and the website renderer.

3. **`@shelly/rendering` package scaffold** — `pnpm-workspace.yaml`, base
   `tsconfig`, the `types/` module, and `AssetImage` are the first concrete
   deliverables. These unblock all downstream rendering work.

4. **Admin panel frontend** (site app `apps/admin`) — consumes the same Supabase
   RPCs already built (Phases 1–3). The Phase 3 admin workflow spec defines its
   panels. Can be built in parallel with the website rendering layer.

The architectural invariant that must be preserved across all Phase 5 work:
> **The rendering contract is the only interface between the content system
> and the website rendering layer.** The websites never query `article_drafts`,
> `article_versions`, or any other editorial table directly. They receive a
> complete, resolved payload and render it.
