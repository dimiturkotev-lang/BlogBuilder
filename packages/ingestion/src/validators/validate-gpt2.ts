/**
 * GPT 2 payload validator — Section 5b of phase-5-gpt-output-contracts.md.
 *
 * Pure function — no Supabase client, no HTTP. FK existence checks
 * (handoff_id, draft_already_exists) are the caller's responsibility.
 */

import { ingestionFail, IngestionFailure, IngestionWarning } from '../errors.js'
import { BodyBlock, CanonicalBlockType, Gpt2Payload, ImagePlanEntry, ImagePurpose } from '../types/index.js'

const SUPPORTED_CONTRACT_VERSION = 1

const CANONICAL_BLOCK_TYPES: CanonicalBlockType[] = [
  'heading',
  'paragraph',
  'list',
  'quote',
  'image',
  'callout',
]

const ALLOWED_IMAGE_PURPOSES: ImagePurpose[] = ['hero', 'supporting', 'inline', 'thumbnail']

/** Lowercase hyphen-only slug */
const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

/** BCP 47 */
const LOCALE_RE = /^[a-z]{2,3}(-[A-Z]{2,3})?$/

// ─── Result types ─────────────────────────────────────────────────────────────

export interface Gpt2ValidationOk {
  ok: true
  payload: Gpt2Payload
  warnings: IngestionWarning[]
}

export type Gpt2ValidationResult = Gpt2ValidationOk | IngestionFailure

// ─── Validator ────────────────────────────────────────────────────────────────

/**
 * Validates and lightly normalises a raw GPT 2 payload.
 *
 * Hard failures: wrong agent, missing required article fields, bad slug/locale,
 * unsupported body schema version, duplicate block IDs, invalid block order.
 *
 * Soft failures (warnings): unknown block type excluded, image block asset_id
 * stripped, duplicate image_plan ref deduplicated, unknown image purpose
 * defaulted to "supporting".
 *
 * After validation, block orders are re-sequenced to 1, 2, 3 … (closing
 * any gaps left by excluded blocks).
 */
