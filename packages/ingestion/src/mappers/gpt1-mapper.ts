/**
 * GPT 1 → Supabase row mapper.
 *
 * Converts a validated Gpt1Payload into plain DB insert objects.
 * No Supabase client dependency — the caller provides the client.
 *
 * FK resolution (sources → claims via URL→id) must be done by the caller
 * after source rows are inserted; the mapper returns a factory function
 * that accepts the resolved URL→id map at claim-build time.
 *
 * Insertion order (FK constraints):
 *   1. article_briefs
 *   2. sources (FK: article_briefs.id)
 *   3. claims  (FK: sources.id + article_briefs.id)
 *   4. writer_handoffs (FK: article_briefs.id + content_requests.id)
 */

import type { Gpt1Claim, Gpt1Handoff, Gpt1Payload, Gpt1Source } from '../types/index.js'

// ─── DB row shape types ────────────────────────────────────────────────────────
// These match the actual Supabase column names established in Phase 1-2 migrations.

type DbSourceType = 'web' | 'academic' | 'press_release' | 'social' | 'internal' | 'other'
type DbClaimType = 'fact' | 'statistic' | 'insight' | 'opinion' | 'example' | 'quote'
type DbSearchIntent = 'informational' | 'commercial' | 'transactional' | 'navigational' | 'comparison'

export interface ArticleBriefInsert {
  content_request_id: string
  brief_status: 'draft'
  angle: string | null
  audience: string | null
  search_intent: DbSearchIntent | null
  brief_summary: string
  /**
   * Structured JSONB storing the richer editorial brief content that does not have
   * dedicated columns in article_briefs. Schema:
   *   { article_goal, key_questions, recommended_outline, important_facts, cautions,
   *     source_summary, claim_verification_summary }
   * Previously typed as string[] (key_questions only). Updated for V2 contract.
   */
  key_takeaways: Record<string, unknown>
  seo_direction: string
  /**
   * SHA-256 hex digest of content-meaningful GPT 1 payload fields.
   * Set by the orchestrator after computing `computeGpt1Fingerprint`.
   * NULL on rows ingested before this field was introduced.
   * Used by the idempotency check to detect duplicate retries.
   */
  payload_hash?: string | null
  /**
   * Caller-supplied external run identifier for the GPT 1 generation.
   * Optional. When present, the orchestrator also matches on this value
   * to detect duplicate retries even for non-deterministic AI outputs.
   */
  run_id?: string | null
}

export interface SourceInsert {
  article_brief_id: string
  source_type: DbSourceType
  title: string
  url: string | null
  publisher: string | null
  published_at: string | null
  source_notes: string | null
  credibility_status: 'unreviewed'
}

export interface ClaimInsert {
  article_brief_id: string
  primary_source_id: string | null
  claim_text: string
  claim_type: DbClaimType
  verification_status: 'unverified'
  evidence_notes: string | null
  display_order: number
}

export interface WriterHandoffInsert {
  content_request_id: string
  article_brief_id: string
  handoff_status: 'draft'
  handoff_summary: string
  writing_instructions: string | null
  metadata_guidance: Record<string, unknown>
  /** V2: Image strategy description. Stored from handoff.image_direction. */
  image_direction: string | null
}

// ─── Mapping helpers ───────────────────────────────────────────────────────────

function mapSourceType(gptType: string | undefined): DbSourceType {
  const map: Record<string, DbSourceType> = {
    article: 'web',
    study: 'academic',
    product_page: 'web',
    forum: 'social',
    other: 'other',
  }
  return (gptType && map[gptType]) ? map[gptType]! : 'web'
}

function mapClaimType(gptType: string | undefined): DbClaimType {
  const map: Record<string, DbClaimType> = {
    factual: 'fact',
    statistical: 'statistic',
    opinion: 'opinion',
    expert_quote: 'quote',
  }
  return (gptType && map[gptType]) ? map[gptType]! : 'fact'
}

function extractDomain(url: string): string | null {
  try {
    return new URL(url).hostname
  } catch {
    return null
  }
}

function buildSourceNotes(s: Gpt1Source): string | null {
  const parts: string[] = []
  if (s.excerpt) parts.push(`Excerpt: ${s.excerpt}`)
  if (s.is_primary) parts.push('Flagged as primary source.')
  if (typeof s.relevance_score === 'number') parts.push(`Relevance score: ${s.relevance_score}`)
  if (s.notes) parts.push(`Notes: ${s.notes}`)
  return parts.length ? parts.join('\n') : null
}

