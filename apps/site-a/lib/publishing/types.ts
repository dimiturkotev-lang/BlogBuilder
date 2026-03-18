import type { PublishJobRecord } from '@shelly/publishing'
import type { BlockPayload, PublishedArticlePayload, ResolvedAsset, SlotAssignment, SlotDefinition } from '@shelly/rendering'

export interface SiteATargetContext {
  site_id: string
  site_slug: string
  site_name: string
  site_domain: string
  target_locale: string
}

export interface SiteAArticleIdentity {
  content_request_target_id: string
  article_draft_id: string
  article_version_id: string
  publish_job_id: string
}

export interface SiteASeoMetadata {
  seo_title: string | null
  seo_description: string | null
  seo_keywords: string[]
}

export interface SiteAPublishPayload {
  article: SiteAArticleIdentity
  slug: string
  title: string
  excerpt: string | null
  seo: SiteASeoMetadata
  layout: {
    layout_id: string
    layout_key: string
    layout_name: string
    schema_version: number
    slot_order: string[]
  }
  body_structured: unknown
  structured_blocks: BlockPayload[]
  slot_definitions: SlotDefinition[]
  slot_assignments: Record<string, SlotAssignment[]>
  referenced_assets: ResolvedAsset[]
  target: SiteATargetContext
  canonical_path: string
  canonical_url: string
  publish_timestamp: string
  publish_mode: string
  render_payload: PublishedArticlePayload
}

export interface SiteAPublishLoadedContext {
  job: PublishJobRecord
  payload: SiteAPublishPayload
  validation_issues: SiteAPublishValidationIssue[]
}

export interface SiteAPublishValidationIssue {
  code:
    | 'approved_version_missing'
    | 'final_approval_missing'
    | 'layout_missing'
    | 'layout_not_registered'
    | 'layout_not_enabled_for_site'
    | 'layout_slots_missing'
    | 'required_slot_unassigned'
    | 'required_media_slot_missing_asset'
    | 'slug_invalid'
  message: string
  retryable: boolean
  details?: Record<string, unknown>
}

export interface SiteAPublishedPageRow {
  id: string
  publish_job_id: string
  site_id: string
  slug: string
  canonical_path: string
  canonical_url: string
  payload_hash: string
  published_at: string
}

export interface SiteAPublishSuccess {
  ok: true
  retryable: false
  published_url: string
  published_record_id: string
  payload_hash: string
  idempotency: 'reused' | 'upserted'
}

export interface SiteAPublishFailure {
  ok: false
  retryable: boolean
  error_code: string
  error_message: string
  details?: Record<string, unknown>
}

export type SiteAPublishResult = SiteAPublishSuccess | SiteAPublishFailure