export function validateGpt2Payload(raw: unknown): Gpt2ValidationResult {
  const warnings: IngestionWarning[] = []

  if (!raw || typeof raw !== 'object') {
    return ingestionFail('invalid_payload_shape', 'Payload must be a JSON object.')
  }
  const p = raw as Record<string, unknown>

  // ── contract_version ──────────────────────────────────────────────────────
  if (p['contract_version'] !== SUPPORTED_CONTRACT_VERSION) {
    return ingestionFail(
      'unsupported_contract_version',
      `contract_version must be ${SUPPORTED_CONTRACT_VERSION}. Got: ${p['contract_version']}`,
    )
  }

  // ── agent ─────────────────────────────────────────────────────────────────
  if (p['agent'] !== 'gpt2') {
    return ingestionFail('wrong_agent', `Expected agent "gpt2". Got: "${p['agent']}"`)
  }

  // ── FK stubs — format only (existence verified by caller) ─────────────────
  if (!p['content_request_id'] || typeof p['content_request_id'] !== 'string') {
    return ingestionFail(
      'invalid_content_request_id',
      'content_request_id is required and must be a non-empty string UUID.',
    )
  }
  if (!p['handoff_id'] || typeof p['handoff_id'] !== 'string') {
    return ingestionFail('invalid_handoff_id', 'handoff_id is required and must be a non-empty string UUID.')
  }

  // ── article ───────────────────────────────────────────────────────────────
  const article = p['article'] as Record<string, unknown> | undefined
  if (!article || typeof article !== 'object') {
    return ingestionFail('invalid_payload_shape', '"article" object is required.')
  }

  if (!article['title'] || typeof article['title'] !== 'string' || !(article['title'] as string).trim()) {
    return ingestionFail('article_title_required', 'article.title is required and must be a non-empty string.')
  }

  if (!article['slug'] || typeof article['slug'] !== 'string' || !SLUG_RE.test(article['slug'] as string)) {
    return ingestionFail(
      'invalid_slug',
      `article.slug must be lowercase and hyphen-separated (URL-safe). Got: "${article['slug']}"`,
    )
  }

  if (!article['excerpt'] || typeof article['excerpt'] !== 'string' || !(article['excerpt'] as string).trim()) {
    return ingestionFail('excerpt_required', 'article.excerpt is required and must be a non-empty string.')
  }

  if (!article['target_locale'] || !LOCALE_RE.test(article['target_locale'] as string)) {
    return ingestionFail(
      'invalid_locale',
      `article.target_locale must be a valid BCP 47 locale string. Got: "${article['target_locale']}"`,
    )
  }

  // ── body_structured ───────────────────────────────────────────────────────
  const body = p['body_structured'] as Record<string, unknown> | undefined
  if (!body || typeof body !== 'object') {
    return ingestionFail('invalid_payload_shape', '"body_structured" object is required.')
  }

  if (body['schema_version'] !== 1) {
    return ingestionFail(
      'unsupported_body_schema_version',
      `body_structured.schema_version must be 1. Got: ${body['schema_version']}`,
    )
  }

  if (!Array.isArray(body['blocks'])) {
    return ingestionFail('invalid_blocks_array', 'body_structured.blocks must be an array.')
  }

  // ── Block-level validation ─────────────────────────────────────────────────
  const rawBlocks = body['blocks'] as unknown[]
  const cleanBlocks: BodyBlock[] = []
  const seenBlockIds = new Set<string>()
  const seenOrders = new Set<number>()

  for (let i = 0; i < rawBlocks.length; i++) {
    const b = rawBlocks[i] as Record<string, unknown>

    if (!b['id'] || typeof b['id'] !== 'string') {
      warnings.push({ field: `blocks[${i}].id`, message: 'Block missing id — excluded.' })
      continue
    }
    if (seenBlockIds.has(b['id'] as string)) {
      return ingestionFail(
        'duplicate_block_id',
        `Duplicate block id "${b['id']}" in body_structured.blocks.`,
      )
    }
    seenBlockIds.add(b['id'] as string)

    if (typeof b['order'] !== 'number' || !Number.isInteger(b['order']) || (b['order'] as number) < 1) {
      return ingestionFail(
        'invalid_block_order',
        `Block "${b['id']}" has an invalid order value: ${b['order']}`,
      )
    }
    if (seenOrders.has(b['order'] as number)) {
      return ingestionFail(
        'invalid_block_order',
        `Duplicate order value ${b['order']} in body_structured.blocks.`,
      )
    }
    seenOrders.add(b['order'] as number)

    if (!CANONICAL_BLOCK_TYPES.includes(b['type'] as CanonicalBlockType)) {
      warnings.push({
        field: `blocks[${i}].type`,
        message: `Unknown block type "${b['type']}" — block excluded.`,
      })
      continue
    }

    // Strip unexpected asset_id from image blocks — GPT 2 must not reference real assets
    const blockData = (b['data'] ?? {}) as Record<string, unknown>
    if (b['type'] === 'image' && blockData['asset_id'] != null) {
      warnings.push({
        field: `blocks[${i}].data.asset_id`,
        message: `Image block "${b['id']}" had asset_id set — stripped. GPT 2 must not reference real assets.`,
      })
      blockData['asset_id'] = null
    }

    cleanBlocks.push({ ...b, data: blockData } as unknown as BodyBlock)
  }

  if (cleanBlocks.length === 0) {
    return ingestionFail('empty_body', 'No valid blocks remain after validation.')
  }

  // Re-sequence orders to 1, 2, 3 … (normalise gaps from excluded blocks)
  cleanBlocks
    .sort((a, b) => a.order - b.order)
    .forEach((block, idx) => {
      block.order = idx + 1
    })

  // ── image_plan ────────────────────────────────────────────────────────────
  const rawImagePlan = Array.isArray(p['image_plan']) ? (p['image_plan'] as unknown[]) : []
  const cleanImagePlan: ImagePlanEntry[] = []
  const seenRefs = new Set<string>()

  for (let i = 0; i < rawImagePlan.length; i++) {
    const entry = rawImagePlan[i] as Record<string, unknown>

    if (!entry['ref'] || typeof entry['ref'] !== 'string') {
      warnings.push({ field: `image_plan[${i}].ref`, message: 'Missing ref — image plan entry excluded.' })
      continue
    }
    if (seenRefs.has(entry['ref'] as string)) {
      warnings.push({
        field: `image_plan[${i}].ref`,
        message: `Duplicate image_plan ref "${entry['ref']}" — deduplicated.`,
      })
      continue
    }
    seenRefs.add(entry['ref'] as string)

    if (!entry['description'] || typeof entry['description'] !== 'string') {
      warnings.push({
        field: `image_plan[${i}].description`,
        message: `Missing description for ref "${entry['ref']}" — excluded.`,
      })
      continue
    }

    if (!ALLOWED_IMAGE_PURPOSES.includes(entry['purpose'] as ImagePurpose)) {
      warnings.push({
        field: `image_plan[${i}].purpose`,
        message: `Unknown purpose "${entry['purpose']}" for ref "${entry['ref']}" — defaulting to "supporting".`,
      })
      entry['purpose'] = 'supporting'
    }

    cleanImagePlan.push(entry as unknown as ImagePlanEntry)
  }

  const cleanedPayload: Gpt2Payload = {
    ...(p as unknown as Gpt2Payload),
    body_structured: {
      ...(body as unknown as Gpt2Payload['body_structured']),
      blocks: cleanBlocks,
    },
    image_plan: cleanImagePlan,
  }

  return { ok: true, payload: cleanedPayload, warnings }
}
