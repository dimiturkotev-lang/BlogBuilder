/**
 * GPT 1 payload validation.
 *
 * Implements the Section 5a checklist from phase-5-gpt-output-contracts.md.
 * Returns either a cleaned payload (with warnings) or a structured failure.
 * Nothing is written to the database here.
 */

import { fail, IngestionFailure, IngestionWarning } from './errors.ts'
import { ContentGoal, Gpt1Payload, Gpt1Source, HandoffContentType } from './types.ts'

const ALLOWED_CONTRACT_VERSION = 1
const ALLOWED_CONTENT_GOALS: ContentGoal[] = [
  'informational',
  'commercial',
  'transactional',
  'navigational',
]
const ALLOWED_HANDOFF_TYPES: HandoffContentType[] = ['gpt2', 'human_writer']
// BCP 47 pattern — lenient but covers the common cases (en, en-US, de, fr-CA…)
const LOCALE_RE = /^[a-z]{2,3}(-[A-Z]{2,3})?$/
const URL_RE = /^https?:\/\/.+/

export interface Gpt1ValidationResult {
  ok: true
  payload: Gpt1Payload
  warnings: IngestionWarning[]
}

export type Gpt1ValidateOutcome = Gpt1ValidationResult | IngestionFailure

/** Validates and lightly normalises a raw GPT 1 payload. */
export function validateGpt1Payload(raw: unknown): Gpt1ValidateOutcome {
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
  if (p['agent'] !== 'gpt1') {
    return fail('wrong_agent', `Expected agent "gpt1". Got: "${p['agent']}"`)
  }

  // ── content_request_id ───────────────────────────────────────────────────
  if (!p['content_request_id'] || typeof p['content_request_id'] !== 'string') {
    return fail('invalid_content_request_id', 'content_request_id is required and must be a string UUID.')
  }

  // ── brief ─────────────────────────────────────────────────────────────────
  const brief = p['brief'] as Record<string, unknown> | undefined
  if (!brief || typeof brief !== 'object') {
    return fail('invalid_payload_shape', '"brief" object is required.')
  }

  if (!brief['topic'] || typeof brief['topic'] !== 'string' || !(brief['topic'] as string).trim()) {
    return fail('brief_topic_required', 'brief.topic is required and must be a non-empty string.')
  }

  if (
    !brief['primary_keyword'] ||
    typeof brief['primary_keyword'] !== 'string' ||
    !(brief['primary_keyword'] as string).trim()
  ) {
    return fail(
      'brief_primary_keyword_required',
      'brief.primary_keyword is required and must be a non-empty string.',
    )
  }

  if (!ALLOWED_CONTENT_GOALS.includes(brief['content_goal'] as ContentGoal)) {
    return fail(
      'invalid_content_goal',
      `brief.content_goal must be one of: ${ALLOWED_CONTENT_GOALS.join(', ')}. Got: "${brief['content_goal']}"`,
    )
  }

  // ── handoff ───────────────────────────────────────────────────────────────
  const handoff = p['handoff'] as Record<string, unknown> | undefined
  if (!handoff || typeof handoff !== 'object') {
    return fail('invalid_payload_shape', '"handoff" object is required.')
  }

  if (!ALLOWED_HANDOFF_TYPES.includes(handoff['content_type'] as HandoffContentType)) {
    return fail(
      'invalid_handoff_content_type',
      `handoff.content_type must be one of: ${ALLOWED_HANDOFF_TYPES.join(', ')}. Got: "${handoff['content_type']}"`,
    )
  }

  if (
    !handoff['summary'] ||
    typeof handoff['summary'] !== 'string' ||
    !(handoff['summary'] as string).trim()
  ) {
    return fail('handoff_summary_required', 'handoff.summary is required and must be a non-empty string.')
  }

  if (!handoff['target_locale'] || !LOCALE_RE.test(handoff['target_locale'] as string)) {
    return fail(
      'invalid_locale',
      `handoff.target_locale must be a valid BCP 47 locale string (e.g. "en", "en-US"). Got: "${handoff['target_locale']}"`,
    )
  }

  // ── sources — per-item validation with soft failures ──────────────────────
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
      warnings.push({ field: `sources[${i}].url`, message: `Duplicate URL "${url}" — deduplicated silently.` })
      continue
    }
    seenUrls.add(url)

    if (!s['title'] || typeof s['title'] !== 'string') {
      warnings.push({ field: `sources[${i}].title`, message: `Missing title for source "${url}" — source excluded.` })
      continue
    }

    validSources.push(s as unknown as Gpt1Source)
  }

  // ── claims — per-item validation with soft failures ───────────────────────
  const rawClaims = Array.isArray(p['claims']) ? (p['claims'] as unknown[]) : []
  const validSourceUrls = new Set(validSources.map((s) => s.url))

  const validClaims = rawClaims.filter((raw, i) => {
    const c = raw as Record<string, unknown>
    if (!c['claim_text'] || typeof c['claim_text'] !== 'string') {
      warnings.push({ field: `claims[${i}].claim_text`, message: 'Missing claim_text — claim excluded.' })
      return false
    }
    if (!c['source_url'] || !validSourceUrls.has(c['source_url'] as string)) {
      warnings.push({
        field: `claims[${i}].source_url`,
        message: `source_url "${c['source_url']}" does not match any valid source URL — claim excluded.`,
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
