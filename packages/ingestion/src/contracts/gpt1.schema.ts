/**
 * Zod structural schemas for the GPT 1 research/brief contract.
 *
 * These schemas define the expected JSON shape of a GPT 1 payload. They are
 * the authoritative structural validation layer — if `.safeParse()` fails here,
 * the payload is fundamentally malformed and must be rejected immediately.
 *
 * Design intent:
 *   - Hard-fail on wrong types, missing required fields, and invalid top-level
 *     discriminators (contract_version, agent, content_goal, handoff content_type).
 *   - Stay intentionally permissive on per-item sub-fields inside `sources` and
 *     `claims` arrays. Semantic item-level filtering (URL validity, source_url
 *     cross-references, deduplication) is the parser's responsibility, carried out
 *     with structured warnings rather than a hard rejection.
 *
 * Kept in sync with:
 *   types/index.ts                          — TypeScript mirror
 *   docs/phase-5-gpt-output-contracts.md    — canonical spec
 */

import { z } from 'zod'

// ─── Enum schemas ──────────────────────────────────────────────────────────────

export const ContentGoalSchema = z.enum([
  'informational',
  'commercial',
  'transactional',
  'navigational',
])

export const SearchIntentSchema = z.enum([
  'informational',
  'commercial',
  'transactional',
  'navigational',
  'comparison',
])

export const HandoffContentTypeSchema = z.enum(['gpt2', 'human_writer'])

// ─── Brief ────────────────────────────────────────────────────────────────────

export const Gpt1BriefSchema = z.object({
  // ── Contract V2 fields ─────────────────────────────────────────────────────
  // These fields carry the richer editorial content introduced in contract V2.
  // Where richness was lost before: mapGpt1Brief only used `topic` for brief_summary
  // and hardcoded `angle` to `content_goal`. These fields fix that.
  overview_summary: z.string().optional(),
  article_goal: z.string().optional(),
  editorial_angle: z.string().optional(),
  recommended_outline: z.array(
    z.object({
      heading: z.string(),
      description: z.string().nullable().optional(),
    }),
  ).optional(),
  key_questions_to_answer: z.array(z.string()).optional(),
  important_facts_to_include: z.array(z.string()).optional(),
  cautions_or_unverified_areas: z.array(z.string()).optional(),
  source_summary: z.string().nullable().optional(),
  claim_verification_summary: z.string().nullable().optional(),

  // ── V1 fields (preserved for backwards compatibility) ──────────────────
  topic: z.string().min(1, 'brief.topic must be a non-empty string.'),
  target_audience: z.string(),
  content_goal: ContentGoalSchema,
  search_intent: SearchIntentSchema.optional(),
  primary_keyword: z.string().min(1, 'brief.primary_keyword must be a non-empty string.'),
  secondary_keywords: z.array(z.string()).optional(),
  suggested_word_count: z.number().int().positive().optional(),
  tone: z.string().optional(),
  competing_urls: z.array(z.string()).optional(),
  key_questions: z.array(z.string()).optional(),
  brief_notes: z.string().optional(),
})

// ─── Sources ──────────────────────────────────────────────────────────────────
// Permissive — URL format validity and deduplication are soft-validated in the
// parser because individual invalid items are excluded with a warning, not a
// hard failure.

export const Gpt1SourceSchema = z.object({
  url: z.string(),
  title: z.string(),
  domain: z.string().optional(),
  relevance_score: z.number().optional(),
  source_type: z.enum(['article', 'study', 'product_page', 'forum', 'other']).optional(),
  excerpt: z.string().optional(),
  date_published: z.string().optional(),
  is_primary: z.boolean().optional(),
  notes: z.string().optional(),
})

// ─── Claims ───────────────────────────────────────────────────────────────────
// Permissive for the same reason: source_url cross-reference is a soft check.

export const Gpt1ClaimSchema = z.object({
  claim_text: z.string(),
  source_url: z.string(),
  confidence: z.enum(['high', 'medium', 'low']).optional(),
  claim_type: z.enum(['factual', 'statistical', 'opinion', 'expert_quote']).optional(),
  needs_verification: z.boolean().optional(),
})

// ─── Handoff ──────────────────────────────────────────────────────────────────

/** BCP 47: "en", "en-US", "fr-CA" etc. */
const LocaleSchema = z
  .string()
  .regex(/^[a-z]{2,3}(-[A-Z]{2,3})?$/, 'Must be a valid BCP 47 locale (e.g. "en", "en-US").')

export const Gpt1HandoffSchema = z.object({
  content_type: HandoffContentTypeSchema,
  /**
   * V2: Concise operational task card (≤ 100 words). Preferred over `summary`.
   * Stored in writer_handoffs.handoff_summary.
   * The system prompt enforces non-duplication with the brief's overview_summary.
   */
  writer_brief: z.string().optional(),
  /** V1 field: 2–4 sentence briefing. Prefer writer_brief in V2. */
  summary: z.string().optional(),
  must_include: z.array(z.string()).optional(),
  must_avoid: z.array(z.string()).optional(),
  preferred_structure: z.string().optional(),
  target_length: z.number().int().positive().optional(),
  target_locale: LocaleSchema,
  /** V2: Image strategy description for the article. */
  image_direction: z.string().nullable().optional(),
  /** V1 field. Prefer image_direction in V2. */
  handoff_notes: z.string().optional(),
})

// ─── Root payload ─────────────────────────────────────────────────────────────

export const Gpt1PayloadSchema = z.object({
  contract_version: z.literal(1),
  agent: z.literal('gpt1'),
  content_request_id: z.string().min(1, 'content_request_id must be a non-empty string.'),
  generated_at: z.string(),
  /**
   * Optional caller-supplied identifier for this specific AI generation run.
   * When provided, the ingestion layer uses it as an additional idempotency
   * signal: if a brief already exists with the same run_id, the run is treated
   * as a duplicate retry and the existing record is returned without re-writing.
   *
   * Recommended format: UUID v4 or a descriptive slug (e.g. "run_20260311_abc").
   * If omitted, idempotency relies solely on the content fingerprint (payload_hash).
   */
  run_id: z.string().optional(),
  brief: Gpt1BriefSchema,
  sources: z.array(Gpt1SourceSchema),
  claims: z.array(Gpt1ClaimSchema),
  handoff: Gpt1HandoffSchema,
})

// ─── Derived types ────────────────────────────────────────────────────────────

/** Raw input type accepted by the schema (pre-parse). */
export type Gpt1PayloadInput = z.input<typeof Gpt1PayloadSchema>

/**
 * Structurally-valid GPT 1 payload as returned by `Gpt1PayloadSchema.parse()`.
 * This is a plain TypeScript type aligned with the contract — not yet normalized.
 * Use the parser (`packages/ingestion/src/parsers/parse-gpt1.ts`) to get the
 * cleaned, warning-annotated output ready for the mapper layer.
 */
export type Gpt1PayloadParsed = z.output<typeof Gpt1PayloadSchema>
