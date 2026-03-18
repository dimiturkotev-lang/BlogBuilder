/**
 * @shelly/rendering — Canonical TypeScript types for the Shelly
 * published-content rendering contract.
 *
 * These types are the single source of truth shared across:
 *   - All website apps (apps/site-a, apps/site-b, ...)
 *   - Future block/slot/layout renderer components in this package
 *   - Admin panel preview (apps/admin), which shares the same payload shape
 *
 * The contract mirrors the payload returned by:
 *   - DB function  get_published_article_raw()   (website read layer)
 *   - DB function  build_render_payload()         (admin preview, same shape)
 *   - Edge Function get_published_article         (future — wraps the DB fn)
 *
 * Versioning:
 *   payload.schema_version increments only on breaking contract changes.
 *   Additive fields are non-breaking and do not require a version bump.
 *
 * Phase 4 scope:
 *   This file contains types only. React components (block renderers,
 *   slot renderer, layout components, SEO mapper) will be added in the
 *   next rendering phase once the data flow is validated end-to-end.
 */

// ─── Block types ──────────────────────────────────────────────────────────────

export type BlockType =
  | 'heading'
  | 'paragraph'
  | 'list'
  | 'quote'
  | 'image'
  | 'callout'

// heading block
export interface HeadingBlockData {
  level:  2 | 3 | 4
  text:   string
  anchor: string | null
}

// paragraph block — content is pre-sanitised HTML
export interface ParagraphBlockData {
  html: string
}

// list block
export type ListStyle = 'unordered' | 'ordered'
export interface ListItem {
  id:   string   // li_<8chars>
  html: string
}
export interface ListBlockData {
  style: ListStyle
  items: ListItem[]
}

// quote block
export interface QuoteBlockData {
  html:        string
  attribution: string | null
  source_url:  string | null
}

// image block — asset field is separately resolved and set at top-level
export interface ImageBlockData {
  asset_id:   string | null   // UUID; null if not yet assigned (should not reach live site)
  alt_text:   string | null   // may override asset.alt_text
  caption:    string | null   // may override asset.caption
  image_plan: string | null   // editorial planning note; NOT rendered on site
  width_hint: 'full' | 'half' | 'inline' | null
  link_url:   string | null
}

// callout block
export type CalloutVariant = 'tip' | 'warning' | 'key_fact' | 'note' | 'info'
export interface CalloutBlockData {
  variant: CalloutVariant
  heading: string | null
  html:    string
}

// Union discriminated by type field
export interface BlockPayload {
  id:    string        // stable b_<10chars> ID
  type:  BlockType
  slot:  string        // slot_key this block is assigned to
  order: number
  data:
    | HeadingBlockData
    | ParagraphBlockData
    | ListBlockData
    | QuoteBlockData
    | ImageBlockData
    | CalloutBlockData
}

// ─── Asset ────────────────────────────────────────────────────────────────────

/**
 * Resolved asset object included in slot assignments.
 * public_url is computed by the API layer (Edge Function / lib/api.ts)
 * from storage_bucket + storage_path via Supabase Storage getPublicUrl().
 * storage_bucket and storage_path are never included in this public type —
 * they are internal infrastructure fields.
 */
export interface ResolvedAsset {
  asset_id:    string
  public_url:  string
  alt_text:    string | null
  caption:     string | null
  attribution: string | null
  mime_type:   string
  width_px:    number | null
  height_px:   number | null
}

// ─── Slot assignment ──────────────────────────────────────────────────────────

export type AssignmentType = 'block_ref' | 'asset_ref' | 'text_override'

export interface SlotAssignment {
  assignment_id:   string
  assignment_type: AssignmentType
  display_order:   number
  block:           BlockPayload | null   // present for block_ref assignments
  asset:           ResolvedAsset | null  // present for asset_ref and image blocks
  text_override:   string | null         // present for text_override assignments
  assignment_data: Record<string, unknown>
}

// ─── Slot definition ──────────────────────────────────────────────────────────

export type SlotType = 'content' | 'media' | 'mixed'

export interface SlotDefinition {
  slot_key:      string
  slot_name:     string
  slot_type:     SlotType
  is_required:   boolean
  display_order: number
  slot_config:   Record<string, unknown>
}

// ─── Layout ───────────────────────────────────────────────────────────────────

/**
 * layout_key is the renderer's primary template-dispatch value.
 * The layout component map (LAYOUT_COMPONENTS) resolves layout_key → React component.
 * layout_id is excluded from the public payload — layout_key is sufficient.
 */
export interface LayoutPayload {
  layout_key:     string   // e.g. 'standard_article'
  name:           string
  schema_version: number
  slot_order:     string[] // ordered sequence of slot_key values for rendering
}

// ─── Article metadata ─────────────────────────────────────────────────────────

