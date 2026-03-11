-- Phase 6: Idempotency fields for GPT ingestion
--
-- Adds payload_hash and run_id to article_briefs and article_drafts so the
-- ingestion orchestrators can detect duplicate or retried submissions without
-- writing new rows.
--
--   payload_hash  SHA-256 hex digest of the normalised GPT payload (excludes
--                 volatile fields such as generated_at, run_id, contract_version).
--                 NULL means the row was created before idempotency was introduced.
--
--   run_id        Optional caller-supplied external run identifier. Combined with
--                 payload_hash as a dual-signal duplicate detection strategy.
--                 If the caller does not supply a run_id the column is NULL.

-- article_briefs (GPT 1 output)
ALTER TABLE public.article_briefs
  ADD COLUMN IF NOT EXISTS payload_hash text,
  ADD COLUMN IF NOT EXISTS run_id       text;

-- article_drafts (GPT 2 output)
ALTER TABLE public.article_drafts
  ADD COLUMN IF NOT EXISTS payload_hash text,
  ADD COLUMN IF NOT EXISTS run_id       text;
