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

/** One outline section entry (V2 brief contract). */
export interface RecommendedOutlineEntry {
  heading: string
  description: string | null
}

export interface Gpt1Brief {
  // ── Contract V2 fields (primary editorial brief content) ───────────────
  /** 3–6 sentence editorial research narrative. Stored in article_briefs.brief_summary. */
  overview_summary?: string
  /** One-sentence article purpose. Stored in article_briefs.key_takeaways.article_goal. */
  article_goal?: string
  /**
   * Specific editorial hook/framing. Stored in article_briefs.angle.
   * Previously angle was set to content_goal (wrong). Now set to this field.
   */
  editorial_angle?: string
  /** Ordered proposed article sections. Stored in article_briefs.key_takeaways. */
  recommended_outline?: RecommendedOutlineEntry[]
  /** Questions the article must answer. Stored in article_briefs.key_takeaways. */
  key_questions_to_answer?: string[]
  /** Source-backed facts to include. Stored in article_briefs.key_takeaways. */
  important_facts_to_include?: string[]
  /** Topics/claims to handle carefully or exclude. Stored in article_briefs.key_takeaways. */
  cautions_or_unverified_areas?: string[]
  /** Editor-facing source quality synthesis. Stored in article_briefs.key_takeaways. */
  source_summary?: string | null
  /** Editor-facing claim confidence summary. Stored in article_briefs.key_takeaways. */
  claim_verification_summary?: string | null

  // ── V1 fields (preserved for backwards compatibility) ──────────────────
  /** Research seed topic. See overview_summary for the richer editorial summary. */
  topic: string
  target_audience: string
  content_goal: ContentGoal
  search_intent?: SearchIntent
  primary_keyword: string
  secondary_keywords?: string[]
  suggested_word_count?: number
  tone?: string
  competing_urls?: string[]
  /** V1 name for key questions. Prefer key_questions_to_answer in V2. */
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
  /**
   * V2: Concise operational task card for GPT 2 (≤ 100 words).
   * Stored in writer_handoffs.handoff_summary.
   * Must NOT duplicate overview_summary or editorial_angle from the brief.
   * Anti-duplication is enforced by the GPT 1 system prompt and JSON schema.
   */
  writer_brief?: string
  /**
   * V1 field: 2–4 sentence editorial briefing.
   * Prefer writer_brief in V2. Kept for backwards compatibility with V1 payloads.
   */
  summary?: string
  content_type: HandoffContentType
  must_include?: string[]
  must_avoid?: string[]
  preferred_structure?: string
  target_length?: number
  target_locale: string
  /** V2: Image strategy description. Stored in writer_handoffs.image_direction. */
  image_direction?: string | null
  /** V1 field. Prefer image_direction in V2. */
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
  version_notes?: string | null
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
