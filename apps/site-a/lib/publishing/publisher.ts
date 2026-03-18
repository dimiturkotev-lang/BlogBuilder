import 'server-only'

import type { PublisherInput, PublisherOutput } from '@shelly/publishing'
import type { SiteAPublishFailure, SiteAPublishResult } from './types'
import { loadSiteAPublishContext } from './loader'
import { computeSiteAPayloadHash, persistSiteAPublishedPage } from './persistence'

function buildRetryAt(minutes: number): string {
  return new Date(Date.now() + (minutes * 60 * 1000)).toISOString()
}

function classifyError(error: unknown): SiteAPublishFailure {
  const message = error instanceof Error ? error.message : 'Unknown publish error'
  const code = (error as { code?: string } | undefined)?.code

  if (code === 'approved_version_missing') {
    return {
      ok: false,
      retryable: false,
      error_code: 'SITE_A_APPROVED_VERSION_MISSING',
      error_message: message,
    }
  }

  const transientHint = /timeout|timed out|connection|temporar|network|429|5\d\d/i.test(message)

  return {
    ok: false,
    retryable: transientHint,
    error_code: transientHint
      ? 'SITE_A_TRANSIENT_PUBLISH_ERROR'
      : 'SITE_A_PUBLISH_FAILED',
    error_message: message,
  }
}

function mapToPublisherOutput(result: SiteAPublishResult, input: PublisherInput): PublisherOutput {
  const siteIdentity = input.siteRegistration?.siteKey ?? input.siteTarget.site.slug

  if (result.ok) {
    return {
      status: 'published',
      published_url: result.published_url,
      provider_reference: result.published_record_id,
      metadata: {
        site: siteIdentity,
        site_a_published_record_id: result.published_record_id,
        publish_target: input.siteCapabilities.publishing.targetType ?? null,
        payload_hash: result.payload_hash,
        idempotency: result.idempotency,
      },
    }
  }

  if (result.retryable) {
    return {
      status: 'retry_scheduled',
      error_code: result.error_code,
      error_message: result.error_message,
      next_retry_at: buildRetryAt(5),
      metadata: result.details,
    }
  }

  return {
    status: 'failed',
    error_code: result.error_code,
    error_message: result.error_message,
    metadata: result.details,
  }
}

export async function publishWithSiteAAdapter(input: PublisherInput): Promise<PublisherOutput> {
  try {
    const context = await loadSiteAPublishContext(input)

    if (context.validation_issues.length > 0) {
      const nonRetryableIssues = context.validation_issues.filter((issue) => !issue.retryable)
      const retryableIssues = context.validation_issues.filter((issue) => issue.retryable)

      const failure: SiteAPublishFailure = {
        ok: false,
        retryable: retryableIssues.length > 0 && nonRetryableIssues.length === 0,
        error_code: 'SITE_A_PUBLISH_VALIDATION_FAILED',
        error_message: context.validation_issues.map((issue) => issue.message).join(' | '),
        details: {
          issues: context.validation_issues,
          payload_hash: computeSiteAPayloadHash(context.payload),
        },
      }

      return mapToPublisherOutput(failure, input)
    }

    const persisted = await persistSiteAPublishedPage({ payload: context.payload })

    const success: SiteAPublishResult = {
      ok: true,
      retryable: false,
      published_url: persisted.row.canonical_url,
      published_record_id: persisted.row.id,
      payload_hash: persisted.row.payload_hash,
      idempotency: persisted.idempotency,
    }

    return mapToPublisherOutput(success, input)
  } catch (error) {
    return mapToPublisherOutput(classifyError(error), input)
  }
}
