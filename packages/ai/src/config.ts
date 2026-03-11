/**
 * Environment variable configuration for the @shelly/ai package.
 *
 * All OpenAI credentials and model selectors are read from environment variables
 * at module load time. This module MUST only be imported in server-side code
 * (Next.js server actions, API routes, CLI scripts, edge functions).
 *
 * NEVER import this module in:
 *   - Client components (`"use client"` files)
 *   - Public website page code (apps/site-a, apps/site-b)
 *   - packages/rendering
 *
 * Why server-side only:
 *   The OpenAI API key authorises billable API calls. Exposing it in any
 *   client bundle — even briefly, even behind a build flag — creates a
 *   permanent secret leak risk. Next.js only keeps variables prefixed with
 *   NEXT_PUBLIC_ out of server bundles; we deliberately do NOT prefix these.
 *
 * Required environment variables:
 *   OPENAI_API_KEY          — Your OpenAI secret key (sk-...).
 *
 * Optional (with sensible defaults):
 *   OPENAI_GPT1_MODEL       — Model used for GPT 1 research runs.
 *                             Default: "gpt-4o"
 *   OPENAI_GPT2_MODEL       — Model used for GPT 2 article writing runs.
 *                             Default: "gpt-4o"
 *   OPENAI_REQUEST_TIMEOUT  — Per-request timeout in milliseconds.
 *                             Default: 120000 (2 minutes).
 *   OPENAI_MAX_RETRIES      — SDK-level retry count for transient errors.
 *                             Default: 2.
 *
 * .env.local example (copy to your app's .env.local — never commit secrets):
 *   OPENAI_API_KEY=sk-proj-...
 *   OPENAI_GPT1_MODEL=gpt-4o
 *   OPENAI_GPT2_MODEL=gpt-4o
 *   OPENAI_REQUEST_TIMEOUT=120000
 *   OPENAI_MAX_RETRIES=2
 */

// ─── Config shape ─────────────────────────────────────────────────────────────

export interface AiConfig {
  /** OpenAI secret key. Required. */
  apiKey: string
  /** Model identifier used for GPT 1 research/brief runs. */
  gpt1Model: string
  /** Model identifier used for GPT 2 article writing runs. */
  gpt2Model: string
  /** Per-request timeout in milliseconds passed to the OpenAI SDK. */
  requestTimeout: number
  /** SDK-level retry count for transient network/rate-limit errors. */
  maxRetries: number
}

// ─── Resolution ───────────────────────────────────────────────────────────────

/**
 * Resolve the AI configuration from environment variables.
 *
 * Call this once in each server-side entry point (server action file, API route).
 * Do not cache the result at module scope — in some serverless runtimes environment
 * variables may be injected per-invocation rather than at module load.
 *
 * @throws Error if OPENAI_API_KEY is missing or empty.
 */
export function resolveAiConfig(): AiConfig {
  const apiKey = process.env.OPENAI_API_KEY
  if (!apiKey) {
    throw new Error(
      'OPENAI_API_KEY environment variable is required but was not found. ' +
        'Set it in your .env.local (local dev) or deployment environment (production). ' +
        'This module is server-side only — never expose this key to the browser.',
    )
  }

  return {
    apiKey,
    gpt1Model: process.env.OPENAI_GPT1_MODEL ?? 'gpt-4o',
    gpt2Model: process.env.OPENAI_GPT2_MODEL ?? 'gpt-4o',
    requestTimeout: Number(process.env.OPENAI_REQUEST_TIMEOUT ?? 120_000),
    maxRetries: Number(process.env.OPENAI_MAX_RETRIES ?? 2),
  }
}