function buildEvidenceNotes(c: Gpt1Claim): string | null {
  const parts: string[] = []
  if (c.confidence) parts.push(`GPT confidence: ${c.confidence}`)
  if (c.needs_verification) parts.push('Flagged for verification before editorial sign-off.')
  return parts.length ? parts.join('\n') : null
}

function buildWritingInstructions(
  mustInclude: string[] | undefined,
  mustAvoid: string[] | undefined,
): string | null {
  const sections: string[] = []
  if (mustInclude?.length) {
    sections.push('MUST INCLUDE:\n' + mustInclude.map((s) => `• ${s}`).join('\n'))
  }
  if (mustAvoid?.length) {
    sections.push('MUST AVOID:\n' + mustAvoid.map((s) => `• ${s}`).join('\n'))
  }
  return sections.length ? sections.join('\n\n') : null
}

function buildSeoDirection(brief: Gpt1Payload['brief']): string {
  const lines: string[] = []
  lines.push(`Primary keyword: ${brief.primary_keyword}`)
  if (brief.secondary_keywords?.length) {
    lines.push(`Secondary keywords: ${brief.secondary_keywords.join(', ')}`)
  }
  if (brief.tone) lines.push(`Tone: ${brief.tone}`)
  if (brief.suggested_word_count) lines.push(`Target word count: ${brief.suggested_word_count}`)
  if (brief.competing_urls?.length) {
    lines.push(`Competing URLs:\n${brief.competing_urls.map((u) => `  ${u}`).join('\n')}`)
  }
  if (brief.brief_notes) lines.push(`Notes: ${brief.brief_notes}`)
  return lines.join('\n')
}

// ─── Public mapper functions ───────────────────────────────────────────────────

/** Map Gpt1Payload.brief → article_briefs insert object. */
export function mapGpt1Brief(payload: Gpt1Payload): ArticleBriefInsert {
  const { brief } = payload
  return {
    content_request_id: payload.content_request_id,
    brief_status: 'draft',
    // V2: overview_summary → brief_summary (was: brief.topic — just the topic string)
    brief_summary: brief.overview_summary ?? brief.topic,
    // V2: editorial_angle → angle (was: brief.content_goal — a classification enum!)
    angle: brief.editorial_angle ?? null,
    audience: brief.target_audience ?? null,
    search_intent: (brief.search_intent as DbSearchIntent) ?? null,
    // Structured JSONB: stores the richer editorial fields without new DB columns.
    // Previously this was key_questions: string[] only. Now a rich object.
    key_takeaways: {
      article_goal: brief.article_goal ?? null,
      key_questions: brief.key_questions_to_answer ?? brief.key_questions ?? [],
      recommended_outline: brief.recommended_outline ?? [],
      important_facts: brief.important_facts_to_include ?? [],
      cautions: brief.cautions_or_unverified_areas ?? [],
      source_summary: brief.source_summary ?? null,
      claim_verification_summary: brief.claim_verification_summary ?? null,
    },
    seo_direction: buildSeoDirection(brief),
  }
}

/** Map one Gpt1Source → sources insert object (caller supplies article_brief_id). */
export function mapGpt1Source(source: Gpt1Source, briefId: string): SourceInsert {
  return {
    article_brief_id: briefId,
    source_type: mapSourceType(source.source_type),
    title: source.title,
    url: source.url,
    publisher: source.domain ?? extractDomain(source.url),
    published_at: source.date_published ?? null,
    source_notes: buildSourceNotes(source),
    credibility_status: 'unreviewed',
  }
}

/**
 * Map one Gpt1Claim → claims insert object.
 * Caller supplies briefId and the resolved sourceId (URL → source row UUID).
 */
export function mapGpt1Claim(
  claim: Gpt1Claim,
  briefId: string,
  sourceId: string | null,
  displayOrder: number,
): ClaimInsert {
  return {
    article_brief_id: briefId,
    primary_source_id: sourceId,
    claim_text: claim.claim_text,
    claim_type: mapClaimType(claim.claim_type),
    verification_status: 'unverified',
    evidence_notes: buildEvidenceNotes(claim),
    display_order: displayOrder,
  }
}

