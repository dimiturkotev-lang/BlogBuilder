/**
 * GPT 1 payload validator — Section 5a of phase-5-gpt-output-contracts.md.
 *
 * Pure function — no Supabase client, no HTTP. FK existence checks
 * (content_request_id, brief_already_exists) are the caller's responsibility
 * because they require a database round-trip.
 */

import { ingestionFail, IngestionFailure, IngestionWarning } from '../errors.js'
import { ContentGoal, Gpt1Payload, Gpt1Source, HandoffContentType } from '../types/index.js'

const SUPPORTED_CONTRACT_VERSION = 1

const ALLOWED_CONTENT_GOALS: ContentGoal[] = [
  'informational',
  'commercial',
  'transactional',
  'navigational',
]

const ALLOWED_HANDOFF_TYPES: HandoffContentType[] = ['gpt2', 'human_writer']

/** BCP 47 — covers "en", "en-US", "de", "fr-CA" etc. */
const LOCALE_RE = /^[a-z]{2,3}(-[A-Z]{2,3})?$/

const URL_RE = /^https?:\/\/.+/

// ─── Result types ─────────────────────────────────────────────────────────────

export interface Gpt1ValidationOk {
  ok: true
  payload: Gpt1Payload
  warnings: IngestionWarning[]
}

export type Gpt1ValidationResult = Gpt1ValidationOk | IngestionFailure

// ─── Validator ────────────────────────────────────────────────────────────────

/**
 * Validates and lightly normalises a raw GPT 1 payload.
 *
 * Hard failures (wrong agent, missing required fields, unknown enums) return
 * `{ ok: false }` immediately — nothing should be written.
 *
 * Soft failures (bad source URL, duplicate URL, unresolvable claim source_url)
 * exclude the individual item and attach a warning. The overall ingestion
 * can still proceed with the valid subset.
 */
export function validateGpt1Payload(raw: unknown): Gpt1ValidationResult {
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
  if (p['agent'] !== 'gpt1') {
    return ingestionFail('wrong_agent', `Expected agent "gpt1". Got: "${p['agent']}"`)
  }

  // ── content_request_id ────────────────────────────────────────────────────
  if (!p['content_request_id'] || typeof p['content_request_id'] !== 'string') {
    return ingestionFail(
      'invalid_content_request_id',
      'content_request_id is required and must be a non-empty string UUID.',
    )
  }

  // ── brief ─────────────────────────────────────────────────────────────────
  const brief = p['brief'] as Record<string, unknown> | undefined
  if (!brief || typeof brief !== 'object') {
    return ingestionFail('invalid_payload_shape', '"brief" object is required.')
  }

  if (!brief['topic'] || typeof brief['topic'] !== 'string' || !(brief['topic'] as string).trim()) {
    return ingestionFail('brief_topic_required', 'brief.topic is required and must be a non-empty string.')
  }

  if (
    !brief['primary_keyword'] ||
    typeof brief['primary_keyword'] !== 'string' ||
    !(brief['primary_keyword'] as string).trim()
  ) {
    return ingestionFail(
      'brief_primary_keyword_required',
      'brief.primary_keyword is required and must be a non-empty string.',
    )
  }

  if (!ALLOWED_CONTENT_GOALS.includes(brief['content_goal'] as ContentGoal)) {
    return ingestionFail(
      'invalid_content_goal',
      `brief.content_goal must be one of: ${ALLOWED_CONTENT_GOALS.join(', ')}. Got: "${brief['content_goal']}"`,
    )
  }

  // ── handoff ───────────────────────────────────────────────────────────────
  const handoff = p['handoff'] as Record<string, unknown> | undefined
  if (!handoff || typeof handoff !== 'object') {
    return ingestionFail('invalid_payload_shape', '"handoff" object is required.')
  }

  if (!ALLOWED_HANDOFF_TYPES.includes(handoff['content_type'] as HandoffContentType)) {
    return ingestionFail(
      'invalid_handoff_content_type',
      `handoff.content_type must be one of: ${ALLOWED_HANDOFF_TYPES.join(', ')}. Got: "${handoff['content_type']}"`,
    )
  }

  if (
    !handoff['summary'] ||
    typeof handoff['summary'] !== 'string' ||
    !(handoff['summary'] as string).trim()
  ) {
    return ingestionFail(
      'handoff_summary_required',
      'handoff.summary is required and must be a non-empty string.',
    )
  }

  if (!handoff['target_locale'] || !LOCALE_RE.test(handoff['target_locale'] as string)) {
    return ingestionFail(
      'invalid_locale',
      `handoff.target_locale must be a valid BCP 47 locale string (e.g. "en", "en-US"). Got: "${handoff['target_locale']}"`,
    )
  }

  // ── sources ── per-item soft validation ───────────────────────────────────
  const rawSources = Array.isArray(p['sources']) ? (p['sources'] as unknown[]) : []
  const validSources: Gpt1Source[] = []
  const seenUrls = new Set<string>()

  for (let i = 0; i < rawSources.length; i++) {
    const s = rawSources[i] as Record<string, unknown>
    const url = s['url'] as string | undefined

    if (!url || !URL_RE.test(url)) {
      warnings.push({ field: `sources[${i}].url`, message: `Invalid URL "${url}" — source excluded.` })
      continue
    }
    if (seenUrls.has(url)) {
      warnings.push({ field: `sources[${i}].url`, message: `Duplicate URL "${url}" — deduplicated.` })
      continue
    }
    seenUrls.add(url)

    if (!s['title'] || typeof s['title'] !== 'string') {
      warnings.push({ field: `sources[${i}].title`, message: `Missing title for "${url}" — source excluded.` })
      continue
    }

    validSources.push(s as unknown as Gpt1Source)
  }

  // ── claims ── per-item soft validation ────────────────────────────────────
  const rawClaims = Array.isArray(p['claims']) ? (p['claims'] as unknown[]) : []
  const validSourceUrls = new Set(validSources.map((s) => s.url))

  const validClaims = rawClaims.filter((item, i) => {
    const c = item as Record<string, unknown>
    if (!c['claim_text'] || typeof c['claim_text'] !== 'string') {
      warnings.push({ field: `claims[${i}].claim_text`, message: 'Missing claim_text — claim excluded.' })
      return false
    }
    if (!c['source_url'] || !validSourceUrls.has(c['source_url'] as string)) {
      warnings.push({
        field: `claims[${i}].source_url`,
        message: `source_url "${c['source_url']}" has no matching source — claim excluded.`,
      })
      return false
    }
    return true
  })

  const cleanedPayload: Gpt1Payload = {
    ...(p as unknown as Gpt1Payload),
    sources: validSources,
    claims: validClaims as Gpt1Payload['claims'],
  }

  return { ok: true, payload: cleanedPayload, warnings }
}
