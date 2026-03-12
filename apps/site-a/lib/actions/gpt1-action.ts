/**
 * lib/actions/gpt1-action.ts
 *
 * Permanent server-side action for the GPT 1 Research & Brief pipeline step.
 *
 * This module replaces the temporary dev-gpt1-test route. It is the canonical
 * backend entry point for triggering a GPT 1 run for a given content request.
 *
 * PHASE 6 USAGE:
 *   Import `runGpt1ForContentRequest` from this module inside a Next.js
 *   Server Action or an admin-only API route handler. Do not call it from
 *   client components or public website code.
 *
 *   Example (Next.js server action):
 *     'use server'
 *     import { runGpt1ForContentRequest } from '@/lib/actions/gpt1-action'
 *
 *     export async function triggerGpt1Action(contentRequestId: string, actorId: string) {
 *       const result = await runGpt1ForContentRequest(contentRequestId, actorId)
 *       if (!result.ok) return { error: result.error }
 *       return { briefId: result.data.briefId, handoffId: result.data.handoffId }
 *     }
 *
 * SERVER-ONLY:
 *   This module imports 'server-only' and uses the OpenAI API key + Supabase
 *   service role key from environment variables. It must never be imported in
 *   client components or any code included in the browser bundle.
 *
 * WHAT THIS MODULE DOES:
 *   1. Validates required environment variables (Supabase URL/key, OpenAI key).
 *   2. Fetches the content_request row from Supabase.
 *   3. Builds the GPT 1 prompt from the content request context.
 *   4. Calls the OpenAI API with json_schema response enforcement.
 *   5. Parses and validates the response JSON.
 *   6. Persists the result to: article_briefs, sources, claims, writer_handoffs.
 *   7. Returns a structured typed result — no NextResponse, no HTTP concerns.
 *
 * WHAT IS NOT IN THIS MODULE:
 *   - HTTP routing (no NextResponse, no route handler)
 *   - Admin UI / form handling
 *   - Session authentication (Phase 6 will add actor auth before calling this)
 */

import 'server-only'
import OpenAI from 'openai'
import { createClient } from '@supabase/supabase-js'

import { GPT1_SYSTEM_PROMPT } from '@/lib/ai/gpt1-system'
import { GPT1_TEST_SCHEMA } from '@/lib/ai/gpt1-schema'

// ─── Result types ─────────────────────────────────────────────────────────────

export interface Gpt1RunSuccess {
  ok: true
  data: {
    briefId: string
    handoffId: string
    sourceCount: number
    claimCount: number
    model: string | null
    contentRequestId: string
  }
}

export interface Gpt1RunFailure {
  ok: false
  error: string
  /** Optional extra details for server-side logging. */
  details?: string | null
  /** Phase of the pipeline where the failure occurred. */
  phase: 'env' | 'fetch_request' | 'openai' | 'parse' | 'persist_brief' | 'persist_sources' | 'persist_claims' | 'persist_handoff'
}

export type Gpt1RunResult = Gpt1RunSuccess | Gpt1RunFailure

// ─── Environment resolution ───────────────────────────────────────────────────

interface ResolvedEnv {
  supabaseUrl: string
  supabaseServiceRoleKey: string
  openAiApiKey: string
  model: string
}

function resolveEnv(): { ok: true; env: ResolvedEnv } | { ok: false; error: string } {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
  const supabaseServiceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY
  const openAiApiKey = process.env.OPENAI_API_KEY

  if (!supabaseUrl || !supabaseServiceRoleKey) {
    return { ok: false, error: 'Missing required Supabase server environment variables.' }
  }
  if (!openAiApiKey) {
    return { ok: false, error: 'Missing required OPENAI_API_KEY environment variable.' }
  }

  return {
    ok: true,
    env: {
      supabaseUrl,
      supabaseServiceRoleKey,
      openAiApiKey,
      model: process.env.OPENAI_MODEL_GPT1 ?? 'gpt-4.1',
    },
  }
}

// ─── Public action ────────────────────────────────────────────────────────────

