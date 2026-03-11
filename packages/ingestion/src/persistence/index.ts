/**
 * @module persistence
 *
 * Supabase insert orchestration for the GPT ingestion pipeline.
 *
 * This module owns the database write layer — it accepts the typed insert objects
 * produced by `@shelly/ingestion/mappers` and persists them in FK-safe order.
 * All functions accept a Supabase client as their first argument so this module
 * stays runtime-agnostic (works with a service-role server client, an admin
 * panel server action client, or a test double).
 *
 * Insertion contracts (from Phase 5 spec, Section 5c):
 *
 *   GPT 1 order:
 *     1. article_briefs
 *     2. sources           (FK: article_briefs.id)
 *     3. claims            (FK: sources.id + article_briefs.id)
 *     4. writer_handoffs   (FK: article_briefs.id + content_requests.id)
 *
 *   GPT 2 order:
 *     1. article_drafts    (FK: content_requests.id + article_briefs.id + writer_handoffs.id)
 *     2. article_versions  (FK: article_drafts.id)  — immutable snapshot, version=1
 *
 * Each function returns an `IngestionResult` so callers can pattern-match
 * on `result.success` rather than catching DB exceptions.
 *
 * TODO: Implement `persistGpt1` and `persistGpt2` when the admin panel
 *       server action layer is ready. The Edge Function equivalents live in
 *       `supabase/functions/ingest_gpt1_output/` and `ingest_gpt2_output/`.
 */

export type {} // placeholder — remove when first export is added
