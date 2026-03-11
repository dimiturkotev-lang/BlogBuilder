/**
 * GPT 2 → Supabase row mapper.
 *
 * Converts a validated Gpt2Payload into plain DB insert objects.
 * No Supabase client dependency — the caller provides the client.
 *
 * Insertion order (FK constraints):
 *   1. article_drafts  (FK: content_requests.id, article_briefs.id, writer_handoffs.id)
 *   2. article_versions version=1 (FK: article_drafts.id) — immutable snapshot
 *
 * Status values set by ingestion (never from GPT 2 output):
 *   article_drafts.draft_status    = 'raw'
 *   article_versions.version_status = 'raw'
 *   article_versions.version_number = 1
 *   article_drafts.layout_id        = null  (set by editor during layout assignment)
 */

import type { Gpt2Payload } from '../types/index.js'

// ─── DB row shape types ────────────────────────────────────────────────────────

export interface ArticleDraftInsert {
  content_request_id: string
  article_brief_id: string | null
  writer_handoff_id: string
  draft_status: 'raw'
  title: string
  slug: string
  excerpt: string
  body_structured: Gpt2Payload['body_structured']
  seo_title: string
  seo_description: string
  seo_keywords: string[]
  featured_image_plan: Gpt2Payload['image_plan'] | null
  metadata: Record<string, unknown>
  current_version_number: 1
  layout_id: null
  /**
   * SHA-256 hex digest of content-meaningful GPT 2 payload fields.
   * Set by the orchestrator after computing `computeGpt2Fingerprint`.
   * NULL on rows ingested before this field was introduced.
   * Used by the idempotency check to detect duplicate retries.
   */
  payload_hash?: string | null
  /**
   * Caller-supplied external run identifier for the GPT 2 generation.
   * Optional. When present, the orchestrator also matches on this value
   * to detect duplicate retries even for non-deterministic AI outputs.
   */
  run_id?: string | null
}

export interface ArticleVersionInsert {
  article_draft_id: string          // supplied by caller after draft INSERT
  version_number: 1
  version_status: 'raw'
  title: string
  slug: string
  excerpt: string
  body_structured: Gpt2Payload['body_structured']
  seo_title: string
  seo_description: string
  seo_keywords: string[]
  featured_image_plan: Gpt2Payload['image_plan'] | null
  metadata: Record<string, unknown>
  version_notes: string
  layout_id: null
  layout_key_snap: string | null
  created_by: null
}

// ─── Mapper ───────────────────────────────────────────────────────────────────

export interface Gpt2MappedRows {
  draft: ArticleDraftInsert
  /**
   * Factory — call with the newly-inserted article_drafts.id.
   * Separating draft and version allows the caller to insert the draft first,
   * capture its UUID, then insert the version with the correct FK.
   */
  buildVersion: (draftId: string) => ArticleVersionInsert
}

/**
 * Map a validated Gpt2Payload to DB insert objects.
 *
 * @param payload   Validated + normalised GPT 2 payload
 * @param briefId   article_briefs.id resolved by the caller (from handoff row)
 */
export function mapGpt2Payload(
  payload: Gpt2Payload,
  briefId: string | null,
): Gpt2MappedRows {
  const { article, body_structured, image_plan } = payload

  // SEO field fallbacks — per contract spec
  const seoTitle = article.seo_title?.trim() || article.title
  const seoDescription = article.seo_description?.trim() || article.excerpt
  const seoKeywords = article.seo_keywords ?? []
  const imagePlanOrNull = image_plan.length > 0 ? image_plan : null

  const gptMetadata: Record<string, unknown> = {
    target_locale: article.target_locale,
    gpt2_generated_at: payload.generated_at,
    contract_version: payload.contract_version,
    handoff_id: payload.handoff_id,
  }

  const draft: ArticleDraftInsert = {
    content_request_id: payload.content_request_id,
    article_brief_id: briefId,
    writer_handoff_id: payload.handoff_id,
    draft_status: 'raw',
    title: article.title,
    slug: article.slug,
    excerpt: article.excerpt,
    body_structured,
    seo_title: seoTitle,
    seo_description: seoDescription,
    seo_keywords: seoKeywords,
    featured_image_plan: imagePlanOrNull,
    metadata: gptMetadata,
    current_version_number: 1,
    layout_id: null,
  }

  const buildVersion = (draftId: string): ArticleVersionInsert => ({
    article_draft_id: draftId,
    version_number: 1,
    version_status: 'raw',
    title: article.title,
    slug: article.slug,
    excerpt: article.excerpt,
    body_structured,                       // immutable snapshot — never mutated
    seo_title: seoTitle,
    seo_description: seoDescription,
    seo_keywords: seoKeywords,
    featured_image_plan: imagePlanOrNull,
    metadata: gptMetadata,
    version_notes: article.version_notes ?? 'Initial GPT 2 draft. Awaiting editorial review.',
    layout_id: null,
    layout_key_snap: body_structured.layout_hint ?? null,
    created_by: null,
  })

  return { draft, buildVersion }
}
