/**
 * GPT 2 payload validation.
 *
 * Implements the Section 5b checklist from phase-5-gpt-output-contracts.md.
 * Returns either a cleaned payload (with warnings) or a structured failure.
 * Nothing is written to the database here.
 */

import { fail, IngestionFailure, IngestionWarning } from './errors.ts'
import { BodyBlock, CanonicalBlockType, Gpt2Payload, ImagePlanEntry, ImagePurpose } from './types.ts'

const ALLOWED_CONTRACT_VERSION = 1
const CANONICAL_BLOCK_TYPES: CanonicalBlockType[] = [
  'heading',
  'paragraph',
  'list',
  'quote',
  'image',
  'callout',
]
const ALLOWED_IMAGE_PURPOSES: ImagePurpose[] = ['hero', 'supporting', 'inline', 'thumbnail']
const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const LOCALE_RE = /^[a-z]{2,3}(-[A-Z]{2,3})?$/

export interface Gpt2ValidationResult {
  ok: true
  payload: Gpt2Payload
  warnings: IngestionWarning[]
}

export type Gpt2ValidateOutcome = Gpt2ValidationResult | IngestionFailure

/** Validates and lightly normalises a raw GPT 2 payload. */
export function validateGpt2Payload(raw: unknown): Gpt2ValidateOutcome {
  const warnings: IngestionWarning[] = []

  // ── Shape guard ───────────────────────────────────────────────────────────
  if (!raw || typeof raw !== 'object') {
    return fail('invalid_payload_shape', 'Payload must be a JSON object.')
  }
  const p = raw as Record<string, unknown>

  // ── contract_version ──────────────────────────────────────────────────────
  if (p['contract_version'] !== ALLOWED_CONTRACT_VERSION) {
    return fail(
      'unsupported_contract_version',
      `contract_version must be ${ALLOWED_CONTRACT_VERSION}. Got: ${p['contract_version']}`,
    )
  }

  // ── agent ─────────────────────────────────────────────────────────────────
  if (p['agent'] !== 'gpt2') {
    return fail('wrong_agent', `Expected agent "gpt2". Got: "${p['agent']}"`)
  }

  // ── FKs ───────────────────────────────────────────────────────────────────
  if (!p['content_request_id'] || typeof p['content_request_id'] !== 'string') {
    return fail('invalid_content_request_id', 'content_request_id is required and must be a string UUID.')
  }
  if (!p['handoff_id'] || typeof p['handoff_id'] !== 'string') {
    return fail('invalid_handoff_id', 'handoff_id is required and must be a string UUID.')
  }

  // ── article ───────────────────────────────────────────────────────────────
  const article = p['article'] as Record<string, unknown> | undefined
  if (!article || typeof article !== 'object') {
    return fail('invalid_payload_shape', '"article" object is required.')
  }

  if (!article['title'] || typeof article['title'] !== 'string' || !(article['title'] as string).trim()) {
    return fail('article_title_required', 'article.title is required and must be a non-empty string.')
  }

  if (
    !article['slug'] ||
    typeof article['slug'] !== 'string' ||
    !SLUG_RE.test(article['slug'] as string)
  ) {
    return fail(
      'invalid_slug',
      `article.slug must be a lowercase, hyphen-separated URL-safe string. Got: "${article['slug']}"`,
    )
  }

  if (!article['excerpt'] || typeof article['excerpt'] !== 'string' || !(article['excerpt'] as string).trim()) {
    return fail('excerpt_required', 'article.excerpt is required and must be a non-empty string.')
  }

  if (!article['target_locale'] || !LOCALE_RE.test(article['target_locale'] as string)) {
    return fail(
      'invalid_locale',
      `article.target_locale must be a valid BCP 47 locale string. Got: "${article['target_locale']}"`,
    )
  }

  // ── body_structured ───────────────────────────────────────────────────────
  const body = p['body_structured'] as Record<string, unknown> | undefined
  if (!body || typeof body !== 'object') {
    return fail('invalid_payload_shape', '"body_structured" object is required.')
  }

  if (body['schema_version'] !== 1) {
    return fail(
      'unsupported_body_schema_version',
      `body_structured.schema_version must be 1. Got: ${body['schema_version']}`,
    )
  }

  if (!Array.isArray(body['blocks'])) {
    return fail('invalid_blocks_array', 'body_structured.blocks must be an array.')
  }

  // ── Validate and clean blocks ─────────────────────────────────────────────
  const rawBlocks = body['blocks'] as unknown[]
  const cleanBlocks: BodyBlock[] = []
  const seenBlockIds = new Set<string>()
  const seenOrders = new Set<number>()

  for (let i = 0; i < rawBlocks.length; i++) {
    const b = rawBlocks[i] as Record<string, unknown>

    if (!b['id'] || typeof b['id'] !== 'string') {
      warnings.push({ field: `blocks[${i}].id`, message: 'Block has no id — block excluded.' })
      continue
    }
    if (seenBlockIds.has(b['id'] as string)) {
      return fail('duplicate_block_id', `Duplicate block id "${b['id']}" found in body_structured.blocks.`)
    }
    seenBlockIds.add(b['id'] as string)

    if (typeof b['order'] !== 'number' || !Number.isInteger(b['order']) || (b['order'] as number) < 1) {
      return fail('invalid_block_order', `Block "${b['id']}" has an invalid order value: ${b['order']}`)
    }
    if (seenOrders.has(b['order'] as number)) {
      return fail('invalid_block_order', `Duplicate order value ${b['order']} in body_structured.blocks.`)
    }
    seenOrders.add(b['order'] as number)

    if (!CANONICAL_BLOCK_TYPES.includes(b['type'] as CanonicalBlockType)) {
      warnings.push({
        field: `blocks[${i}].type`,
        message: `Unknown block type "${b['type']}" — block excluded.`,
      })
      continue
    }

    // Strip unexpected asset_id values from image blocks — GPT 2 must not set real asset IDs.
    const blockData = (b['data'] ?? {}) as Record<string, unknown>
    if (b['type'] === 'image' && blockData['asset_id'] !== null && blockData['asset_id'] !== undefined) {
      warnings.push({
        field: `blocks[${i}].data.asset_id`,
        message: `image block "${b['id']}" had a non-null asset_id — stripped. GPT 2 must not reference real assets.`,
      })
      blockData['asset_id'] = null
    }

    cleanBlocks.push({ ...b, data: blockData } as unknown as BodyBlock)
  }

  if (cleanBlocks.length === 0) {
    return fail('empty_body', 'body_structured.blocks contains no valid blocks after validation.')
  }

  // Re-sequence orders to 1, 2, 3 … (normalise gaps from excluded blocks)
  cleanBlocks
    .sort((a, b) => a.order - b.order)
    .forEach((block, idx) => {
      block.order = idx + 1
    })

  // Warn if layout_hint is present but has no value — it's advisory and non-blocking.
  if (body['layout_hint'] && typeof body['layout_hint'] === 'string') {
    // Layout hint validation against known keys happens inside the ingestor
    // after a DB lookup. Here we just ensure the field is a plain string.
  }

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
        message: `Duplicate image_plan ref "${entry['ref']}" — deduplicated silently.`,
      })
      continue
    }
    seenRefs.add(entry['ref'] as string)

    if (!entry['description'] || typeof entry['description'] !== 'string') {
      warnings.push({ field: `image_plan[${i}].description`, message: `Missing description for ref "${entry['ref']}" — entry excluded.` })
      continue
    }

    if (!ALLOWED_IMAGE_PURPOSES.includes(entry['purpose'] as ImagePurpose)) {
      warnings.push({
        field: `image_plan[${i}].purpose`,
        message: `Unknown image purpose "${entry['purpose']}" for ref "${entry['ref']}" — defaulting to "supporting".`,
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