/**
 * Run the full GPT 1 Research & Brief pipeline for a given content request.
 *
 * @param contentRequestId  UUID of the content_requests row to process.
 * @param actorId           Optional UUID of the admin user triggering this run.
 *                          Stored for audit/logging (Phase 6). Pass null for automated runs.
 *
 * @returns Gpt1RunResult — discriminated union on the `ok` field.
 */
export async function runGpt1ForContentRequest(
  contentRequestId: string,
  actorId?: string | null,
): Promise<Gpt1RunResult> {
  // ── 1. Resolve environment ─────────────────────────────────────────────────
  const envResult = resolveEnv()
  if (!envResult.ok) {
    return { ok: false, error: envResult.error, phase: 'env' }
  }
  const { supabaseUrl, supabaseServiceRoleKey, openAiApiKey, model } = envResult.env

  // Fresh per-call clients — avoids stale credentials in long-lived serverless containers.
  const supabase = createClient(supabaseUrl, supabaseServiceRoleKey)
  const openai = new OpenAI({ apiKey: openAiApiKey })

  // ── 2. Fetch the content request ───────────────────────────────────────────
  const { data: contentRequest, error: contentRequestError } = await supabase
    .from('content_requests')
    .select('id, title, topic, content_goal, notes, priority, status')
    .eq('id', contentRequestId)
    .single()

  if (contentRequestError || !contentRequest) {
    return {
      ok: false,
      error: 'Failed to load content request from Supabase.',
      details: contentRequestError?.message ?? null,
      phase: 'fetch_request',
    }
  }

  // ── 3. Build prompt ────────────────────────────────────────────────────────
  const input = `
SYSTEM INSTRUCTIONS:
${GPT1_SYSTEM_PROMPT}

USER INPUT:
${JSON.stringify({
  content_request_id: contentRequest.id,
  title: contentRequest.title,
  topic: contentRequest.topic,
  content_goal: contentRequest.content_goal,
  notes: contentRequest.notes,
  priority: contentRequest.priority,
  status: contentRequest.status,
})}
`.trim()

  // ── 4. Call OpenAI ─────────────────────────────────────────────────────────
  let parsed: {
    brief?: { summary?: string }
    sources?: { title?: string; url?: string }[]
    claims?: { claim_text?: string; status?: string }[]
    handoff?: { article_objective?: string }
  } | null = null

  try {
    const response = await openai.responses.create({
      model,
      input,
      text: {
        format: {
          type: 'json_schema',
          name: GPT1_TEST_SCHEMA.name,
          schema: GPT1_TEST_SCHEMA.schema,
          strict: true,
        },
      },
    })

    const text = response.output_text
    parsed = text ? JSON.parse(text) : null
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Unknown OpenAI error'
    return { ok: false, error: message, phase: 'openai' }
  }

  if (!parsed) {
    return { ok: false, error: 'GPT 1 returned an empty or unparseable response.', phase: 'parse' }
  }

  // ── 5. Persist: article_briefs ─────────────────────────────────────────────
  const { data: upsertedBrief, error: upsertBriefError } = await supabase
    .from('article_briefs')
    .upsert(
      {
        content_request_id: contentRequest.id,
        brief_status: 'ready',
        angle: null,
        audience: null,
        search_intent: null,
        brief_summary: parsed.brief?.summary ?? null,
        key_takeaways: null,
        seo_direction: null,
        created_by: actorId ?? null,
        payload_hash: null,
        run_id: null,
      },
      { onConflict: 'content_request_id' },
    )
    .select('id, content_request_id, brief_status, brief_summary')
    .single()

  if (upsertBriefError || !upsertedBrief) {
    return {
      ok: false,
      error: 'GPT 1 ran successfully but failed to save article_briefs.',
      details: upsertBriefError?.message ?? null,
      phase: 'persist_brief',
    }
  }

  // ── 6. Persist: sources ────────────────────────────────────────────────────
  // Clear previous sources for idempotent re-runs.
  const { error: deleteSourcesError } = await supabase
    .from('sources')
    .delete()
    .eq('article_brief_id', upsertedBrief.id)

  if (deleteSourcesError) {
    return {
      ok: false,
      error: 'Brief was saved, but clearing previous sources failed.',
      details: deleteSourcesError.message,
      phase: 'persist_sources',
    }
  }

  const sourceRows = Array.isArray(parsed.sources)
    ? parsed.sources.map((source) => ({
        article_brief_id: upsertedBrief.id,
        source_type: 'web',
        title: source.title ?? null,
        url: source.url ?? null,
        publisher: null,
        author: null,
        published_at: null,
        source_notes: null,
        credibility_status: 'unreviewed',
      }))
    : []

  let sourceCount = 0

  if (sourceRows.length > 0) {
    const { data: sourcesData, error: insertSourcesError } = await supabase
      .from('sources')
      .insert(sourceRows)
      .select('id, article_brief_id, title, url, source_type, credibility_status')

    if (insertSourcesError) {
      return {
        ok: false,
        error: 'Brief was saved, but saving sources failed.',
        details: insertSourcesError.message,
        phase: 'persist_sources',
      }
    }

    sourceCount = sourcesData?.length ?? 0
  }

  // ── 7. Persist: claims ─────────────────────────────────────────────────────
  const { error: deleteClaimsError } = await supabase
    .from('claims')
    .delete()
    .eq('article_brief_id', upsertedBrief.id)

  if (deleteClaimsError) {
    return {
      ok: false,
      error: 'Brief and sources were saved, but clearing previous claims failed.',
      details: deleteClaimsError.message,
      phase: 'persist_claims',
    }
  }

  const claimRows = Array.isArray(parsed.claims)
    ? parsed.claims.map((claim, index) => ({
        article_brief_id: upsertedBrief.id,
        primary_source_id: null,
        claim_text: claim.claim_text ?? null,
        claim_type: 'fact',
        verification_status:
          claim.status === 'verified'
            ? 'verified'
            : claim.status === 'excluded'
              ? 'excluded'
              : claim.status === 'disputed' || claim.status === 'conflicting'
                ? 'disputed'
                : 'unverified',
        evidence_notes: null,
        display_order: index + 1,
      }))
    : []

  let claimCount = 0

  if (claimRows.length > 0) {
    const { data: claimsData, error: insertClaimsError } = await supabase
      .from('claims')
      .insert(claimRows)
      .select('id, article_brief_id, claim_text, claim_type, verification_status, display_order')

    if (insertClaimsError) {
      return {
        ok: false,
        error: 'Brief and sources were saved, but saving claims failed.',
        details: insertClaimsError.message,
        phase: 'persist_claims',
      }
    }

    claimCount = claimsData?.length ?? 0
  }

  // ── 8. Persist: writer_handoffs ────────────────────────────────────────────
  // Delete any previous handoff for this content request before inserting fresh.
  const { error: deleteHandoffError } = await supabase
    .from('writer_handoffs')
    .delete()
    .eq('content_request_id', contentRequest.id)

  if (deleteHandoffError) {
    return {
      ok: false,
      error: 'Brief, sources, and claims were saved, but clearing previous handoff failed.',
      details: deleteHandoffError.message,
      phase: 'persist_handoff',
    }
  }

  const { data: insertedHandoff, error: insertHandoffError } = await supabase
    .from('writer_handoffs')
    .insert({
      content_request_id: contentRequest.id,
      article_brief_id: upsertedBrief.id,
      handoff_status: 'ready',
      handoff_summary: parsed.handoff?.article_objective ?? null,
      writing_instructions: parsed.handoff?.article_objective ?? null,
      metadata_guidance: null,
      image_direction: null,
      created_by: actorId ?? null,
    })
    .select('id, content_request_id, article_brief_id, handoff_status, handoff_summary')
    .single()

  if (insertHandoffError || !insertedHandoff) {
    return {
      ok: false,
      error: 'Brief, sources, and claims were saved, but saving writer_handoffs failed.',
      details: insertHandoffError?.message ?? null,
      phase: 'persist_handoff',
    }
  }

  // ── 9. Return success ──────────────────────────────────────────────────────
  return {
    ok: true,
    data: {
      briefId: upsertedBrief.id,
      handoffId: insertedHandoff.id,
      sourceCount,
      claimCount,
      model,
      contentRequestId: contentRequest.id,
    },
  }
}
