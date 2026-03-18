import 'server-only'

import { createClient } from '@supabase/supabase-js'
import {
  runPublishJobById,
  runNextEligiblePublishJob,
  type PublishJobRunnerResult,
} from '@shelly/publishing/runner'
import {
  createRegistryPublisherResolver,
  createRegistrySiteContextResolver,
  createSitePublisherRegistry,
} from '@shelly/publishing/registry'
import { siteBPublishRegistration } from './site-registration'
import { siteConfig } from '@/lib/site-config'

function makeClient() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY

  if (!supabaseUrl || !serviceKey) {
    throw new Error('Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY.')
  }

  return createClient(supabaseUrl, serviceKey)
}

const sitePublisherRegistry = createSitePublisherRegistry([siteBPublishRegistration])
const resolveRegisteredPublisher = createRegistryPublisherResolver(sitePublisherRegistry)
const resolveRegisteredSiteContext = createRegistrySiteContextResolver(sitePublisherRegistry)

const defaultWorkerId = siteConfig.publishCapabilities.publishing.workerId ?? 'site-b-publisher-worker'
const defaultClaimTtlSeconds = siteConfig.publishCapabilities.publishing.claimTtlSecondsDefault ?? 300

export async function runSiteBPublishJobById(params: {
  jobId: string
  workerId?: string
  actorId?: string | null
  claimTtlSeconds?: number
}): Promise<PublishJobRunnerResult> {
  const { jobId, workerId = defaultWorkerId, actorId = null, claimTtlSeconds = defaultClaimTtlSeconds } = params

  return runPublishJobById({
    supabase: makeClient(),
    jobId,
    workerId,
    actorId,
    claimTtlSeconds,
    resolvePublisher: resolveRegisteredPublisher,
    resolveSiteContext: resolveRegisteredSiteContext,
    targetSiteDomain: siteBPublishRegistration.siteDomain,
  })
}

export async function runNextSiteBPublishJob(params?: {
  workerId?: string
  actorId?: string | null
  claimTtlSeconds?: number
}): Promise<PublishJobRunnerResult> {
  const workerId = params?.workerId ?? defaultWorkerId
  const actorId = params?.actorId ?? null
  const claimTtlSeconds = params?.claimTtlSeconds ?? defaultClaimTtlSeconds

  return runNextEligiblePublishJob({
    supabase: makeClient(),
    workerId,
    actorId,
    claimTtlSeconds,
    resolvePublisher: resolveRegisteredPublisher,
    resolveSiteContext: resolveRegisteredSiteContext,
    targetSiteDomain: siteBPublishRegistration.siteDomain,
  })
}
