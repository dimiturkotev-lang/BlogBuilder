/**
 * GPT 1 parser — normalization layer on top of the Zod contract schema.
 *
 * Calling sequence for downstream layers:
 *   1. Call `parseGpt1Payload(rawJson)` with the raw unknown JSON input.
 *   2. Check `result.success`:
 *      - false → return the failure immediately; nothing should be written.
 *      - true  → pass `result.data` to the mapper:
 *                   `mapGpt1Brief(result.data, contentRequestId)`
 *                   `mapGpt1Source(source, briefId)`  (for each source in result.data.sources)
 *                   etc.
 *      - Always log `result.warnings` in the ingestion audit trail.
 *
 * Responsibilities:
 *   - Structural validation via `Gpt1PayloadSchema.safeParse()` (hard failures).
 *   - Per-item semantic normalization for `sources` and `claims` (soft, with warnings):
 *       • Invalid or duplicate source URLs → excluded, warning attached.
 *       • Claims whose source_url has no matching valid source → excluded, warning attached.
 *   - String trimming on critical text fields.
 *   - No Supabase writes, no HTTP calls, no workflow transitions.
 */

import { ingestionFail, ingestionOk, IngestionResult, IngestionWarning } from '../errors.js'
import type { Gpt1Claim, Gpt1Payload, Gpt1Source } from '../types/index.js'
import { Gpt1PayloadSchema } from '../contracts/gpt1.schema.js'
import { formatZodError } from './zod-error.js'

// ─── Normalized output types ───────────────────────────────────────────────────

/**
 * Normalized GPT 1 payload produced by `parseGpt1Payload`.
 *
 * Identical in shape to `Gpt1Payload` — the parser cleans data without changing
 * the structure so the mapper layer can consume it directly without adaptation.
 * Fields are trimmed and invalid array items are excluded before this is returned.
 */
export type NormalizedGpt1Payload = Gpt1Payload

/**
 * Result type returned by `parseGpt1Payload`.
 * On success: `{ success: true, data: NormalizedGpt1Payload, warnings: IngestionWarning[] }`
 * On failure: `{ success: false, error_code, message }` (see `IngestionResult`)
 */
export type ParseGpt1Result = IngestionResult<NormalizedGpt1Payload>

// ─── Internal constants ────────────────────────────────────────────────────────

const URL_RE = /^https?:\/\/.+/

// ─── Parser ───────────────────────────────────────────────────────────────────

/**
 * Validate and normalize a raw GPT 1 JSON payload.
 *
 * Hard failures (returned as `{ success: false }`):
 *   - Payload is not a JSON object
 *   - Wrong `contract_version` or `agent`
 *   - Missing required brief fields (`topic`, `primary_keyword`, `content_goal`)
 *   - Invalid `content_goal` or `handoff.content_type` enum value
 *   - Missing or invalid `handoff.summary` or `handoff.target_locale`
 *
 * Soft failures (items excluded, warning attached, ingestion may continue):
 *   - Source with invalid/missing URL
 *   - Duplicate source URL
 *   - Source missing `title`
 *   - Claim with missing `claim_text`
 *   - Claim whose `source_url` has no matching valid source
 */
export function parseGpt1Payload(raw: unknown): ParseGpt1Result {
  // ── Step 1: Structural validation via Zod ─────────────────────────────────
  const parsed = Gpt1PayloadSchema.safeParse(raw)
  if (!parsed.success) {
    return ingestionFail('invalid_payload_shape', formatZodError(parsed.error))
  }

  const p = parsed.data
  const warnings: IngestionWarning[] = []

  // ── Step 2: Trim critical text fields ─────────────────────────────────────
  const brief = {
    ...p.brief,
    topic: p.brief.topic.trim(),
    primary_keyword: p.brief.primary_keyword.trim(),
    target_audience: p.brief.target_audience.trim(),
    tone: p.brief.tone?.trim() || undefined,
    brief_notes: p.brief.brief_notes?.trim() || undefined,
    recommended_outline: p.brief.recommended_outline?.map((entry) => ({
      heading: entry.heading.trim(),
      description: entry.description ?? null,
    })),
  }

  const handoff = {
    ...p.handoff,
    summary: p.handoff.summary?.trim() || p.handoff.writer_brief?.trim() || '',
    handoff_notes: p.handoff.handoff_notes?.trim() || undefined,
    preferred_structure: p.handoff.preferred_structure?.trim() || undefined,
  }

  // ── Step 3: Normalize sources (per-item soft validation) ──────────────────
  const validSources: Gpt1Source[] = []
  const seenUrls = new Set<string>()

  for (let i = 0; i < p.sources.length; i++) {
    const s = p.sources[i]!

    if (!s.url || !URL_RE.test(s.url)) {
      warnings.push({
        field: `sources[${i}].url`,
        message: `Invalid or missing URL "${s.url}" — source excluded.`,
      })
      continue
    }

    if (seenUrls.has(s.url)) {
      warnings.push({
        field: `sources[${i}].url`,
        message: `Duplicate source URL "${s.url}" — deduplicated.`,
      })
      continue
    }
    seenUrls.add(s.url)

    if (!s.title?.trim()) {
      warnings.push({
        field: `sources[${i}].title`,
        message: `Missing title for source "${s.url}" — source excluded.`,
      })
      continue
    }

    validSources.push({ ...s, title: s.title.trim() })
  }

  // ── Step 4: Normalize claims (cross-reference against valid sources) ───────
  const validSourceUrls = new Set(validSources.map((s) => s.url))
  const validClaims: Gpt1Claim[] = []

  for (let i = 0; i < p.claims.length; i++) {
    const c = p.claims[i]!

    if (!c.claim_text?.trim()) {
      warnings.push({
        field: `claims[${i}].claim_text`,
        message: 'Missing claim_text — claim excluded.',
      })
      continue
    }

    if (!validSourceUrls.has(c.source_url)) {
      warnings.push({
        field: `claims[${i}].source_url`,
        message: `source_url "${c.source_url}" does not match any valid source — claim excluded.`,
      })
      continue
    }

    validClaims.push({ ...c, claim_text: c.claim_text.trim() })
  }

  // ── Step 5: Assemble normalized payload ───────────────────────────────────
  const payload: NormalizedGpt1Payload = {
    ...p,
    brief,
    handoff,
    sources: validSources,
    claims: validClaims,
  }

  return ingestionOk(payload, warnings)
}
