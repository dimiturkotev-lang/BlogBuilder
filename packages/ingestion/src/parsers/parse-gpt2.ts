/**
 * GPT 2 parser — normalization layer on top of the Zod contract schema.
 *
 * Calling sequence for downstream layers:
 *   1. Call `parseGpt2Payload(rawJson)` with the raw unknown JSON input.
 *   2. Check `result.success`:
 *      - false → return the failure immediately; nothing should be written.
 *      - true  → pass `result.data` to the mapper:
 *                   `mapGpt2Payload(result.data, resolvedBriefId)`
 *      - Always log `result.warnings` in the ingestion audit trail.
 *
 * Responsibilities:
 *   - Structural validation via `Gpt2PayloadSchema.safeParse()` (hard failures).
 *   - Block-level normalization (soft, with warnings):
 *       • Unknown block types → excluded, warning attached.
 *       • Duplicate block IDs → hard failure (data integrity issue).
 *       • Duplicate block order values → hard failure.
 *       • Image blocks with `asset_id` set → stripped, warning attached.
 *       • Block `order` values re-sequenced to 1, 2, 3 … after exclusions.
 *   - Image-plan normalization (soft, with warnings):
 *       • Missing `ref` or `description` → excluded.
 *       • Duplicate `ref` → excluded.
 *       • Unknown `purpose` → defaulted to "supporting", warning attached.
 *   - String trimming on critical article fields.
 *   - No Supabase writes, no HTTP calls, no workflow transitions.
 */

import { ingestionFail, ingestionOk, IngestionResult, IngestionWarning } from '../errors.js'
import type { BodyBlock, Gpt2Payload, ImagePlanEntry } from '../types/index.js'
import { Gpt2PayloadSchema } from '../contracts/gpt2.schema.js'
import { formatZodError } from './zod-error.js'

// ─── Normalized output types ───────────────────────────────────────────────────

/**
 * Normalized GPT 2 payload produced by `parseGpt2Payload`.
 *
 * Identical in shape to `Gpt2Payload` — string fields are trimmed, unknown
 * block types are excluded, orphan asset_ids are stripped, order values are
 * re-sequenced, and image plan refs are deduplicated. The mapper layer can
 * consume this directly without further pre-processing.
 */
export type NormalizedGpt2Payload = Gpt2Payload

/**
 * Result type returned by `parseGpt2Payload`.
 * On success: `{ success: true, data: NormalizedGpt2Payload, warnings: IngestionWarning[] }`
 * On failure: `{ success: false, error_code, message }` (see `IngestionResult`)
 */
export type ParseGpt2Result = IngestionResult<NormalizedGpt2Payload>

// ─── Internal constants ────────────────────────────────────────────────────────

const CANONICAL_BLOCK_TYPES = new Set(['heading', 'paragraph', 'list', 'quote', 'image', 'callout'])
const ALLOWED_IMAGE_PURPOSES = new Set(['hero', 'supporting', 'inline', 'thumbnail'])

// ─── Parser ───────────────────────────────────────────────────────────────────

/**
 * Validate and normalize a raw GPT 2 JSON payload.
 *
 * Hard failures (returned as `{ success: false }`):
 *   - Payload is not a JSON object
 *   - Wrong `contract_version` or `agent`
 *   - Missing required article fields (`title`, `slug`, `excerpt`, `target_locale`)
 *   - Invalid `article.slug` format (must be lowercase-hyphen)
 *   - Invalid `article.target_locale` (must be BCP 47)
 *   - `body_structured` missing or wrong `schema_version`
 *   - Duplicate block IDs (data integrity violation)
 *   - Duplicate block `order` values (before exclusions)
 *   - No valid blocks remain after exclusions
 *
 * Soft failures (items excluded/adjusted, warning attached, ingestion may continue):
 *   - Unknown block type → block excluded
 *   - Image block with `asset_id` set → field stripped
 *   - Image plan entry with missing `ref` or `description` → excluded
 *   - Duplicate image plan `ref` → deduplicated
 *   - Unknown image `purpose` → defaulted to "supporting"
 */
