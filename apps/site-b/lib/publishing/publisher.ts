import 'server-only'

import { createClient } from '@supabase/supabase-js'
import {
  buildSitePermalink,
  type PublisherInput,
  type PublisherOutput,
} from '@shelly/publishing'

interface SiteBPublishFailure {
  retryable: boolean
  error_code: string
  error_message: string
  metadata?: Record<string, unknown>
}

function makeClient() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY

  if (!supabaseUrl || !serviceKey) {
    throw new Error('Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY.')
  }

  return createClient(supabaseUrl, serviceKey)
}

function buildPublishedUrl(input: PublisherInput, slug: string): string {
  const path = buildSitePermalink(
    {
      siteTarget: input.siteTarget,
      job: input.job,
      slug,
      locale: input.siteTarget.target_locale,
    },
    input.siteRegistration?.config?.routing,
  )

  return `https://${input.siteTarget.site.domain}${path}`
}

function classifyError(error: unknown): SiteBPublishFailure {
  const message = error instanceof Error ? error.message : 'Unknown publish error'
  const transientHint = /timeout|timed out|connection|temporar|network|429|5\d\d/i.test(message)

  return {
    retryable: transientHint,
    error_code: transientHint
      ? 'SITE_B_TRANSIENT_PUBLISH_ERROR'
      : 'SITE_B_PUBLISH_FAILED',
    error_message: message,
  }
}

async function loadArticleSlug(articleVersionId: string): Promise<string> {
  const supabase = makeClient()
  const { data, error } = await supabase
    .from('article_versions')
    .select('slug')
    .eq('id', articleVersionId)
    .limit(1)
    .maybeSingle<{ slug: string }>()

  if (error) {
    throw new Error(`Failed to load article slug for ${articleVersionId}: ${error.message}`)
  }

  const slug = data?.slug?.trim()
  if (!slug) {
    throw new Error(`Article version ${articleVersionId} has no slug.`)
  }

  return slug
}

function mapFailureToOutput(failure: SiteBPublishFailure): PublisherOutput {
  if (failure.retryable) {
    return {
      status: 'retry_scheduled',
      error_code: failure.error_code,
      error_message: failure.error_message,
      next_retry_at: new Date(Date.now() + (5 * 60 * 1000)).toISOString(),
      metadata: failure.metadata,
    }
  }

  return {
    status: 'failed',
    error_code: failure.error_code,
    error_message: failure.error_message,
    metadata: failure.metadata,
  }
}

export async function publishWithSiteBAdapter(input: PublisherInput): Promise<PublisherOutput> {
  try {
    if (!input.job.article_version_id) {
      return {
        status: 'failed',
        error_code: 'SITE_B_ARTICLE_VERSION_REQUIRED',
        error_message: 'publish_jobs.article_version_id is required for Site B publishing.',
      }
    }

    const slug = await loadArticleSlug(input.job.article_version_id)
    const publishedUrl = buildPublishedUrl(input, slug)
    const siteIdentity = input.siteRegistration?.siteKey ?? input.siteTarget.site.slug

    return {
      status: 'published',
      published_url: publishedUrl,
      provider_reference: `${siteIdentity}:${input.job.id}`,
      metadata: {
        site: siteIdentity,
        article_slug: slug,
        publish_target: input.siteCapabilities.publishing.targetType ?? null,
      },
    }
  } catch (error) {
    return mapFailureToOutput(classifyError(error))
  }
}