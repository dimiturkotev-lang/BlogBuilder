/**
 * lib/actions/gpt2-action.ts
 *
 * Permanent server-side action for the GPT 2 Article Writing pipeline step.
 *
 * This module replaces the temporary dev-gpt2-test route. It is the canonical
 * backend entry point for triggering a GPT 2 run for a given writer handoff.
 *
 * PHASE 6 USAGE:
 *   Import `runGpt2ForWriterHandoff` from this module inside a Next.js
 *   Server Action or an admin-only API route handler. Do not call it from
 *   client components or public website code.
 *
 *   Example (Next.js server action):
 *     'use server'
 *     import { runGpt2ForWriterHandoff } from '@/lib/actions/gpt2-action'
 *
 *     export async function triggerGpt2Action(writerHandoffId: string, actorId: string) {
 *       const result = await runGpt2ForWriterHandoff(writerHandoffId, actorId)
 *       if (!result.ok) return { error: result.error }
 *       return { draftId: result.data.draftId, versionId: result.data.versionId }
 *     }
 *
 * SERVER-ONLY:
 *   This module imports 'server-only' and uses the OpenAI API key + Supabase
 *   service role key from environment variables. It must never be imported in
 *   client components or any code included in the browser bundle.
 *
 * WHAT THIS MODULE DOES:
 *   1. Validates required environment variables (Supabase URL/key, OpenAI key).
 *   2. Fetches the writer_handoff row from Supabase.
 *   3. Builds the GPT 2 prompt from the handoff context.
 *   4. Calls the OpenAI API with json_schema response enforcement.
 *   5. Parses and validates the response JSON.
 *   6. Persists the result to: article_drafts, article_versions.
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

import { GPT2_SYSTEM_PROMPT } from '@/lib/ai/gpt2-system'
import { GPT2_TEST_SCHEMA } from '@/lib/ai/gpt2-schema'

// ─── Result types ─────────────────────────────────────────────────────────────

export interface Gpt2RunSuccess {
  ok: true
  data: {
    draftId: string
    versionId: string
    title: string | null
    slug: string | null
    model: string | null
    contentRequestId: string
    writerHandoffId: string
  }
}

export interface Gpt2RunFailure {
  ok: false
  error: string
  /** Optional extra details for server-side logging. */
  details?: string | null
  /** Phase of the pipeline where the failure occurred. */
  phase: 'env' | 'fetch_handoff' | 'openai' | 'parse' | 'persist_draft' | 'persist_version'
}

export type Gpt2RunResult = Gpt2RunSuccess | Gpt2RunFailure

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
      model: process.env.OPENAI_MODEL_GPT2 ?? 'gpt-4.1',
    },
  }
}

// ─── Public action ────────────────────────────────────────────────────────────

/**
 * Run the full GPT 2 Article Writing pipeline for a given writer handoff.
 *
 * @param writerHandoffId  UUID of the writer_handoffs row to process.
 * @param actorId          Optional UUID of the admin user triggering this run.
 *                         Stored for audit/logging (Phase 6). Pass null for automated runs.
 *
 * @returns Gpt2RunResult — discriminated union on the `ok` field.
 */
