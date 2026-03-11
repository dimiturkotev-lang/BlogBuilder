/**
 * @module idempotency
 *
 * Idempotency utilities for the GPT ingestion pipeline.
 *
 * Exposes payload fingerprinting functions used by the orchestrators to detect
 * duplicate retries before writing to the database. The orchestrators import
 * directly from this barrel so the internal file structure can evolve freely.
 *
 * How to use:
 *   import { computeGpt1Fingerprint, computeGpt2Fingerprint } from '../idempotency/index.js'
 *
 *   const hash = await computeGpt1Fingerprint(normalizedPayload)
 *   // Store `hash` in article_briefs.payload_hash on new ingestion.
 *   // Compare `hash` against the stored value to detect duplicate retries.
 */

export { computeGpt1Fingerprint, computeGpt2Fingerprint } from './fingerprint.js'
