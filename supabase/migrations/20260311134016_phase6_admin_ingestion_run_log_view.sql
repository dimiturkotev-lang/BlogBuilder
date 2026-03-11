-- Phase 6: Admin ingestion run log view
--
-- Provides a flat, query-friendly surface over the `logs` table for the
-- Phase 6 admin panel. Each row represents one terminal ingestion event
-- (started events are excluded — they are internal signals, not outcomes).
--
-- LEFT JOINs to article_briefs and article_drafts attach the current
-- editorial status of the entity that was written (or would have been written)
-- by the run.
--
-- Consumers: packages/ingestion/src/admin/query.ts

CREATE OR REPLACE VIEW public.ingestion_run_log AS
WITH run_events AS (
  SELECT
    l.id                                    AS log_id,
    l.entity_id                             AS content_request_id,
    l.event_type,
    l.log_level,
    l.message,
    l.created_at                            AS occurred_at,
    l.created_by                            AS actor_id,
    l.details->>'agent'                     AS agent,
    l.details->>'error_code'               AS error_code,
    l.details->>'stage'                     AS error_stage,
    l.details->>'reason'                    AS duplicate_reason,
    COALESCE((l.details->>'warning_count')::int, 0) AS warning_count,
    -- resolved_brief_id: present for gpt1 runs; normalises across event types
    CASE
      WHEN l.details->>'agent' = 'gpt1'
      THEN COALESCE(l.details->>'brief_id', l.details->>'existing_id')
      ELSE NULL
    END                                     AS resolved_brief_id,
    l.details->>'handoff_id'               AS resolved_handoff_id,
    -- resolved_draft_id: present for gpt2 runs; normalises across event types
    CASE
      WHEN l.details->>'agent' = 'gpt2'
      THEN COALESCE(l.details->>'draft_id', l.details->>'existing_id')
      ELSE NULL
    END                                     AS resolved_draft_id,
    l.details->>'version_id'               AS resolved_version_id
  FROM logs l
  WHERE
    l.entity_type = 'content_request'
    AND l.event_type = ANY(ARRAY[
      'ingestion_succeeded',
      'ingestion_validation_failed',
      'ingestion_persist_failed',
      'ingestion_duplicate_retry',
      'ingestion_regeneration'
    ])
)
SELECT
  re.log_id,
  re.content_request_id,
  re.event_type,
  re.log_level,
  re.message,
  re.occurred_at,
  re.actor_id,
  re.agent,
  re.error_code,
  re.error_stage,
  re.duplicate_reason,
  re.warning_count,
  re.resolved_brief_id,
  re.resolved_handoff_id,
  re.resolved_draft_id,
  re.resolved_version_id,
  -- Current editorial state of the brief written by this run
  ab.brief_status,
  ab.payload_hash         AS brief_payload_hash,
  ab.run_id               AS brief_run_id,
  ab.created_at           AS brief_created_at,
  -- Current editorial state of the draft written by this run
  ad.draft_status,
  ad.title                AS draft_title,
  ad.slug                 AS draft_slug,
  ad.payload_hash         AS draft_payload_hash,
  ad.run_id               AS draft_run_id,
  ad.created_at           AS draft_created_at,
  ad.current_version_number AS draft_current_version
FROM run_events re
LEFT JOIN article_briefs ab
  ON re.resolved_brief_id IS NOT NULL
  AND ab.id = re.resolved_brief_id::uuid
LEFT JOIN article_drafts ad
  ON re.resolved_draft_id IS NOT NULL
  AND ad.id = re.resolved_draft_id::uuid
ORDER BY re.occurred_at DESC;
