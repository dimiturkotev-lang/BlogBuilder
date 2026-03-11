/**
 * @module persistence
 *
 * Supabase insert orchestration for the GPT ingestion pipeline.
 *
 * Accepts typed write plans produced by `@shelly/ingestion/mappers` and
 * persists them in FK-safe order. All functions accept a Supabase client as
 * their first argument so callers can provide a service-role client, a
 * Next.js Server Action client, or a test double without changing this module.
 *
 * Insertion order:
 *   GPT 1: article_briefs → sources → claims → writer_handoffs
 *   GPT 2: article_drafts → article_versions
 *
 * Atomicity:
 *   Uses compensating DELETEs as the MVP strategy — not true DB transactions.
 *   See individual persist-gpt*.ts files for details and the upgrade path.
 */

export { persistGpt1 } from './persist-gpt1.js'
export type { Gpt1PersistResult } from './persist-gpt1.js'

export { persistGpt2 } from './persist-gpt2.js'
export type { Gpt2PersistResult } from './persist-gpt2.js'