export function parseGpt2Payload(raw: unknown): ParseGpt2Result {
  // ── Step 1: Structural validation via Zod ─────────────────────────────────
  const parsed = Gpt2PayloadSchema.safeParse(raw)
  if (!parsed.success) {
    return ingestionFail('invalid_payload_shape', formatZodError(parsed.error))
  }

  const p = parsed.data
  const warnings: IngestionWarning[] = []

  // ── Step 2: Trim critical article fields ──────────────────────────────────
  const article = {
    ...p.article,
    title: p.article.title.trim(),
    slug: p.article.slug.trim(),
    excerpt: p.article.excerpt.trim(),
    seo_title: p.article.seo_title?.trim() || undefined,
    seo_description: p.article.seo_description?.trim() || undefined,
    version_notes: p.article.version_notes?.trim() || undefined,
  }

  // ── Step 3: Normalize body_structured blocks ───────────────────────────────
  const rawBlocks = p.body_structured.blocks
  const cleanBlocks: BodyBlock[] = []
  const seenBlockIds = new Set<string>()
  const seenOrders = new Set<number>()

  for (let i = 0; i < rawBlocks.length; i++) {
    const b = rawBlocks[i]!

    // Duplicate IDs are a hard failure — they indicate a broken GPT 2 run.
    if (seenBlockIds.has(b.id)) {
      return ingestionFail(
        'duplicate_block_id',
        `Duplicate block id "${b.id}" in body_structured.blocks — ingestion rejected.`,
      )
    }
    seenBlockIds.add(b.id)

    // Duplicate order values are a hard failure for the same reason.
    if (seenOrders.has(b.order)) {
      return ingestionFail(
        'invalid_block_order',
        `Duplicate order value ${b.order} in body_structured.blocks — ingestion rejected.`,
      )
    }
    seenOrders.add(b.order)

    // Unknown block types: soft-exclude with warning.
    if (!CANONICAL_BLOCK_TYPES.has(b.type)) {
      warnings.push({
        field: `body_structured.blocks[${i}].type`,
        message: `Unknown block type "${b.type}" — block excluded. Only canonical types are accepted.`,
      })
      continue
    }

    // Image blocks must not reference real asset IDs — strip if present.
    const blockData = { ...(b.data as Record<string, unknown>) }
    if (b.type === 'image' && blockData['asset_id'] != null) {
      warnings.push({
        field: `body_structured.blocks[${i}].data.asset_id`,
        message: `Image block "${b.id}" had asset_id set — stripped. GPT 2 must not reference real assets.`,
      })
      blockData['asset_id'] = null
    }

    cleanBlocks.push({ ...b, data: blockData } as BodyBlock)
  }

  if (cleanBlocks.length === 0) {
    return ingestionFail('empty_body', 'No valid blocks remain after normalization.')
  }

  // Re-sequence order values to 1, 2, 3 … (close gaps left by excluded blocks).
  cleanBlocks
    .sort((a, b) => a.order - b.order)
    .forEach((block, idx) => {
      block.order = idx + 1
    })

  // ── Step 4: Normalize image_plan ──────────────────────────────────────────
  const cleanImagePlan: ImagePlanEntry[] = []
  const seenRefs = new Set<string>()

  for (let i = 0; i < p.image_plan.length; i++) {
    const entry = p.image_plan[i]!

    if (!entry.ref?.trim()) {
      warnings.push({
        field: `image_plan[${i}].ref`,
        message: 'Missing or empty ref — image plan entry excluded.',
      })
      continue
    }

    if (seenRefs.has(entry.ref)) {
      warnings.push({
        field: `image_plan[${i}].ref`,
        message: `Duplicate image_plan ref "${entry.ref}" — deduplicated.`,
      })
      continue
    }
    seenRefs.add(entry.ref)

    if (!entry.description?.trim()) {
      warnings.push({
        field: `image_plan[${i}].description`,
        message: `Missing description for ref "${entry.ref}" — image plan entry excluded.`,
      })
      continue
    }

    let purpose = entry.purpose
    if (!ALLOWED_IMAGE_PURPOSES.has(purpose)) {
      warnings.push({
        field: `image_plan[${i}].purpose`,
        message: `Unknown image purpose "${purpose}" for ref "${entry.ref}" — defaulting to "supporting".`,
      })
      purpose = 'supporting'
    }

    cleanImagePlan.push({
      ...entry,
      ref: entry.ref.trim(),
      description: entry.description.trim(),
      purpose,
    } as ImagePlanEntry)
  }

  // ── Step 5: Assemble normalized payload ───────────────────────────────────
  const payload: NormalizedGpt2Payload = {
    ...p,
    article,
    body_structured: {
      ...p.body_structured,
      blocks: cleanBlocks,
    },
    image_plan: cleanImagePlan,
  }

  return ingestionOk(payload, warnings)
}
