import 'server-only'

import { createClient } from '@supabase/supabase-js'
import { runPublishJobById, type PublishJobRunnerResult } from '@shelly/publishing/runner'
import { publishWithSiteAAdapter } from './publisher'

function makeClient() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY

  if (!supabaseUrl || !serviceKey) {
    throw new Error('Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY.')
  }

  return createClient(supabaseUrl, serviceKey)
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
    publisher: publishWithSiteAAdapter,
  })
}
