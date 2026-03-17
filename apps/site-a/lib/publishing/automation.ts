import 'server-only'

import { runNextSiteAPublishJob } from './worker'

type GuardrailSource = 'authorization' | 'environment' | 'provider'

type GuardrailStatus = 'ok' | 'rejected'

export interface SiteAPublishAutomationConfig {
  enabled: boolean
  maxJobsPerRun: number
  timeBudgetMs: number | null
  claimTtlSeconds: number
  workerId: string
  secret: string | null
  allowEnvironments: string[]
  requireVercelCronHeader: boolean
}

export interface AutomationGuardrailResult {
  status: GuardrailStatus
  source: GuardrailSource
  message?: string
}

export interface SiteAPublishAutomationRequestContext {
  authorizationHeader?: string | null
  userAgent?: string | null
  vercelCronHeader?: string | null
  currentEnvironment?: string | null
}

export interface SiteAPublishAutomationTickResult {
  mode: 'scheduled_automation'
  workerId: string
  processedCount: number
  publishedCount: number
  retryScheduledCount: number
  failedCount: number
  notClaimedCount: number
  stopReason: 'queue_empty' | 'max_jobs_reached' | 'time_budget_exhausted' | 'runner_error'
  durationMs: number
  results: Array<{
    outcome: 'published' | 'retry_scheduled' | 'failed' | 'not_claimed'
    jobId: string | null
    reason?: string
    siteDomain?: string
    nextRetryAt?: string
    publishedUrl?: string
  }>
  error?: string
}

const DEFAULT_MAX_JOBS_PER_RUN = 5
const DEFAULT_CLAIM_TTL_SECONDS = 300
const MIN_MAX_JOBS_PER_RUN = 1
const MAX_MAX_JOBS_PER_RUN = 100
const MIN_CLAIM_TTL_SECONDS = 30
const MAX_CLAIM_TTL_SECONDS = 3600

function clampInt(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min
  return Math.min(max, Math.max(min, Math.trunc(value)))
}

function parseInteger(input: string | undefined): number | null {
  if (!input) return null
  const value = Number.parseInt(input, 10)
  return Number.isNaN(value) ? null : value
}

function parseBoolean(input: string | undefined, fallback: boolean): boolean {
  if (!input) return fallback
  const normalized = input.trim().toLowerCase()
  if (normalized === '1' || normalized === 'true' || normalized === 'yes' || normalized === 'on') return true
  if (normalized === '0' || normalized === 'false' || normalized === 'no' || normalized === 'off') return false
  return fallback
}

function parseAllowList(input: string | undefined): string[] {
  if (!input) return []
  return input
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item.length > 0)
}

export function resolveSiteAPublishAutomationConfig(env: NodeJS.ProcessEnv = process.env): SiteAPublishAutomationConfig {
  const enabled = parseBoolean(env.PUBLISH_AUTOMATION_ENABLED, false)

  const maxJobsRaw = parseInteger(env.PUBLISH_AUTOMATION_MAX_JOBS_PER_RUN)
  const maxJobsPerRun = clampInt(
    maxJobsRaw ?? DEFAULT_MAX_JOBS_PER_RUN,
    MIN_MAX_JOBS_PER_RUN,
    MAX_MAX_JOBS_PER_RUN,
  )

  const timeBudgetRaw = parseInteger(env.PUBLISH_AUTOMATION_TIME_BUDGET_MS)
  const timeBudgetMs =
    timeBudgetRaw === null || timeBudgetRaw <= 0
      ? null
      : clampInt(timeBudgetRaw, 250, 300_000)

  const claimTtlRaw = parseInteger(env.PUBLISH_AUTOMATION_CLAIM_TTL_SECONDS)
  const claimTtlSeconds = clampInt(
    claimTtlRaw ?? DEFAULT_CLAIM_TTL_SECONDS,
    MIN_CLAIM_TTL_SECONDS,
    MAX_CLAIM_TTL_SECONDS,
  )

  const workerId = env.PUBLISH_AUTOMATION_WORKER_ID?.trim() || 'site-a-scheduled-publisher'
  const secret = env.PUBLISH_AUTOMATION_SHARED_SECRET?.trim() || env.CRON_SECRET?.trim() || null
  const allowEnvironments = parseAllowList(env.PUBLISH_AUTOMATION_ENV_ALLOWLIST)
  const requireVercelCronHeader = parseBoolean(env.PUBLISH_AUTOMATION_REQUIRE_VERCEL_CRON_HEADER, false)

  return {
    enabled,
    maxJobsPerRun,
    timeBudgetMs,
    claimTtlSeconds,
    workerId,
    secret,
    allowEnvironments,
    requireVercelCronHeader,
  }
}

