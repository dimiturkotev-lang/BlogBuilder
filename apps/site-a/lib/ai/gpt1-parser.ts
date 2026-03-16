/**
 * apps/site-a/lib/ai/gpt1-parser.ts
 *
 * Runtime parser + normalizer for GPT 1 responses.
 *
 * Why this exists:
 * - OpenAI strict schema guarantees shape, but we still need post-parse safeguards
 *   for editorial quality and anti-duplication between handoff fields.
 * - We also accept legacy aliases so historical prompt/schema drift does not break
 *   ingestion when a response uses older field names.
 */

const SEARCH_INTENT_VALUES = new Set([
  'informational',
  'commercial',
  'transactional',
  'navigational',
  'comparison',
])

const CONTENT_GOAL_VALUES = new Set([
  'informational',
  'commercial',
  'transactional',
  'navigational',
])

const CLAIM_CONFIDENCE_VALUES = new Set(['high', 'medium', 'low'])
const CLAIM_TYPE_VALUES = new Set(['factual', 'statistical', 'opinion', 'expert_quote'])
const STRUCTURE_VALUES = new Set(['standard_article', 'listicle', 'comparison', 'how_to'])

export interface Gpt1NormalizedBrief {
  overview_summary: string
  article_goal: string
  audience: string
  search_intent: string | null
  primary_keyword: string
  secondary_keywords: string[]
  angle: string
  recommended_outline: Array<{ heading: string; description: string | null }>
  questions_to_answer: string[]
  facts_to_include: string[]
  cautions_or_evidence_gaps: string[]
  source_summary: string
  claim_verification_summary: string
  content_goal: string
  suggested_word_count: number | null
  tone: string | null
  competing_urls: string[]
  brief_notes: string | null
}

export interface Gpt1NormalizedSource {
  url: string
  title: string
  domain: string | null
  relevance_score: number | null
  source_type: string | null
  excerpt: string | null
  date_published: string | null
  is_primary: boolean
  notes: string | null
}

export interface Gpt1NormalizedClaim {
  claim_text: string
  source_url: string
  confidence: string | null
  claim_type: string | null
  needs_verification: boolean
}

export interface Gpt1OperationalInstructions {
  must_cover: string[]
  must_avoid: string[]
  execution_rules: string[]
}

export interface Gpt1NormalizedHandoff {
  writer_brief: string
  operational_instructions: Gpt1OperationalInstructions
  preferred_structure: string | null
  target_length: number | null
  target_locale: string
  image_direction: string | null
}

export interface Gpt1NormalizedPayload {
  contract_version: number
  agent: 'gpt1'
  content_request_id: string
  generated_at: string
  run_id: string
  brief: Gpt1NormalizedBrief
  sources: Gpt1NormalizedSource[]
  claims: Gpt1NormalizedClaim[]
  handoff: Gpt1NormalizedHandoff
}

export type ParseGpt1Result =
  | { ok: true; data: Gpt1NormalizedPayload }
  | { ok: false; error: string; details?: string }

