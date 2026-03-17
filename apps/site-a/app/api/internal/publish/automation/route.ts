import { NextRequest, NextResponse } from 'next/server'
import {
  resolveSiteAPublishAutomationConfig,
  runSiteAPublishAutomationTick,
  validateSiteAPublishAutomationRequest,
} from '@/lib/publishing'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

interface GuardrailErrorResponse {
  ok: false
  mode: 'scheduled_automation'
  reason: string
  guardrail_source: 'authorization' | 'environment' | 'provider'
}

function guardrailStatusCode(source: 'authorization' | 'environment' | 'provider'): number {
  if (source === 'authorization') return 401
  if (source === 'provider') return 403
  return 409
}

function jsonGuardrailError(response: GuardrailErrorResponse, status: number) {
  return NextResponse.json(response, {
    status,
    headers: { 'Cache-Control': 'no-store' },
  })
}

async function handle(request: NextRequest): Promise<NextResponse> {
  const config = resolveSiteAPublishAutomationConfig()
  const guardrail = validateSiteAPublishAutomationRequest({
    config,
    context: {
      authorizationHeader: request.headers.get('authorization'),
      userAgent: request.headers.get('user-agent'),
      vercelCronHeader: request.headers.get('x-vercel-cron'),
      currentEnvironment: process.env.VERCEL_ENV ?? process.env.NODE_ENV ?? null,
    },
  })

  if (guardrail.status !== 'ok') {
    return jsonGuardrailError(
      {
        ok: false,
        mode: 'scheduled_automation',
        reason: guardrail.message ?? 'Automation request rejected.',
        guardrail_source: guardrail.source,
      },
      guardrailStatusCode(guardrail.source),
    )
  }

  const tick = await runSiteAPublishAutomationTick({ config })

  return NextResponse.json(
    {
      ok: true,
      mode: tick.mode,
      worker_id: tick.workerId,
      processed_count: tick.processedCount,
      published_count: tick.publishedCount,
      retry_scheduled_count: tick.retryScheduledCount,
      failed_count: tick.failedCount,
      not_claimed_count: tick.notClaimedCount,
      stop_reason: tick.stopReason,
      duration_ms: tick.durationMs,
      error: tick.error ?? null,
      results: tick.results,
      bounds: {
        max_jobs_per_run: config.maxJobsPerRun,
        time_budget_ms: config.timeBudgetMs,
      },
    },
    {
      status: tick.stopReason === 'runner_error' ? 500 : 200,
      headers: { 'Cache-Control': 'no-store' },
    },
  )
}

export async function GET(request: NextRequest): Promise<NextResponse> {
  return handle(request)
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  return handle(request)
}