function parseBearerToken(headerValue: string | null | undefined): string | null {
  if (!headerValue) return null
  const match = headerValue.match(/^Bearer\s+(.+)$/i)
  if (!match) return null
  return match[1]?.trim() || null
}

function isEnvironmentAllowed(config: SiteAPublishAutomationConfig, currentEnvironment: string | null): boolean {
  if (config.allowEnvironments.length === 0) return true
  if (config.allowEnvironments.includes('*')) return true
  if (!currentEnvironment) return false
  return config.allowEnvironments.includes(currentEnvironment)
}

export function validateSiteAPublishAutomationRequest(params: {
  config: SiteAPublishAutomationConfig
  context: SiteAPublishAutomationRequestContext
}): AutomationGuardrailResult {
  const { config, context } = params

  if (!config.enabled) {
    return {
      status: 'rejected',
      source: 'environment',
      message: 'Publish automation is disabled.',
    }
  }

  if (!isEnvironmentAllowed(config, context.currentEnvironment ?? null)) {
    return {
      status: 'rejected',
      source: 'environment',
      message: `Environment is not allowed for automation (${context.currentEnvironment ?? 'unknown'}).`,
    }
  }

  if (config.requireVercelCronHeader && !context.vercelCronHeader) {
    return {
      status: 'rejected',
      source: 'provider',
      message: 'Missing x-vercel-cron header.',
    }
  }

  if (config.secret) {
    const token = parseBearerToken(context.authorizationHeader)
    if (!token || token !== config.secret) {
      return {
        status: 'rejected',
        source: 'authorization',
        message: 'Missing or invalid bearer token.',
      }
    }
  }

  return {
    status: 'ok',
    source: 'environment',
  }
}

export async function runSiteAPublishAutomationTick(params?: {
  config?: SiteAPublishAutomationConfig
}): Promise<SiteAPublishAutomationTickResult> {
  const config = params?.config ?? resolveSiteAPublishAutomationConfig()
  const startMs = Date.now()

  const result: SiteAPublishAutomationTickResult = {
    mode: 'scheduled_automation',
    workerId: config.workerId,
    processedCount: 0,
    publishedCount: 0,
    retryScheduledCount: 0,
    failedCount: 0,
    notClaimedCount: 0,
    stopReason: 'queue_empty',
    durationMs: 0,
    results: [],
  }

  for (let index = 0; index < config.maxJobsPerRun; index += 1) {
    if (config.timeBudgetMs !== null && Date.now() - startMs >= config.timeBudgetMs) {
      result.stopReason = 'time_budget_exhausted'
      break
    }

    try {
      const jobResult = await runNextSiteAPublishJob({
        workerId: config.workerId,
        claimTtlSeconds: config.claimTtlSeconds,
      })

      result.results.push({
        outcome: jobResult.outcome,
        jobId: jobResult.jobId,
        reason: 'reason' in jobResult ? jobResult.reason : undefined,
        siteDomain: 'siteDomain' in jobResult ? jobResult.siteDomain : undefined,
        nextRetryAt: 'nextRetryAt' in jobResult ? jobResult.nextRetryAt : undefined,
        publishedUrl: 'publishedUrl' in jobResult ? jobResult.publishedUrl : undefined,
      })

      if (jobResult.outcome === 'not_claimed') {
        result.notClaimedCount += 1
        result.stopReason = 'queue_empty'
        break
      }

      result.processedCount += 1

      if (jobResult.outcome === 'published') {
        result.publishedCount += 1
      } else if (jobResult.outcome === 'retry_scheduled') {
        result.retryScheduledCount += 1
      } else if (jobResult.outcome === 'failed') {
        result.failedCount += 1
      }
    } catch (error) {
      result.stopReason = 'runner_error'
      result.error = error instanceof Error ? error.message : 'Unknown runner error.'
      break
    }

    if (index === config.maxJobsPerRun - 1) {
      result.stopReason = 'max_jobs_reached'
    }
  }

  result.durationMs = Date.now() - startMs
  return result
}
