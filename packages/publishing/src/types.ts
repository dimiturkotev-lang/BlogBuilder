export const PUBLISH_JOB_STATUSES = [
  'queued',
  'processing',
  'published',
  'failed',
  'retry_scheduled',
  'canceled',
] as const

export type PublishJobStatus = (typeof PUBLISH_JOB_STATUSES)[number]

export interface PublishJobRecord {
  id: string
  article_draft_id: string
  article_version_id: string | null
  content_request_target_id: string
  publish_mode: string
  payload_snapshot: Record<string, unknown> | null
  job_status: PublishJobStatus

  attempt_count: number
  max_attempts: number
  last_attempted_at: string | null
  next_retry_at: string | null

  published_url: string | null
  published_at: string | null

  last_error_code: string | null
  last_error_message: string | null

  claimed_by: string | null
  claimed_at: string | null
  claim_expires_at: string | null

  created_at: string
  updated_at: string
}

export type PublishAttemptResult =
  | {
      outcome: 'published'
      status: 'published'
      published_url: string
      published_at: string
      provider_reference?: string | null
      details?: Record<string, unknown>
    }
  | {
      outcome: 'retry_scheduled'
      status: 'retry_scheduled'
      error_code: string
      error_message: string
      next_retry_at: string
      details?: Record<string, unknown>
    }
  | {
      outcome: 'failed'
      status: 'failed'
      error_code: string
      error_message: string
      details?: Record<string, unknown>
    }
  | {
      outcome: 'canceled'
      status: 'canceled'
      reason: string
      details?: Record<string, unknown>
    }

export interface PublisherInput {
  job: PublishJobRecord
  attempt_started_at: string
  correlation_id: string
  siteTarget: PublishJobSiteTarget
  siteRegistration: PublishSiteRegistration | null
  siteCapabilities: PublishSiteCapabilities
}

export type PublisherHandler = (input: PublisherInput) => Promise<PublisherOutput>

export type PublishSiteKey = string

export interface PublishPermalinkContext {
  siteTarget: PublishJobSiteTarget
  job: PublishJobRecord
  slug: string
  locale?: string | null
}

export interface PublishSiteRoutingConfig {
  articlesPathPrefix?: string
  buildPermalink?: (context: PublishPermalinkContext) => string
}

export interface PublishSiteLayoutCapabilities {
  policy: 'all_registered' | 'allow_list'
  enabledLayoutKeys?: string[]
}

export interface PublishSitePreviewCapabilities {
  enabled: boolean
  mode?: 'full' | 'read_only' | 'disabled'
}

export interface PublishSitePublishingCapabilities {
  enabled: boolean
  targetType?: string
  workerId?: string
  claimTtlSecondsDefault?: number
}

export interface PublishSiteAssetCapabilities {
  enforceSlotMediaAssignments?: boolean
  allowExternalImages?: boolean
  allowedMimeTypes?: string[]
}

export interface PublishSiteWorkflowCapabilities {
  adminWorkflowVisible?: boolean
  requiresFinalApproval?: boolean
}

export interface PublishSiteCapabilities {
  layouts: PublishSiteLayoutCapabilities
  preview: PublishSitePreviewCapabilities
  publishing: PublishSitePublishingCapabilities
  assets: PublishSiteAssetCapabilities
  workflow: PublishSiteWorkflowCapabilities
  featureFlags: Record<string, boolean>
}

export interface PublishSiteCapabilitiesInput {
  layouts?: Partial<PublishSiteLayoutCapabilities>
  preview?: Partial<PublishSitePreviewCapabilities>
  publishing?: Partial<PublishSitePublishingCapabilities>
  assets?: Partial<PublishSiteAssetCapabilities>
  workflow?: Partial<PublishSiteWorkflowCapabilities>
  featureFlags?: Record<string, boolean>
}

export interface PublishSiteConfig {
  metadata?: Record<string, unknown>
  routing?: PublishSiteRoutingConfig
  capabilities?: PublishSiteCapabilitiesInput
}

export interface PublishSiteRegistration {
  siteKey: PublishSiteKey
  siteSlug: string
  siteDomain?: string
  publisher: PublisherHandler
  config?: PublishSiteConfig
}

export interface PublishJobSiteTarget {
  content_request_target_id: string
  target_locale: string | null
  site: {
    id: string
    site_key?: string | null
    slug: string
    name: string | null
    domain: string
    default_locale: string
    capabilities?: unknown
  }
}

export interface PublishJobDispatchContext {
  job: PublishJobRecord
  siteTarget: PublishJobSiteTarget
}

export interface PublishResolvedSiteContext {
  registration: PublishSiteRegistration | null
  capabilities: PublishSiteCapabilities
}

export type PublisherOutput =
  | {
      status: 'published'
      published_url: string
      provider_reference?: string | null
      metadata?: Record<string, unknown>
    }
  | {
      status: 'retry_scheduled'
      error_code: string
      error_message: string
      next_retry_at: string
      metadata?: Record<string, unknown>
    }
  | {
      status: 'failed'
      error_code: string
      error_message: string
      metadata?: Record<string, unknown>
    }
  | {
      status: 'canceled'
      reason: string
      metadata?: Record<string, unknown>
    }
