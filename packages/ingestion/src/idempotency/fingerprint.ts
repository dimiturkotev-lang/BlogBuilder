/**
 * Payload fingerprinting for ingestion idempotency.
 *
 * Computes a deterministic SHA-256 hex digest over the content-meaningful
 * fields of a GPT payload. Volatile fields that change per invocation but
 * do not change the actual ingested content are excluded:
 *   - `generated_at`     — changes every AI run
 *   - `run_id`           — caller-supplied, not content
 *   - `contract_version` — structural, not content
 *   - `agent`            — structural, not content
 *   - `force_new_version`— routing flag, not content
 *
 * Two retries of the exact same AI output produce identical fingerprints.
 * A genuinely regenerated payload (different brief, different draft copy) will
 * produce a different fingerprint, distinguishing it from a duplicate retry.
 *
 * Hash stability guarantees:
 *   - The same JS object structure always serializes to the same JSON string
 *     because we control what fields enter the digest (no key-order uncertainty
 *     from GPT output — the fields are from our normalized type shapes).
 *   - `JSON.stringify` on a plain object follows insertion order in V8/Deno.
 *     The normalized payload types always have the same key order, so digest
 *     stability is guaranteed across Node ≥ 18.4 and Deno 1+.
 *
 * Runtime:
 *   Uses the Web Crypto API (`globalThis.crypto.subtle`), available natively
 *   in Node ≥ 18.4, Deno 1.0+, and all modern browsers.
 *   No native add-ons or third-party crypto dependencies required.
 */

import type { NormalizedGpt1Payload } from '../parsers/parse-gpt1.js'
import type { NormalizedGpt2Payload } from '../parsers/parse-gpt2.js'

// ─── Internal ─────────────────────────────────────────────────────────────────

/**
 * Compute a SHA-256 hex digest over the JSON representation of `value`.
 *
 * Always resolves — never throws. If the Web Crypto API is somehow unavailable
 * (e.g. a very old Node build or a sandboxed test environment), returns the
 * empty string so callers can fall back to existence-only idempotency checks.
 */
async function sha256Hex(value: unknown): Promise<string> {
  try {
    const json = JSON.stringify(value)
    const encoded = new TextEncoder().encode(json)
    const hashBuffer = await globalThis.crypto.subtle.digest('SHA-256', encoded)
    const hashArray = Array.from(new Uint8Array(hashBuffer))
    return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('')
  } catch {
    // Crypto API unavailable — return empty string so callers degrade gracefully
    // to existence-only idempotency (record exists → reject / allow).
    return ''
  }
}

// ─── GPT 1 fingerprint ────────────────────────────────────────────────────────

/**
 * Subset of GPT 1 payload fields that define its content identity.
 * All fields here are the actual AI-produced content, not request metadata.
 */
interface Gpt1FingerprintInput {
  content_request_id: string
  brief: NormalizedGpt1Payload['brief']
  sources: NormalizedGpt1Payload['sources']
  claims: NormalizedGpt1Payload['claims']
  handoff: NormalizedGpt1Payload['handoff']
}

/**
 * Compute a content fingerprint for a normalized GPT 1 payload.
 *
 * The returned hex string is stored in `article_briefs.payload_hash`.
 * On retry, the orchestrator computes this hash again and compares it to the
 * stored value. An exact match means the identical AI output was re-submitted
 * and no new rows should be written.
 *
 * Returns `''` if the Web Crypto API is unavailable (graceful degradation).
 */
export async function computeGpt1Fingerprint(payload: NormalizedGpt1Payload): Promise<string> {
  const input: Gpt1FingerprintInput = {
    content_request_id: payload.content_request_id,
    brief: payload.brief,
    sources: payload.sources,
    claims: payload.claims,
    handoff: payload.handoff,
  }
  return sha256Hex(input)
}

// ─── GPT 2 fingerprint ────────────────────────────────────────────────────────

/**
 * Subset of GPT 2 payload fields that define its content identity.
 * Excludes `force_new_version` (routing flag) and `generated_at` (volatile).
 */
interface Gpt2FingerprintInput {
  content_request_id: string
  handoff_id: string
  article: NormalizedGpt2Payload['article']
  body_structured: NormalizedGpt2Payload['body_structured']
  image_plan: NormalizedGpt2Payload['image_plan']
}

/**
 * Compute a content fingerprint for a normalized GPT 2 payload.
 *
 * The returned hex string is stored in `article_drafts.payload_hash`.
 * On duplicate retry (same hash + no `force_new_version`), the orchestrator
 * returns the existing draft/version IDs without writing new rows.
 * On regeneration (`force_new_version: true`), the hash is still stored on the
 * new draft row so future retries of *that* version are also detected correctly.
 *
 * Returns `''` if the Web Crypto API is unavailable (graceful degradation).
 */
export async function computeGpt2Fingerprint(payload: NormalizedGpt2Payload): Promise<string> {
  const input: Gpt2FingerprintInput = {
    content_request_id: payload.content_request_id,
    handoff_id: payload.handoff_id,
    article: payload.article,
    body_structured: payload.body_structured,
    image_plan: payload.image_plan,
  }
  return sha256Hex(input)
}
