import 'server-only'

import { createClient } from '@supabase/supabase-js'
import {
  runPublishJobById,
  runNextEligiblePublishJob,
  type PublishJobRunnerResult,
} from '@shelly/publishing/runner'
import {
  createRegistryPublisherResolver,
  createSitePublisherRegistry,
} from '@shelly/publishing/registry'
import { siteBPublishRegistration } from './site-registration'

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

export async function runSiteBPublishJobById(params: {
  jobId: string
  workerId?: string
  actorId?: string | null
  claimTtlSeconds?: number
}): Promise<PublishJobRunnerResult> {
  const { jobId, workerId = 'site-b-publisher-worker', actorId = null, claimTtlSeconds = 300 } = params

  return runPublishJobById({
    supabase: makeClient(),
    jobId,
    workerId,
    actorId,
    claimTtlSeconds,
    resolvePublisher: resolveRegisteredPublisher,
    targetSiteDomain: siteBPublishRegistration.siteDomain,
  })
}

export async function runNextSiteBPublishJob(params?: {
  workerId?: string
  actorId?: string | null
  claimTtlSeconds?: number
}): Promise<PublishJobRunnerResult> {
  const workerId = params?.workerId ?? 'site-b-publisher-worker'
  const actorId = params?.actorId ?? null
  const claimTtlSeconds = params?.claimTtlSeconds ?? 300

  return runNextEligiblePublishJob({
    supabase: makeClient(),
    workerId,
    actorId,
    claimTtlSeconds,
    resolvePublisher: resolveRegisteredPublisher,
    targetSiteDomain: siteBPublishRegistration.siteDomain,
  })
}