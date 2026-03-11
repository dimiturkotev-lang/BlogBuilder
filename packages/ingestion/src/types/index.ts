/**
 * GPT output contract types — Phase 5.
 *
 * These types describe what GPT 1 and GPT 2 produce in their JSON payloads.
 * They are the ingestion layer's view of the world — not the database schema.
 * Column mapping is the responsibility of the mapper modules.
 *
 * Kept in sync with:
 *   docs/phase-5-gpt-output-contracts.md
 *   supabase/functions/_shared/types.ts (Deno mirror — must be updated together)
 */

// ─── Shared enums ─────────────────────────────────────────────────────────────

export type ContentGoal =
  | 'informational'
  | 'commercial'
  | 'transactional'
  | 'navigational'

export type SearchIntent =
  | 'informational'
  | 'commercial'
  | 'transactional'
  | 'navigational'
  | 'comparison'

export type HandoffContentType = 'gpt2' | 'human_writer'

// ─── GPT 1 types ─────────────────────────────────────────────────────────────

export interface Gpt1Brief {
  topic: string
  target_audience: string
  content_goal: ContentGoal
  search_intent?: SearchIntent
  primary_keyword: string
  secondary_keywords?: string[]
  suggested_word_count?: number
  tone?: string
  competing_urls?: string[]
  key_questions?: string[]
  brief_notes?: string
}

export interface Gpt1Source {
  url: string
  title: string
  domain?: string
  relevance_score?: number
  source_type?: 'article' | 'study' | 'product_page' | 'forum' | 'other'
  excerpt?: string
  date_published?: string
  is_primary?: boolean
  notes?: string
}

export interface Gpt1Claim {
  claim_text: string
  source_url: string
  confidence?: 'high' | 'medium' | 'low'
  claim_type?: 'factual' | 'statistical' | 'opinion' | 'expert_quote'
  needs_verification?: boolean
}

export interface Gpt1Handoff {
  content_type: HandoffContentType
  summary: string
  must_include?: string[]
  must_avoid?: string[]
  preferred_structure?: string
  target_length?: number
  target_locale: string
  handoff_notes?: string
}

export interface Gpt1Payload {
  contract_version: number
  agent: 'gpt1'
  content_request_id: string
  generated_at: string
  /**
   * Optional caller-supplied identifier for this specific AI generation run.
   * Used as an additional idempotency signal alongside `payload_hash`.
   * See contracts/gpt1.schema.ts for full documentation.
   */
  run_id?: string
  brief: Gpt1Brief
  sources: Gpt1Source[]
  claims: Gpt1Claim[]
  handoff: Gpt1Handoff
}

// ─── GPT 2 types ─────────────────────────────────────────────────────────────

export type CanonicalBlockType =
  | 'heading'
  | 'paragraph'
  | 'list'
  | 'quote'
  | 'image'
  | 'callout'

export type ImagePurpose = 'hero' | 'supporting' | 'inline' | 'thumbnail'

export interface BodyBlock {
  id: string
  type: CanonicalBlockType
  slot?: string | null
  order: number
  data: Record<string, unknown>
}

export interface BodyStructured {
  schema_version: number
  layout_hint?: string | null
  blocks: BodyBlock[]
}

export interface ImagePlanEntry {
  ref: string
  purpose: ImagePurpose | string
  description: string
  suggested_slot?: string | null
  aspect_ratio?: string | null
  style_note?: string | null
  alt_text_suggestion?: string | null
  caption_suggestion?: string | null
}

export interface Gpt2Article {
  title: string
  slug: string
  excerpt: string
  seo_title?: string
  seo_description?: string
  seo_keywords?: string[]
  target_locale: string
  version_notes?: string
}

export interface Gpt2Payload {
  contract_version: number
  agent: 'gpt2'
  content_request_id: string
  /** Must resolve to an existing writer_handoffs.id row */
  handoff_id: string
  generated_at: string
  /**
   * Optional caller-supplied identifier for this specific AI generation run.
   * Used as an additional idempotency signal alongside `payload_hash`.
   * See contracts/gpt2.schema.ts for full documentation.
   */
  run_id?: string
  article: Gpt2Article
  body_structured: BodyStructured
  image_plan: ImagePlanEntry[]
  /**
   * When true, allows re-ingestion for a content_request_id that already has
   * an article_drafts row. Creates an additional version instead of rejecting.
   */
  force_new_version?: boolean
}
