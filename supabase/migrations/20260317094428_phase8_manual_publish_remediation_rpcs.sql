-- Migration: phase8_manual_publish_remediation_rpcs
-- Version: 20260317153000
-- Purpose: Add controlled manual retry/republish preparation RPCs for internal Phase 8 remediation.

begin;

create or replace function public.rpc_publish_job_manual_retry_prepare(
  p_job_id uuid
)
returns table (
  accepted boolean,
  reason text,
  target_job_id uuid,
  target_job_status text
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.publish_jobs%rowtype;
  v_updated public.publish_jobs%rowtype;
  v_next_max_attempts integer;
begin
  select *
  into v_row
  from public.publish_jobs
  where id = p_job_id
  for update;

  if not found then
    return query select false, 'not_found'::text, null::uuid, null::text;
    return;
  end if;

  if v_row.job_status = 'processing' then
    return query select false, 'already_processing'::text, v_row.id, v_row.job_status;
    return;
  end if;

  if v_row.job_status <> 'failed' then
    return query select false, 'not_failed'::text, v_row.id, v_row.job_status;
    return;
  end if;

  v_next_max_attempts := greatest(v_row.max_attempts, v_row.attempt_count + 1);

  update public.publish_jobs
  set
    job_status = 'retry_scheduled',
    next_retry_at = now(),
    max_attempts = v_next_max_attempts,
    claimed_by = null,
    claimed_at = null,
    claim_expires_at = null,
    updated_at = now()
  where id = v_row.id
  returning * into v_updated;

  return query select true, 'retry_scheduled'::text, v_updated.id, v_updated.job_status;
end;
$$;

create or replace function public.rpc_publish_job_manual_republish_prepare(
  p_source_job_id uuid,
  p_require_mismatch boolean default true
)
returns table (
  accepted boolean,
  reason text,
  target_job_id uuid,
  target_job_status text,
  source_job_status text
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_source public.publish_jobs%rowtype;
  v_existing public.publish_jobs%rowtype;
  v_inserted public.publish_jobs%rowtype;
  v_latest_reconciliation_outcome text;
begin
  select *
  into v_source
  from public.publish_jobs
  where id = p_source_job_id
  for update;

  if not found then
    return query select false, 'not_found'::text, null::uuid, null::text, null::text;
    return;
  end if;

  if v_source.job_status = 'processing' then
    return query select false, 'already_processing'::text, v_source.id, v_source.job_status, v_source.job_status;
    return;
  end if;

  if v_source.job_status <> 'published' then
    return query select false, 'not_published'::text, v_source.id, v_source.job_status, v_source.job_status;
    return;
  end if;

  if p_require_mismatch then
    select l.details -> 'reconciliation' ->> 'outcome'
    into v_latest_reconciliation_outcome
    from public.logs l
    where l.entity_type = 'publish_job'
      and l.entity_id = v_source.id
      and l.event_type = 'publish_job_reconciled'
    order by l.created_at desc, l.id desc
    limit 1;

    if v_latest_reconciliation_outcome is null then
      return query select false, 'reconciliation_required'::text, v_source.id, v_source.job_status, v_source.job_status;
      return;
    end if;

    if v_latest_reconciliation_outcome not in ('mismatch', 'missing') then
      return query select false, 'not_mismatched'::text, v_source.id, v_source.job_status, v_source.job_status;
      return;
    end if;
  end if;

  select *
  into v_existing
  from public.publish_jobs
  where content_request_target_id = v_source.content_request_target_id
    and article_draft_id = v_source.article_draft_id
    and job_status in ('queued', 'processing', 'retry_scheduled')
  order by created_at desc
  limit 1
  for update;

  if found then
    return query select true, 'active_job_exists'::text, v_existing.id, v_existing.job_status, v_source.job_status;
    return;
  end if;

  insert into public.publish_jobs (
    article_draft_id,
    article_version_id,
    content_request_target_id,
    job_status,
    publish_mode,
    payload_snapshot,
    queued_at,
    retry_count,
    attempt_count,
    max_attempts,
    published_url,
    published_at,
    last_error_code,
    last_error_message,
    claimed_by,
    claimed_at,
    claim_expires_at,
    started_at,
    completed_at,
    failed_at,
    updated_at
  )
  values (
    v_source.article_draft_id,
    v_source.article_version_id,
    v_source.content_request_target_id,
    'queued',
    v_source.publish_mode,
    v_source.payload_snapshot,
    now(),
    0,
    0,
    greatest(v_source.max_attempts, 1),
    null,
    null,
    null,
    null,
    null,
    null,
    null,
    null,
    null,
    null,
    now()
  )
  returning * into v_inserted;

  return query select true, 'republish_queued'::text, v_inserted.id, v_inserted.job_status, v_source.job_status;
end;
$$;

revoke all on function public.rpc_publish_job_manual_retry_prepare(uuid) from public;
revoke all on function public.rpc_publish_job_manual_republish_prepare(uuid, boolean) from public;

grant execute on function public.rpc_publish_job_manual_retry_prepare(uuid) to service_role;
grant execute on function public.rpc_publish_job_manual_republish_prepare(uuid, boolean) to service_role;

commit;
