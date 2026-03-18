/**
 * Zod structural schemas for the GPT 2 article/content contract.
 *
 * These schemas define the expected JSON shape of a GPT 2 payload. They are
 * the authoritative structural validation layer — if `.safeParse()` fails here,
 * the payload is fundamentally malformed and must be rejected immediately.
 *
 * Design intent:
 *   - Hard-fail on wrong types, missing required fields, and invalid top-level
 *     discriminators (contract_version, agent, article slug, article locale).
 *   - Stay intentionally permissive on `body_structured.blocks[].type` — the
 *     parser soft-excludes unknown block types with a warning rather than
 *     rejecting the entire payload.
 *   - Stay intentionally permissive on `image_plan[].purpose` — the parser
 *     soft-defaults unknown purposes to "supporting" with a warning.
 *   - `data` inside each block is `z.record(z.unknown())` — the content schema
 *     is block-type-specific and enforced by the renderer, not ingestion.
 *
 * Kept in sync with:
 *   types/index.ts                          — TypeScript mirror
 *   docs/phase-5-gpt-output-contracts.md    — canonical spec
 *   docs/phase-3-body-structured-schema.md  — block schema reference
 */

import { z } from 'zod'

// ─── Article ──────────────────────────────────────────────────────────────────

/** Lowercase hyphen-only slug — must be URL-safe. */
const SlugSchema = z
  .string()
  .regex(
    /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
    'article.slug must be lowercase and hyphen-separated (e.g. "my-article-slug").',
  )

/** BCP 47: "en", "en-US", "fr-CA" etc. */
const LocaleSchema = z
  .string()
  .regex(/^[a-z]{2,3}(-[A-Z]{2,3})?$/, 'Must be a valid BCP 47 locale (e.g. "en", "en-US").')

export const Gpt2ArticleSchema = z.object({
  title: z.string().min(1, 'article.title must be a non-empty string.'),
  slug: SlugSchema,
  excerpt: z.string().min(1, 'article.excerpt must be a non-empty string.'),
  seo_title: z.string().optional(),
  seo_description: z.string().optional(),
  seo_keywords: z.array(z.string()).optional(),
  target_locale: LocaleSchema,
  version_notes: z.string().nullable().optional(),
})

// ─── Body blocks ──────────────────────────────────────────────────────────────
// `type` is z.string(), not z.enum() — unknown block types are excluded with
// a warning by the parser (soft failure). The renderer enforces type-specific
// data shape; ingestion only validates that blocks are structurally present.

export const BodyBlockSchema = z.object({
  id: z.string().min(1, 'Block id must be a non-empty string.'),
  type: z.string(),
  slot: z.string().nullable().optional(),
  order: z.number().int().min(1, 'Block order must be a positive integer.'),
  data: z.record(z.unknown()),
})

export const BodyStructuredSchema = z.object({
  schema_version: z.literal(1),
  layout_hint: z.string().nullable().optional(),
  blocks: z.array(BodyBlockSchema),
})

// ─── Image plan ───────────────────────────────────────────────────────────────
// `purpose` is z.string() — parser soft-defaults unknown values to "supporting".

export const ImagePlanEntrySchema = z.object({
  ref: z.string().min(1),
  purpose: z.string(),
  description: z.string().min(1),
  suggested_slot: z.string().nullable().optional(),
  aspect_ratio: z.string().nullable().optional(),
  style_note: z.string().nullable().optional(),
  alt_text_suggestion: z.string().nullable().optional(),
  caption_suggestion: z.string().nullable().optional(),
})

// ─── Root payload ─────────────────────────────────────────────────────────────

export const Gpt2PayloadSchema = z.object({
  contract_version: z.literal(1),
  agent: z.literal('gpt2'),
  content_request_id: z.string().min(1, 'content_request_id must be a non-empty string.'),
  handoff_id: z.string().min(1, 'handoff_id must be a non-empty string.'),
  generated_at: z.string(),
  /**
   * Optional caller-supplied identifier for this specific AI generation run.
   * When provided, the ingestion layer uses it as an additional idempotency
   * signal: if a draft already exists with the same run_id (and force_new_version
   * is not true), the run is treated as a duplicate retry and the existing
   * record is returned without re-writing.
   *
   * Recommended format: UUID v4 or a descriptive slug (e.g. "run_20260311_abc").
   * If omitted, idempotency relies solely on the content fingerprint (payload_hash).
   */
  run_id: z.string().optional(),
  article: Gpt2ArticleSchema,
  body_structured: BodyStructuredSchema,
  image_plan: z.array(ImagePlanEntrySchema),
  force_new_version: z.boolean().optional(),
})

// ─── Derived types ────────────────────────────────────────────────────────────

/** Raw input type accepted by the schema (pre-parse). */
export type Gpt2PayloadInput = z.input<typeof Gpt2PayloadSchema>

/**
 * Structurally-valid GPT 2 payload as returned by `Gpt2PayloadSchema.parse()`.
 * This is a plain TypeScript type aligned with the contract — not yet normalized.
 * Use the parser (`packages/ingestion/src/parsers/parse-gpt2.ts`) to get the
 * cleaned, warning-annotated output ready for the mapper layer.
 */
export type Gpt2PayloadParsed = z.output<typeof Gpt2PayloadSchema>
