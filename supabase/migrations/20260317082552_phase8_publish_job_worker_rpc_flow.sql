-- Migration: phase8_publish_job_worker_rpc_flow
-- Version: 20260317150000
-- Purpose: Add publish job RPC claim/complete/retry flow and align legacy status checks/views to Phase 8 lifecycle.

begin;

-- Remove legacy status constraint that conflicts with Phase 8 statuses.
alter table public.publish_jobs
  drop constraint if exists publish_jobs_job_status_check;

-- Keep published read model aligned with Phase 8 status vocabulary.
create or replace view public.published_articles_v
with (security_invoker = true)
as
select distinct on (s.id, av.slug)
  pj.id as publish_job_id,
  pj.payload_snapshot,
  pj.published_url,
  coalesce(pj.published_at, pj.completed_at) as published_at,
  pj.publish_mode,
  pj.article_version_id,
  pj.article_draft_id,
  av.version_number,
  av.layout_key_snap,
  av.slug as article_slug,
  av.title,
  av.excerpt,
  av.seo_title,
  av.seo_description,
  av.seo_keywords,
  av.created_at as version_created_at,
  s.id as site_id,
  s.slug as site_slug,
  s.name as site_name,
  s.domain as site_domain,
  s.default_locale,
  crt.id as content_request_target_id,
  crt.target_locale
from public.publish_jobs pj
join public.content_request_targets crt on crt.id = pj.content_request_target_id
join public.sites s on s.id = crt.site_id
join public.article_versions av on av.id = pj.article_version_id
where pj.job_status = 'published'
  and pj.publish_mode <> 'draft_preview'
  and pj.article_version_id is not null
  and s.status = 'active'
order by s.id, av.slug, coalesce(pj.published_at, pj.completed_at) desc;

