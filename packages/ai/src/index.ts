/**
 * @shelly/ai — Server-side OpenAI integration for the Shelly content pipeline.
 *
 * ⚠️  SERVER-SIDE ONLY. Never import this package in:
 *   - Client components (`"use client"` files)
 *   - Public website page code (apps/site-a, apps/site-b)
 *   - packages/rendering
 *   - Any module that may be bundled for the browser
 *
 * ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
 * USAGE (Next.js server action example)
 * ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
 *
 * GPT 1 first-run:
 *
 *   'use server'
 *   import { resolveAiConfig } from '@shelly/ai/config'
 *   import { createOpenAiClient, runGpt1 } from '@shelly/ai'
 *   import { createClient } from '@supabase/supabase-js'
 *
 *   export async function triggerGpt1Action(contentRequestId: string, actorId: string) {
 *     const config = resolveAiConfig()
 *     const supabase = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)
 *     const openai = createOpenAiClient(config)
 *
 *     const result = await runGpt1(supabase, openai, config, {
 *       content_request_id: contentRequestId,
 *       request_topic: 'Best CRM for SaaS Companies',
 *       target_locale: 'en',
 *       content_goal: 'informational',
 *       primary_keyword: 'best crm for saas',
 *     }, actorId)
 *
 *     if (result.openai_error) return { error: result.openai_error.message }
 *     if (result.action_blocked) return { error: result.guard.reason }
 *     if (!result.result.success) return { error: result.result.message }
 *     return { briefId: result.result.data.brief_id }
 *   }
 *
 * GPT 2 first-run:
 *
 *   const result = await runGpt2(supabase, openai, config, {
 *     content_request_id: '...',
 *     handoff_id: '...',
 *     brief: { topic, target_audience, content_goal, primary_keyword, ... },
 *     sources: [{ url, title, is_primary, excerpt }, ...],
 *     claims: [{ claim_text, source_url, confidence }, ...],
 *     handoff: { summary, must_include, target_locale, ... },
 *   }, actorId)
 *
 * ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
 * REGENERATION
 * ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
 *
 * For GPT 1 regeneration (brief reset required first):
 *   const result = await runGpt1(supabase, openai, config, context, actorId, true)
 *                                                                           ^^^^
 *                                                            briefWasReset = true
 *
 * For GPT 2 regeneration (new draft alongside existing drafts):
 *   const result = await runGpt2(supabase, openai, config, {
 *     ...context,
 *     force_new_version: true,
 *     run_id: prep.context.suggested_run_id,  // from prepareGpt2Regeneration()
 *   }, actorId)
 */

// OpenAI client factory
export { createOpenAiClient } from './client.js'

// Runners — the primary entry points for admin server actions
export { runGpt1 } from './runners/gpt1-runner.js'
export { runGpt2 } from './runners/gpt2-runner.js'

// Types
export type {
  Gpt1RunContext,
  Gpt2RunContext,
  GptRunResult,
  GptRunOpenAiError,
} from './runners/types.js'

// Prompts — exported for inspection, logging, and testing only.
// The runners use these internally; you should not need them in server actions.
export { GPT1_SYSTEM_PROMPT } from './prompts/gpt1-system.js'
export { GPT2_SYSTEM_PROMPT } from './prompts/gpt2-system.js'