/**
 * Public article metadata fields only.
 * version_notes and internal editorial fields are excluded before the payload
 * leaves the DB/Edge Function layer.
 */
export interface ArticleMetadata {
  title:           string
  slug:            string
  excerpt:         string | null
  seo_title:       string | null
  seo_description: string | null
  seo_keywords:    string[]
}

// ─── Delivery and site context ────────────────────────────────────────────────

export interface DeliveryContext {
  publish_job_id: string
  published_at:   string          // ISO 8601
  canonical_url:  string | null   // null pre-Phase 5 publishing automation
  publish_mode:   string          // 'immediate' | 'scheduled'
}

export interface SiteContext {
  site_id:        string
  site_slug:      string
  name:           string
  domain:         string
  default_locale: string
  target_locale:  string
}

// ─── Listing ──────────────────────────────────────────────────────────────────

/** Lightweight card shape for listing pages. No body content. */
export interface ArticleListingCard {
  slug:            string
  title:           string
  excerpt:         string | null
  seo_title:       string | null
  seo_description: string | null
  seo_keywords:    string[]
  published_at:    string
  canonical_url:   string | null
  layout_key:      string | null
  target_locale:   string
  version_number:  number
}

export interface ArticleListingResult {
  site:     SiteContext
  total:    number
  articles: ArticleListingCard[]
}

// ─── Article page payload contracts ───────────────────────────────────────────

export interface ArticlePagePayloadBase {
  schema_version:  number
  assembled_at:    string

  version_id:      string
  draft_id:        string
  version_number:  number
  version_status:  string

  is_preview_ready:            true
  readiness_status:            'ready'
  readiness_issues:            []
  missing_required_slot_count: number
  invalid_assignment_count:    number
  total_issue_count:           number

  article:          ArticleMetadata
  layout:           LayoutPayload
  slot_definitions: SlotDefinition[]
  slots:            Record<string, SlotAssignment[]>
  site:             SiteContext
}

export interface PreviewContext {
  source: 'admin_final_preview' | 'draft_preview'
  issue_count: number
}

export interface PreviewDeliveryContext extends DeliveryContext {
  publish_mode: 'preview'
}

export interface PreviewArticlePayload extends ArticlePagePayloadBase {
  delivery: PreviewDeliveryContext
  preview: PreviewContext
}

// ─── Published article payload ────────────────────────────────────────────────

/**
 * Full published article payload shape delivered to website article pages.
 * This is the Phase 3 render payload extended with delivery + site envelopes.
 *
 * Produced by:
 *   lib/api.ts getPublishedArticle() → get_published_article_raw() DB function
 *   → payload_snapshot (Phase 5+) or build_render_payload() live assembly
 *   → Edge Function enrichment (Phase 5+) or lib/api.ts enrichment (Phase 4)
 *
 * slots is always an object (never null) for published articles.
 * Readiness was confirmed before publishing.
 */
export interface PublishedArticlePayload extends ArticlePagePayloadBase {
  delivery: DeliveryContext
}

export type ArticlePagePayload = PublishedArticlePayload | PreviewArticlePayload

// ─── Raw DB function return shapes ────────────────────────────────────────────
// Used internally by lib/api.ts to type the raw DB function responses before
// enrichment (asset URL resolution). Not exported to consumers.

/** Raw asset as returned by DB before public_url is computed */
export interface RawAsset {
  asset_id:        string
  storage_bucket:  string
  storage_path:    string
  file_name:       string | null
  alt_text:        string | null
  caption:         string | null
  attribution:     string | null
  mime_type:       string
  width_px:        number | null
  height_px:       number | null
}

/** Not-found response from get_published_article_raw */
export interface RawNotFound {
  found: false
}

/** Found response from get_published_article_raw */
export interface RawFound {
  found:    true
  content:  Record<string, unknown>   // unparsed render payload (pre-enrichment)
  delivery: Omit<DeliveryContext, 'canonical_url'> & { published_url: string | null }
  site:     SiteContext
}

export type RawArticleResponse = RawNotFound | RawFound

// ─── Guard helpers ────────────────────────────────────────────────────────────

export function isRawFound(r: RawArticleResponse): r is RawFound {
  return r.found === true
}

export function isPublishedPayload(
  payload: unknown
): payload is PublishedArticlePayload {
  return (
    typeof payload === 'object' &&
    payload !== null &&
    'version_id' in payload &&
    'slots' in payload &&
    (payload as PublishedArticlePayload).is_preview_ready === true
  )
}

export function isPreviewPayload(
  payload: unknown
): payload is PreviewArticlePayload {
  return (
    typeof payload === 'object' &&
    payload !== null &&
    'preview' in payload &&
    (payload as PreviewArticlePayload).delivery?.publish_mode === 'preview'
  )
}