create or replace function public.rpc_publish_job_claim(
  p_job_id uuid,
  p_worker_id text,
  p_claim_ttl_seconds integer default 300
)
returns table (
  claimed boolean,
  reason text,
  job jsonb
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_now timestamptz := now();
  v_row public.publish_jobs%rowtype;
  v_claimed public.publish_jobs%rowtype;
begin
  select *
  into v_row
  from public.publish_jobs
  where id = p_job_id
  for update;

  if not found then
    return query select false, 'not_found'::text, null::jsonb;
    return;
  end if;

  if v_row.job_status = 'published' then
    return query select false, 'already_published'::text, to_jsonb(v_row);
    return;
  end if;

  if v_row.job_status = 'canceled' then
    return query select false, 'already_canceled'::text, to_jsonb(v_row);
    return;
  end if;

  if v_row.job_status = 'failed' and v_row.attempt_count >= v_row.max_attempts then
    return query select false, 'max_attempts_exhausted'::text, to_jsonb(v_row);
    return;
  end if;

  if v_row.job_status = 'processing'
     and v_row.claim_expires_at is not null
     and v_row.claim_expires_at > v_now then
    return query select false, 'already_claimed'::text, to_jsonb(v_row);
    return;
  end if;

  if v_row.job_status not in ('queued', 'retry_scheduled', 'processing') then
    return query select false, 'not_claimable_status'::text, to_jsonb(v_row);
    return;
  end if;

  if v_row.job_status = 'retry_scheduled'
     and v_row.next_retry_at is not null
     and v_row.next_retry_at > v_now then
    return query select false, 'retry_not_due'::text, to_jsonb(v_row);
    return;
  end if;

  if v_row.attempt_count >= v_row.max_attempts then
    return query select false, 'max_attempts_exhausted'::text, to_jsonb(v_row);
    return;
  end if;

  update public.publish_jobs
  set
    job_status = 'processing',
    attempt_count = attempt_count + 1,
    retry_count = greatest(retry_count, attempt_count + 1),
    last_attempted_at = v_now,
    started_at = coalesce(started_at, v_now),
    claimed_by = p_worker_id,
    claimed_at = v_now,
    claim_expires_at = v_now + make_interval(secs => greatest(p_claim_ttl_seconds, 30)),
    next_retry_at = null,
    updated_at = v_now
  where id = v_row.id
  returning * into v_claimed;

  return query select true, null::text, to_jsonb(v_claimed);
end;
$$;

create or replace function public.rpc_publish_job_complete(
  p_job_id uuid,
  p_worker_id text,
  p_published_url text,
  p_external_reference text default null,
  p_payload_snapshot jsonb default null,
  p_published_at timestamptz default now()
)
returns table (
  updated boolean,
  reason text,
  job jsonb
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.publish_jobs%rowtype;
  v_updated public.publish_jobs%rowtype;
begin
  select *
  into v_row
  from public.publish_jobs
  where id = p_job_id
  for update;

  if not found then
    return query select false, 'not_found'::text, null::jsonb;
    return;
  end if;

  if v_row.job_status <> 'processing' then
    return query select false, 'not_processing'::text, to_jsonb(v_row);
    return;
  end if;

  if v_row.claimed_by is not null and v_row.claimed_by <> p_worker_id then
    return query select false, 'claim_mismatch'::text, to_jsonb(v_row);
    return;
  end if;

  update public.publish_jobs
  set
    job_status = 'published',
    published_url = p_published_url,
    external_reference = coalesce(p_external_reference, external_reference),
    payload_snapshot = coalesce(p_payload_snapshot, payload_snapshot),
    published_at = coalesce(p_published_at, now()),
    completed_at = now(),
    failed_at = null,
    last_error_code = null,
    last_error_message = null,
    claimed_by = null,
    claimed_at = null,
    claim_expires_at = null,
    next_retry_at = null,
    updated_at = now()
  where id = v_row.id
  returning * into v_updated;

  return query select true, null::text, to_jsonb(v_updated);
end;
$$;

create or replace function public.rpc_publish_job_retry(
  p_job_id uuid,
  p_worker_id text,
  p_error_code text,
  p_error_message text,
  p_next_retry_at timestamptz default null,
  p_force_failed boolean default false
)
returns table (
  updated boolean,
  reason text,
  terminal_status text,
  job jsonb
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.publish_jobs%rowtype;
  v_updated public.publish_jobs%rowtype;
  v_can_retry boolean;
  v_retry_at timestamptz;
  v_terminal_status text;
begin
  select *
  into v_row
  from public.publish_jobs
  where id = p_job_id
  for update;

  if not found then
    return query select false, 'not_found'::text, null::text, null::jsonb;
    return;
  end if;

  if v_row.job_status <> 'processing' then
    return query select false, 'not_processing'::text, v_row.job_status, to_jsonb(v_row);
    return;
  end if;

  if v_row.claimed_by is not null and v_row.claimed_by <> p_worker_id then
    return query select false, 'claim_mismatch'::text, v_row.job_status, to_jsonb(v_row);
    return;
  end if;

  v_can_retry := (not p_force_failed) and (v_row.attempt_count < v_row.max_attempts);

  if v_can_retry then
    v_retry_at := coalesce(p_next_retry_at, now() + interval '5 minutes');
    v_terminal_status := 'retry_scheduled';
  else
    v_retry_at := null;
    v_terminal_status := 'failed';
  end if;

  update public.publish_jobs
  set
    job_status = v_terminal_status,
    next_retry_at = v_retry_at,
    last_error_code = p_error_code,
    last_error_message = left(coalesce(p_error_message, 'publish_failed'), 2000),
    failed_at = now(),
    claimed_by = null,
    claimed_at = null,
    claim_expires_at = null,
    updated_at = now()
  where id = v_row.id
  returning * into v_updated;

  return query select true, null::text, v_terminal_status, to_jsonb(v_updated);
end;
$$;

revoke all on function public.rpc_publish_job_claim(uuid, text, integer) from public;
revoke all on function public.rpc_publish_job_complete(uuid, text, text, text, jsonb, timestamptz) from public;
revoke all on function public.rpc_publish_job_retry(uuid, text, text, text, timestamptz, boolean) from public;

grant execute on function public.rpc_publish_job_claim(uuid, text, integer) to service_role;
grant execute on function public.rpc_publish_job_complete(uuid, text, text, text, jsonb, timestamptz) to service_role;
grant execute on function public.rpc_publish_job_retry(uuid, text, text, text, timestamptz, boolean) to service_role;

commit;
