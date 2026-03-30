'use server'

/**
 * app/admin/actions/translate-with-ai.ts
 *
 * Phase 10 server action — AI translation prefill.
 *
 * Loads the source article version fields, sends them to OpenAI for translation,
 * and returns the translated field values. Does NOT save to the database — the
 * user reviews and saves manually via the existing save action.
 */

import { requireAdminSession, AdminAuthError } from '@/lib/admin/require-admin-session'
import { createClient } from '@supabase/supabase-js'
import OpenAI from 'openai'
import { flattenBodyStructuredToText } from '@/lib/admin/translation'

// ─── Input / Output ──────────────────────────────────────────────────────────

export interface TranslateWithAiInput {
  versionId: string
  locale: string
}

export interface TranslatedFields {
  title: string
  slug: string
  excerpt: string
  bodyText: string
  seoTitle: string
  seoDescription: string
  seoKeywordsRaw: string
}

export type TranslateWithAiResult =
  | { ok: true; fields: TranslatedFields }
  | { ok: false; error: string; phase: 'auth' | 'validation' | 'db' | 'openai' | 'parse' }

// ─── Locale labels ───────────────────────────────────────────────────────────

const LOCALE_LABELS: Record<string, string> = {
  pl: 'Polish',
  de: 'German',
  fr: 'French',
  es: 'Spanish',
}

// ─── Action ──────────────────────────────────────────────────────────────────

export async function translateWithAi(
  input: TranslateWithAiInput,
): Promise<TranslateWithAiResult> {
  // ── Auth ──────────────────────────────────────────────────────────────────
  try {
    await requireAdminSession()
  } catch (err) {
    const message = err instanceof AdminAuthError ? err.message : 'Authentication failed.'
    return { ok: false, error: message, phase: 'auth' }
  }

  // ── Validation ────────────────────────────────────────────────────────────

  const versionId = input.versionId?.trim()
  if (!versionId) {
    return { ok: false, error: 'Missing version ID.', phase: 'validation' }
  }

  const locale = input.locale?.trim()
  if (!locale) {
    return { ok: false, error: 'Missing locale.', phase: 'validation' }
  }

  const localeName = LOCALE_LABELS[locale] ?? locale

  // ── Environment ──────────────────────────────────────────────────────────

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY
  const openAiApiKey = process.env.OPENAI_API_KEY?.trim()

  if (!supabaseUrl || !serviceKey) {
    return { ok: false, error: 'Missing Supabase environment variables.', phase: 'db' }
  }
  if (!openAiApiKey) {
    return { ok: false, error: 'Missing OPENAI_API_KEY environment variable.', phase: 'openai' }
  }

  // ── Load source version ──────────────────────────────────────────────────

  const supabase = createClient(supabaseUrl, serviceKey)

  const { data: version, error: versionError } = await supabase
    .from('article_versions')
    .select('title, slug, excerpt, body_structured, seo_title, seo_description, seo_keywords')
    .eq('id', versionId)
    .single()

  if (versionError || !version) {
    return { ok: false, error: 'Failed to load source article version.', phase: 'db' }
  }

  const sourceBodyText = flattenBodyStructuredToText(version.body_structured)
  const sourceKeywords = (version.seo_keywords as string[] | null) ?? []

  // ── Build prompt ─────────────────────────────────────────────────────────

  const sourcePayload = {
    title: version.title as string,
    slug: version.slug as string,
    excerpt: (version.excerpt as string | null) ?? '',
    body_text: sourceBodyText,
    seo_title: (version.seo_title as string | null) ?? '',
    seo_description: (version.seo_description as string | null) ?? '',
    seo_keywords: sourceKeywords,
  }

  const systemPrompt = [
    `You are a professional translator. Translate the provided article fields from the source language into ${localeName} (locale: ${locale}).`,
    '',
    'Rules:',
    '- Preserve the meaning, tone, and structure of the original text.',
    '- The slug must be URL-safe: lowercase letters, numbers, and hyphens only. Transliterate or adapt the original slug into the target language.',
    '- SEO keywords should be translated individually, keeping them relevant for the target market.',
    '- Do not add, remove, or editorialize content. Translate faithfully.',
    '- Return only a JSON object with these exact keys: title, slug, excerpt, body_text, seo_title, seo_description, seo_keywords.',
    '- seo_keywords must be a JSON array of strings.',
    '- All other values must be strings.',
  ].join('\n')

  const userMessage = [
    'Translate the following article fields:',
    '',
    JSON.stringify(sourcePayload, null, 2),
  ].join('\n')

  // ── Call OpenAI ──────────────────────────────────────────────────────────

  const model = process.env.OPENAI_MODEL_GPT2?.trim() || 'gpt-4.1'
  const openai = new OpenAI({ apiKey: openAiApiKey })

  let responseText: string | null = null
  try {
    const response = await openai.responses.create({
      model,
      instructions: systemPrompt,
      input: userMessage,
      text: {
        format: {
          type: 'json_schema',
          name: 'translation_output',
          schema: TRANSLATION_SCHEMA,
          strict: true,
        },
      },
    })
    responseText = response.output_text ?? null
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Unknown OpenAI error'
    return { ok: false, error: `OpenAI request failed: ${message}`, phase: 'openai' }
  }

  if (!responseText) {
    return { ok: false, error: 'OpenAI returned an empty response.', phase: 'parse' }
  }

  // ── Parse response ───────────────────────────────────────────────────────

  let parsed: Record<string, unknown>
  try {
    parsed = JSON.parse(responseText)
  } catch {
    return { ok: false, error: 'OpenAI response is not valid JSON.', phase: 'parse' }
  }

  const title = asString(parsed.title)
  const slug = asString(parsed.slug)
  const bodyText = asString(parsed.body_text)

  if (!title || !slug || !bodyText) {
    return { ok: false, error: 'OpenAI response is missing required fields (title, slug, body_text).', phase: 'parse' }
  }

  const keywords = Array.isArray(parsed.seo_keywords)
    ? parsed.seo_keywords.filter((k): k is string => typeof k === 'string' && k.trim().length > 0)
    : []

  return {
    ok: true,
    fields: {
      title,
      slug,
      excerpt: asString(parsed.excerpt) ?? '',
      bodyText,
      seoTitle: asString(parsed.seo_title) ?? '',
      seoDescription: asString(parsed.seo_description) ?? '',
      seoKeywordsRaw: keywords.join(', '),
    },
  }
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

function asString(value: unknown): string {
  if (typeof value !== 'string') return ''
  return value.trim()
}

// ─── JSON Schema for structured output ───────────────────────────────────────

const TRANSLATION_SCHEMA = {
  type: 'object' as const,
  properties: {
    title: { type: 'string' as const },
    slug: { type: 'string' as const },
    excerpt: { type: 'string' as const },
    body_text: { type: 'string' as const },
    seo_title: { type: 'string' as const },
    seo_description: { type: 'string' as const },
    seo_keywords: {
      type: 'array' as const,
      items: { type: 'string' as const },
    },
  },
  required: ['title', 'slug', 'excerpt', 'body_text', 'seo_title', 'seo_description', 'seo_keywords'],
  additionalProperties: false,
}