export async function runGpt2ForWriterHandoff(
  writerHandoffId: string,
  actorId?: string | null,
): Promise<Gpt2RunResult> {
  // ── 1. Resolve environment ─────────────────────────────────────────────────
  const envResult = resolveEnv()
  if (!envResult.ok) {
    return { ok: false, error: envResult.error, phase: 'env' }
  }
  const { supabaseUrl, supabaseServiceRoleKey, openAiApiKey, model } = envResult.env

  // Fresh per-call clients — avoids stale credentials in long-lived serverless containers.
  const supabase = createClient(supabaseUrl, supabaseServiceRoleKey)
  const openai = new OpenAI({ apiKey: openAiApiKey })

  // ── 2. Fetch the writer handoff ────────────────────────────────────────────
  const { data: writerHandoff, error: writerHandoffError } = await supabase
    .from('writer_handoffs')
    .select(`
      id,
      content_request_id,
      article_brief_id,
      handoff_status,
      handoff_summary,
      writing_instructions,
      metadata_guidance,
      image_direction
    `)
    .eq('id', writerHandoffId)
    .single()

  if (writerHandoffError || !writerHandoff) {
    return {
      ok: false,
      error: 'Failed to load writer handoff from Supabase.',
      details: writerHandoffError?.message ?? null,
      phase: 'fetch_handoff',
    }
  }

  // ── 3. Build prompt ────────────────────────────────────────────────────────
  const input = `
SYSTEM INSTRUCTIONS:
${GPT2_SYSTEM_PROMPT}

USER INPUT:
${JSON.stringify({
  content_request_id: writerHandoff.content_request_id,
  handoff_id: writerHandoff.id,
  approved_handoff: {
    article_objective: writerHandoff.handoff_summary,
    writing_instructions: writerHandoff.writing_instructions,
    metadata_guidance: writerHandoff.metadata_guidance,
    image_direction: writerHandoff.image_direction,
    target_locale: 'en',
  },
})}
`.trim()

  // ── 4. Call OpenAI ─────────────────────────────────────────────────────────
  let parsed: {
    article?: {
      title?: string
      slug?: string
      excerpt?: string
      seo_title?: string
      seo_description?: string
      seo_keywords?: string[]
      target_locale?: string
    }
    body_structured?: unknown
    image_plan?: unknown[]
  } | null = null

  try {
    const response = await openai.responses.create({
      model,
      input,
      text: {
        format: {
          type: 'json_schema',
          name: GPT2_TEST_SCHEMA.name,
          schema: GPT2_TEST_SCHEMA.schema,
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
    return { ok: false, error: 'GPT 2 returned an empty or unparseable response.', phase: 'parse' }
  }

  // ── 5. Persist: article_drafts ─────────────────────────────────────────────
  const { data: upsertedDraft, error: upsertDraftError } = await supabase
    .from('article_drafts')
    .insert({
      content_request_id: writerHandoff.content_request_id,
      article_brief_id: writerHandoff.article_brief_id,
      writer_handoff_id: writerHandoff.id,
      draft_status: 'raw',
      title: parsed.article?.title ?? null,
      slug: parsed.article?.slug ?? null,
      excerpt: parsed.article?.excerpt ?? null,
      body_raw: null,
      body_structured: parsed.body_structured ?? null,
      seo_title: parsed.article?.seo_title ?? null,
      seo_description: parsed.article?.seo_description ?? null,
      seo_keywords: parsed.article?.seo_keywords ?? null,
      featured_image_plan: parsed.image_plan ?? null,
      metadata: {
        target_locale: parsed.article?.target_locale ?? null,
      },
      current_version_number: 1,
      created_by: actorId ?? null,
      updated_by: null,
      last_reviewed_at: null,
      last_reviewed_by: null,
      revision_reason: null,
      layout_id: null,
      payload_hash: null,
      run_id: null,
    })
    .select(`
      id,
      content_request_id,
      article_brief_id,
      writer_handoff_id,
      draft_status,
      title,
      slug
    `)
    .single()

  if (upsertDraftError || !upsertedDraft) {
    return {
      ok: false,
      error: 'GPT 2 ran successfully but failed to save article_drafts.',
      details: upsertDraftError?.message ?? null,
      phase: 'persist_draft',
    }
  }

  // ── 6. Persist: article_versions ──────────────────────────────────────────
  const { data: insertedVersion, error: insertVersionError } = await supabase
    .from('article_versions')
    .insert({
      article_draft_id: upsertedDraft.id,
      version_number: 1,
      version_status: 'raw',
      title: parsed.article?.title ?? null,
      slug: parsed.article?.slug ?? null,
      excerpt: parsed.article?.excerpt ?? null,
      body_raw: null,
      body_structured: parsed.body_structured ?? null,
      seo_title: parsed.article?.seo_title ?? null,
      seo_description: parsed.article?.seo_description ?? null,
      seo_keywords: parsed.article?.seo_keywords ?? null,
      featured_image_plan: parsed.image_plan ?? null,
      metadata: {
        target_locale: parsed.article?.target_locale ?? null,
      },
      version_notes: null,
      created_by: actorId ?? null,
      layout_id: null,
      layout_key_snap: null,
    })
    .select(`
      id,
      article_draft_id,
      version_number,
      version_status,
      title,
      slug
    `)
    .single()

  if (insertVersionError || !insertedVersion) {
    return {
      ok: false,
      error: 'Draft was saved, but saving article_versions failed.',
      details: insertVersionError?.message ?? null,
      phase: 'persist_version',
    }
  }

  // ── 7. Return success ──────────────────────────────────────────────────────
  return {
    ok: true,
    data: {
      draftId: upsertedDraft.id,
      versionId: insertedVersion.id,
      title: upsertedDraft.title,
      slug: upsertedDraft.slug,
      model,
      contentRequestId: writerHandoff.content_request_id,
      writerHandoffId: writerHandoff.id,
    },
  }
}