/** Map Gpt1Payload.handoff → writer_handoffs insert object. */
export function mapGpt1Handoff(
  handoff: Gpt1Handoff,
  payload: Gpt1Payload,
  briefId: string,
): WriterHandoffInsert {
  // V2: use writer_brief as the concise operational handoff summary.
  // V1 fallback: use summary if writer_brief is absent (backwards compatibility).
  // Anti-duplication: writer_brief must NOT repeat the brief's overview_summary.
  // This is enforced by the system prompt; the mapper stores whatever arrives.
  const handoffSummary = handoff.writer_brief ?? handoff.summary ?? ''
  return {
    content_request_id: payload.content_request_id,
    article_brief_id: briefId,
    handoff_status: 'draft',
    handoff_summary: handoffSummary,
    writing_instructions: buildWritingInstructions(handoff.must_include, handoff.must_avoid),
    image_direction: handoff.image_direction ?? null,
    metadata_guidance: {
      content_type: handoff.content_type,
      preferred_structure: handoff.preferred_structure ?? null,
      target_length: handoff.target_length ?? null,
      target_locale: handoff.target_locale,
      // V1 compat: include handoff_notes from V1 payloads
      handoff_notes: handoff.handoff_notes ?? null,
      gpt1_generated_at: payload.generated_at,
    },
  }
}

// ─── Grouped write plan ───────────────────────────────────────────────────────

/**
 * All DB insert payloads produced by a single GPT 1 ingestion run,
 * grouped so the persistence layer can execute them in FK-safe order
 * without coordinating multiple mapper calls itself.
 *
 * Insertion order:
 *   1. `brief`               → INSERT → capture returned UUID as briefId
 *   2. `sources`             → INSERT each → capture URL→UUID map as urlToSourceId
 *   3. `buildClaims(...)`    → call with urlToSourceId → INSERT each
 *   4. `handoff`             → INSERT (requires briefId from step 1)
 *
 * The handoff factory is deferred for the same reason as claims: it needs
 * `briefId` which is only known after the brief is inserted.
 */
export interface Gpt1WritePlan {
  /** article_briefs insert — insert first, capture returned UUID. */
  brief: ArticleBriefInsert

  /** sources inserts — insert after brief, capture URL → row UUID map. */
  sources: SourceInsert[]

  /**
   * Claims factory — call after sources are inserted.
   *
   * @param urlToSourceId  Map of source URL → inserted sources.id UUID.
   *   Claims whose source_url is not in the map receive `primary_source_id: null`.
   */
  buildClaims: (urlToSourceId: Map<string, string>) => ClaimInsert[]

  /**
   * Writer handoff factory — call after brief is inserted.
   *
   * @param briefId  Inserted article_briefs.id UUID.
   */
  buildHandoff: (briefId: string) => WriterHandoffInsert
}

/**
 * Build all GPT 1 DB insert payloads from a normalized payload in one call.
 *
 * The returned `Gpt1WritePlan` is persistence-agnostic — it carries no
 * Supabase client dependency. The `src/persistence` module consumes it.
 */
export function buildGpt1WritePlan(payload: Gpt1Payload): Gpt1WritePlan {
  const brief = mapGpt1Brief(payload)

  const sources = payload.sources.map((s) =>
    // article_brief_id is a placeholder here — persistence overwrites it with
    // the real UUID after INSERT. We set '' to satisfy TypeScript; persistence
    // must replace it before writing. See persistence/index.ts for the pattern.
    mapGpt1Source(s, ''),
  )

  // Keep a local URL→source-index map so buildClaims can resolve sourceId
  // without re-scanning the array on every call.
  const sourceIndexByUrl = new Map(payload.sources.map((s, i) => [s.url, i] as [string, number]))

  const buildClaims = (urlToSourceId: Map<string, string>): ClaimInsert[] =>
    payload.claims.map((c, i) => {
      const sourceId = urlToSourceId.get(c.source_url) ?? null
      return mapGpt1Claim(c, '', sourceId, i + 1)
      // article_brief_id placeholder same as sources above.
    })

  const buildHandoff = (briefId: string): WriterHandoffInsert =>
    mapGpt1Handoff(payload.handoff, payload, briefId)

  // suppress unused variable lint — sourceIndexByUrl is intentionally kept for
  // future hot-path optimisation in persistence (batch URL→id resolution).
  void sourceIndexByUrl

  return { brief, sources, buildClaims, buildHandoff }
}