function asObject(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

function asString(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null
}

function asNullableString(value: unknown): string | null {
  if (value === null || value === undefined) return null
  return asString(value)
}

function asNumberOrNull(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  const cleaned = value
    .map((item) => asString(item))
    .filter((item): item is string => Boolean(item))
  return Array.from(new Set(cleaned))
}

function normalizeOutline(value: unknown): Array<{ heading: string; description: string | null }> {
  if (!Array.isArray(value)) return []
  const items = value
    .map((item) => {
      const obj = asObject(item)
      if (!obj) return null
      const heading = asString(obj.heading)
      if (!heading) return null
      return {
        heading,
        description: asNullableString(obj.description),
      }
    })
    .filter((item): item is { heading: string; description: string | null } => Boolean(item))

  return items
}

function clampLocale(value: string | null): string {
  if (!value) return 'en'
  return /^[a-z]{2,3}(-[A-Z]{2,3})?$/.test(value) ? value : 'en'
}

function wordCount(value: string): number {
  return value.trim() ? value.trim().split(/\s+/).length : 0
}

function wordSet(value: string): Set<string> {
  return new Set(
    value
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((token) => token.length > 2),
  )
}

function overlapRatio(a: string, b: string): number {
  const aSet = wordSet(a)
  const bSet = wordSet(b)
  if (aSet.size === 0 || bSet.size === 0) return 0

  let intersection = 0
  for (const token of aSet) {
    if (bSet.has(token)) intersection += 1
  }

  return intersection / Math.min(aSet.size, bSet.size)
}

function ensureDistinctWriterBrief(
  writerBrief: string,
  operationalInstructionsText: string,
  brief: Gpt1NormalizedBrief,
): string {
  const duplicateLike = overlapRatio(writerBrief, operationalInstructionsText) >= 0.72
  if (!duplicateLike && wordCount(writerBrief) <= 100) return writerBrief

  const fallback = [
    `Write a ${brief.content_goal} article about ${brief.primary_keyword} for ${brief.audience}.`,
    `Keep the angle on: ${brief.angle}.`,
    `Target ${brief.suggested_word_count ?? 1200} words with a ${brief.tone ?? 'clear, practical'} tone.`,
    'Follow operational instructions for must-cover and must-avoid items.',
  ].join(' ')

  return fallback
    .split(/\s+/)
    .slice(0, 100)
    .join(' ')
}

function toOperationalInstructionText(value: Gpt1OperationalInstructions): string {
  const sections: string[] = []
  if (value.must_cover.length) {
    sections.push(`MUST COVER:\n${value.must_cover.map((item) => `- ${item}`).join('\n')}`)
  }
  if (value.must_avoid.length) {
    sections.push(`MUST AVOID:\n${value.must_avoid.map((item) => `- ${item}`).join('\n')}`)
  }
  if (value.execution_rules.length) {
    sections.push(`EXECUTION RULES:\n${value.execution_rules.map((item) => `- ${item}`).join('\n')}`)
  }
  return sections.join('\n\n')
}

function buildFallbackQuestions(outline: Array<{ heading: string; description: string | null }>): string[] {
  return outline.slice(0, 6).map((item) => `How should the article address ${item.heading.toLowerCase()}?`)
}

function buildFallbackFacts(claims: Gpt1NormalizedClaim[]): string[] {
  return claims.slice(0, 8).map((claim) => claim.claim_text)
}

function buildFallbackCautions(claims: Gpt1NormalizedClaim[]): string[] {
  const cautions = claims
    .filter((claim) => claim.needs_verification)
    .slice(0, 6)
    .map((claim) => `Verify before publishing: ${claim.claim_text}`)

  if (cautions.length === 0) {
    cautions.push('Cross-check model-dependent specs against official product documentation before publication.')
  }

  return cautions
}

export function parseGpt1Response(raw: unknown): ParseGpt1Result {
  const root = asObject(raw)
  if (!root) {
    return { ok: false, error: 'GPT 1 response is not a JSON object.' }
  }

  const briefRaw = asObject(root.brief)
  const handoffRaw = asObject(root.handoff)
  if (!briefRaw || !handoffRaw) {
    return { ok: false, error: 'GPT 1 response is missing brief or handoff objects.' }
  }

  const sourceRows = Array.isArray(root.sources) ? root.sources : []
  const claimRows = Array.isArray(root.claims) ? root.claims : []

  const sources: Gpt1NormalizedSource[] = sourceRows
    .map((row) => {
      const source = asObject(row)
      if (!source) return null
      const url = asString(source.url)
      const title = asString(source.title)
      if (!url || !title) return null

      return {
        url,
        title,
        domain: asNullableString(source.domain),
        relevance_score: asNumberOrNull(source.relevance_score),
        source_type: asNullableString(source.source_type),
        excerpt: asNullableString(source.excerpt),
        date_published: asNullableString(source.date_published),
        is_primary: Boolean(source.is_primary),
        notes: asNullableString(source.notes),
      }
    })
    .filter((row): row is Gpt1NormalizedSource => Boolean(row))

  const sourceUrlSet = new Set(sources.map((source) => source.url))

  const claims: Gpt1NormalizedClaim[] = claimRows
    .map((row) => {
      const claim = asObject(row)
      if (!claim) return null

      const claim_text = asString(claim.claim_text)
      const source_url = asString(claim.source_url)
      if (!claim_text || !source_url || !sourceUrlSet.has(source_url)) return null

      const confidenceCandidate = asNullableString(claim.confidence)
      const claimTypeCandidate = asNullableString(claim.claim_type)

      return {
        claim_text,
        source_url,
        confidence: confidenceCandidate && CLAIM_CONFIDENCE_VALUES.has(confidenceCandidate)
          ? confidenceCandidate
          : null,
        claim_type: claimTypeCandidate && CLAIM_TYPE_VALUES.has(claimTypeCandidate)
          ? claimTypeCandidate
          : null,
        needs_verification: Boolean(claim.needs_verification),
      }
    })
    .filter((row): row is Gpt1NormalizedClaim => Boolean(row))

  const overview_summary = asString(briefRaw.overview_summary)
  const article_goal = asString(briefRaw.article_goal)
  const audience = asString(briefRaw.audience) ?? asString(briefRaw.target_audience)
  const primary_keyword = asString(briefRaw.primary_keyword)
  const angle = asString(briefRaw.angle) ?? asString(briefRaw.editorial_angle)

  const contentGoalCandidate = asString(briefRaw.content_goal)
  const content_goal =
    contentGoalCandidate && CONTENT_GOAL_VALUES.has(contentGoalCandidate)
      ? contentGoalCandidate
      : 'informational'

  const searchIntentCandidate = asNullableString(briefRaw.search_intent)
  const search_intent =
    searchIntentCandidate && SEARCH_INTENT_VALUES.has(searchIntentCandidate)
      ? searchIntentCandidate
      : null

  const secondary_keywords = asStringArray(briefRaw.secondary_keywords)
  const recommended_outline = normalizeOutline(briefRaw.recommended_outline)

  let questions_to_answer = asStringArray(briefRaw.questions_to_answer)
  if (questions_to_answer.length === 0) {
    questions_to_answer = asStringArray(briefRaw.key_questions_to_answer)
  }
  if (questions_to_answer.length === 0) {
    questions_to_answer = asStringArray(briefRaw.key_questions)
  }

  let facts_to_include = asStringArray(briefRaw.facts_to_include)
  if (facts_to_include.length === 0) {
    facts_to_include = asStringArray(briefRaw.important_facts_to_include)
  }

  let cautions_or_evidence_gaps = asStringArray(briefRaw.cautions_or_evidence_gaps)
  if (cautions_or_evidence_gaps.length === 0) {
    cautions_or_evidence_gaps = asStringArray(briefRaw.cautions_or_unverified_areas)
  }

  if (questions_to_answer.length === 0) {
    questions_to_answer = buildFallbackQuestions(recommended_outline)
  }
  if (facts_to_include.length === 0) {
    facts_to_include = buildFallbackFacts(claims)
  }
  if (cautions_or_evidence_gaps.length === 0) {
    cautions_or_evidence_gaps = buildFallbackCautions(claims)
  }

  const source_summary =
    asString(briefRaw.source_summary) ??
    `Research packet includes ${sources.length} source${sources.length === 1 ? '' : 's'} with a mix of official and third-party material.`

  const claim_verification_summary =
    asString(briefRaw.claim_verification_summary) ??
    `Extracted ${claims.length} claim${claims.length === 1 ? '' : 's'}; ${claims.filter((claim) => claim.needs_verification).length} require explicit manual verification.`

  if (!overview_summary || !article_goal || !audience || !primary_keyword || !angle) {
    return {
      ok: false,
      error: 'GPT 1 response is missing required brief fields.',
      details: 'Required: overview_summary, article_goal, audience, primary_keyword, angle',
    }
  }

  if (wordCount(overview_summary) < 55) {
    return {
      ok: false,
      error: 'GPT 1 overview_summary is too thin.',
      details: 'Expected at least ~55 words for an editorial research synthesis.',
    }
  }

  if (recommended_outline.length < 4 || questions_to_answer.length < 4 || facts_to_include.length < 4 || cautions_or_evidence_gaps.length < 2) {
    return {
      ok: false,
      error: 'GPT 1 response did not provide enough structured editorial depth.',
      details: 'Need >=4 outline sections, >=4 questions, >=4 facts, >=2 cautions.',
    }
  }

  if (sources.length < 3) {
    return {
      ok: false,
      error: 'GPT 1 response has insufficient sources.',
      details: 'At least 3 valid sources with URLs and titles are required.',
    }
  }

  const writer_brief_candidate = asString(handoffRaw.writer_brief)
  const target_locale = clampLocale(asNullableString(handoffRaw.target_locale))

  const operationalRaw = asObject(handoffRaw.operational_instructions)
  const operational_instructions: Gpt1OperationalInstructions = {
    must_cover: asStringArray(operationalRaw?.must_cover),
    must_avoid: asStringArray(operationalRaw?.must_avoid),
    execution_rules: asStringArray(operationalRaw?.execution_rules),
  }

  if (
    operational_instructions.must_cover.length === 0
    && operational_instructions.must_avoid.length === 0
    && operational_instructions.execution_rules.length === 0
  ) {
    const legacyMustInclude = asStringArray(handoffRaw.must_include)
    const legacyMustAvoid = asStringArray(handoffRaw.must_avoid)
    operational_instructions.must_cover = legacyMustInclude
    operational_instructions.must_avoid = legacyMustAvoid
  }

  const operationalText = toOperationalInstructionText(operational_instructions)
  if (!operationalText) {
    return {
      ok: false,
      error: 'GPT 1 handoff is missing operational_instructions content.',
      details: 'At least one must_cover, must_avoid, or execution_rules item is required.',
    }
  }

  const brief: Gpt1NormalizedBrief = {
    overview_summary,
    article_goal,
    audience,
    search_intent,
    primary_keyword,
    secondary_keywords,
    angle,
    recommended_outline,
    questions_to_answer,
    facts_to_include,
    cautions_or_evidence_gaps,
    source_summary,
    claim_verification_summary,
    content_goal,
    suggested_word_count: asNumberOrNull(briefRaw.suggested_word_count),
    tone: asNullableString(briefRaw.tone),
    competing_urls: asStringArray(briefRaw.competing_urls),
    brief_notes: asNullableString(briefRaw.brief_notes),
  }

  const writer_brief = ensureDistinctWriterBrief(
    writer_brief_candidate ?? 'Prepare a structured article draft from the approved brief and operational instructions.',
    operationalText,
    brief,
  )

  if (wordCount(writer_brief) > 100) {
    return {
      ok: false,
      error: 'GPT 1 writer_brief exceeds 100-word limit.',
      details: `Current length: ${wordCount(writer_brief)} words.`,
    }
  }

  const preferredStructureCandidate = asNullableString(handoffRaw.preferred_structure)

  const handoff: Gpt1NormalizedHandoff = {
    writer_brief,
    operational_instructions,
    preferred_structure: preferredStructureCandidate && STRUCTURE_VALUES.has(preferredStructureCandidate)
      ? preferredStructureCandidate
      : null,
    target_length: asNumberOrNull(handoffRaw.target_length),
    target_locale,
    image_direction: asNullableString(handoffRaw.image_direction),
  }

  const content_request_id = asString(root.content_request_id)
  const generated_at = asString(root.generated_at)
  const run_id = asString(root.run_id)
  const contract_version = typeof root.contract_version === 'number' ? root.contract_version : 1
  const agent = asString(root.agent)

  if (!content_request_id || !generated_at || !run_id || agent !== 'gpt1') {
    return {
      ok: false,
      error: 'GPT 1 response is missing required top-level metadata fields.',
      details: 'Required: content_request_id, generated_at, run_id, agent="gpt1".',
    }
  }

  return {
    ok: true,
    data: {
      contract_version,
      agent: 'gpt1',
      content_request_id,
      generated_at,
      run_id,
      brief,
      sources,
      claims,
      handoff,
    },
  }
}
