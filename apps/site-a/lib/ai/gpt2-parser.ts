/**
 * apps/site-a/lib/ai/gpt2-parser.ts
 *
 * Runtime parser/normalizer for GPT 2 responses.
 *
 * Why this exists:
 * - OpenAI schema mode protects structure but transport/output shapes can vary.
 * - We preserve rich body_structured and image_plan payloads instead of flattening.
 * - We apply minimal safety normalization before persistence.
 */

export interface Gpt2ParsedPayload {
  contract_version: number
  agent: 'gpt2'
  content_request_id: string
  handoff_id: string
  generated_at: string
  run_id: string
  article: {
    title: string
    slug: string
    excerpt: string
    seo_title: string
    seo_description: string
    seo_keywords: string[]
    target_locale: string
    version_notes: string | null
  }
  body_structured: {
    schema_version: number
    layout_hint: string | null
    blocks: Array<{
      id: string
      type: string
      slot: string
      order: number
      data: Record<string, unknown>
    }>
  }
  image_plan: Array<{
    ref: string
    purpose: string
    description: string
    suggested_slot: string | null
    aspect_ratio: string | null
    style_note: string | null
    alt_text_suggestion: string | null
    caption_suggestion: string | null
  }>
}

export type ParseGpt2Result =
  | { ok: true; data: Gpt2ParsedPayload }
  | { ok: false; error: string; details?: string }

function asObject(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

function asString(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null
}

function asNullableString(value: unknown): string | null {
  if (value == null) return null
  return asString(value)
}

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return value
    .map((v) => asString(v))
    .filter((v): v is string => Boolean(v))
}

/**
 * Safely extract structured JSON from Responses API output variants.
 */
export function extractStructuredJsonPayload(response: unknown): unknown | null {
  const r = response as {
    output_text?: unknown
    output?: Array<{
      type?: string
      content?: Array<{
        type?: string
        text?: unknown
        parsed?: unknown
        json?: unknown
      }>
    }>
  }

  if (typeof r.output_text === 'string' && r.output_text.trim().length > 0) {
    try {
      return JSON.parse(r.output_text)
    } catch {
      // Fall through to content inspection.
    }
  }

  if (!Array.isArray(r.output)) return null

  for (const item of r.output) {
    if (item?.type !== 'message' || !Array.isArray(item.content)) continue

    for (const content of item.content) {
      if (content == null || typeof content !== 'object') continue

      if (content.type === 'output_text') {
        if (content.parsed && typeof content.parsed === 'object') {
          return content.parsed
        }
        if (typeof content.text === 'string' && content.text.trim().length > 0) {
          try {
            return JSON.parse(content.text)
          } catch {
            // keep scanning
          }
        }
      }

      if ('json' in content && content.json && typeof content.json === 'object') {
        return content.json
      }
    }
  }

  return null
}

function normalizeBodyStructured(raw: unknown): Gpt2ParsedPayload['body_structured'] | null {
  const obj = asObject(raw)
  if (!obj) return null

  const blocksRaw = Array.isArray(obj.blocks)
    ? obj.blocks
    : Array.isArray(obj.sections)
      ? obj.sections
      : null
  if (!blocksRaw) return null

  const blocks: Gpt2ParsedPayload['body_structured']['blocks'] = []
  let order = 1

  for (const row of blocksRaw) {
    const block = asObject(row)
    if (!block) continue

    const id = asString(block.id) ?? `b_${Math.random().toString(36).slice(2, 12)}`
    const type = asString(block.type) ?? 'paragraph'
    const slot = asString(block.slot) ?? 'body'
    const data = asObject(block.data) ?? {}

    blocks.push({
      id,
      type,
      slot,
      order,
      data,
    })
    order += 1
  }

  if (blocks.length === 0) return null

  return {
    schema_version: 1,
    layout_hint: asNullableString(obj.layout_hint),
    blocks,
  }
}

function normalizeImagePlan(raw: unknown): Gpt2ParsedPayload['image_plan'] {
  if (!Array.isArray(raw)) return []

  const refs = new Set<string>()
  const rows: Gpt2ParsedPayload['image_plan'] = []

  for (const item of raw) {
    const obj = asObject(item)
    if (!obj) continue

    const ref = asString(obj.ref)
    const purpose = asString(obj.purpose)
    const description = asString(obj.description)
    if (!ref || !purpose || !description) continue
    if (refs.has(ref)) continue

    refs.add(ref)
    rows.push({
      ref,
      purpose,
      description,
      suggested_slot: asNullableString(obj.suggested_slot),
      aspect_ratio: asNullableString(obj.aspect_ratio),
      style_note: asNullableString(obj.style_note),
      alt_text_suggestion: asNullableString(obj.alt_text_suggestion),
      caption_suggestion: asNullableString(obj.caption_suggestion),
    })
  }

  return rows
}

export function parseGpt2Response(raw: unknown): ParseGpt2Result {
  const root = asObject(raw)
  if (!root) {
    return { ok: false, error: 'GPT 2 response is not a JSON object.' }
  }

  const article = asObject(root.article)
  if (!article) {
    return { ok: false, error: 'GPT 2 response is missing article object.' }
  }

  const title = asString(article.title)
  const slug = asString(article.slug)
  const excerpt = asString(article.excerpt)
  const seo_title = asString(article.seo_title)
  const seo_description = asString(article.seo_description)
  const target_locale = asString(article.target_locale)
  if (!title || !slug || !excerpt || !seo_title || !seo_description || !target_locale) {
    return {
      ok: false,
      error: 'GPT 2 response is missing required article fields.',
      details: 'Required: title, slug, excerpt, seo_title, seo_description, target_locale.',
    }
  }

  const body_structured = normalizeBodyStructured(root.body_structured)
  if (!body_structured) {
    return {
      ok: false,
      error: 'GPT 2 response has invalid body_structured payload.',
      details: 'Expected object with blocks/sections array and block objects.',
    }
  }

  const content_request_id = asString(root.content_request_id)
  const handoff_id = asString(root.handoff_id)
  const generated_at = asString(root.generated_at)
  const run_id = asString(root.run_id)
  const agent = asString(root.agent)

  if (!content_request_id || !handoff_id || !generated_at || !run_id || agent !== 'gpt2') {
    return {
      ok: false,
      error: 'GPT 2 response is missing required top-level metadata.',
      details: 'Required: content_request_id, handoff_id, generated_at, run_id, agent="gpt2".',
    }
  }

  const contract_version = typeof root.contract_version === 'number' ? root.contract_version : 1

  return {
    ok: true,
    data: {
      contract_version,
      agent: 'gpt2',
      content_request_id,
      handoff_id,
      generated_at,
      run_id,
      article: {
        title,
        slug,
        excerpt,
        seo_title,
        seo_description,
        seo_keywords: asStringArray(article.seo_keywords),
        target_locale,
        version_notes: asNullableString(article.version_notes),
      },
      // Preserve rich, canonical structured body for editorial and rendering pipeline.
      body_structured,
      image_plan: normalizeImagePlan(root.image_plan),
    },
  }
}
