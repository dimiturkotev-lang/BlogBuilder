import 'server-only'

import { createClient } from '@supabase/supabase-js'
import {
  runPublishJobById,
  runNextEligiblePublishJob,
  type PublishJobRunnerResult,
} from '@shelly/publishing/runner'
import type { PublishJobDispatchContext } from '@shelly/publishing'
import { publishWithSiteAAdapter } from './publisher'
import { siteConfig } from '@/lib/site-config'

function makeClient() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY

  if (!supabaseUrl || !serviceKey) {
    throw new Error('Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY.')
  }

  return createClient(supabaseUrl, serviceKey)
}

async function resolveSiteAPublisher(context: PublishJobDispatchContext) {
  if (context.siteTarget.site.domain !== siteConfig.domain) {
    return null
  }

  return publishWithSiteAAdapter
}

export async function runSiteAPublishJobById(params: {
  jobId: string
  workerId?: string
  claimTtlSeconds?: number
}): Promise<PublishJobRunnerResult> {
  const { jobId, workerId = 'site-a-publisher-worker', claimTtlSeconds = 300 } = params

  return runPublishJobById({
    supabase: makeClient(),
    jobId,
    workerId,
    claimTtlSeconds,
    resolvePublisher: resolveSiteAPublisher,
    targetSiteDomain: siteConfig.domain,
  })
}

export async function runNextSiteAPublishJob(params?: {
  workerId?: string
  claimTtlSeconds?: number
}): Promise<PublishJobRunnerResult> {
  const workerId = params?.workerId ?? 'site-a-publisher-worker'
  const claimTtlSeconds = params?.claimTtlSeconds ?? 300

  return runNextEligiblePublishJob({
    supabase: makeClient(),
    workerId,
    claimTtlSeconds,
    resolvePublisher: resolveSiteAPublisher,
    targetSiteDomain: siteConfig.domain,
  })
}
