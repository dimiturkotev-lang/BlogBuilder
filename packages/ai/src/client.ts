/**
 * OpenAI client factory — server-side only.
 *
 * Creates a scoped OpenAI SDK client from a resolved AiConfig. The client is
 * not a global singleton — callers create one per request (or per server action
 * invocation) using the config resolved from environment variables. This avoids
 * stale config issues in long-lived serverless warm containers.
 *
 * Why not a module-level singleton?
 *   In serverless and edge environments, modules are cached across invocations
 *   but environment variables can change between deployments. Creating the
 *   client from the resolved config at call time ensures fresh credentials and
 *   model settings are always used without a cold-start penalty.
 *
 * Usage (in a Next.js server action):
 *   import { resolveAiConfig } from '@shelly/ai/config'
 *   import { createOpenAiClient } from '@shelly/ai'
 *
 *   const config = resolveAiConfig()
 *   const openai = createOpenAiClient(config)
 *   // pass openai to a runner:
 *   const result = await runGpt1(supabaseClient, openai, config, context, actorId)
 */

import OpenAI from 'openai'
import type { AiConfig } from './config.js'

/**
 * Create a configured OpenAI SDK client.
 *
 * @param config  Resolved AiConfig — call resolveAiConfig() to obtain this.
 * @returns       A ready-to-use OpenAI client instance.
 */
export function createOpenAiClient(config: AiConfig): OpenAI {
  return new OpenAI({
    apiKey: config.apiKey,
    timeout: config.requestTimeout,
    maxRetries: config.maxRetries,
  })
}
