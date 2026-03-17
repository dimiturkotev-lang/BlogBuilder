-- Migration: phase8_publish_job_claim_next_rpc
-- Version: 20260317164000
-- Purpose: Add next-eligible publish job claim RPC for worker polling.

begin;

create or replace function public.rpc_publish_job_claim_next(
  p_worker_id text,
  p_claim_ttl_seconds integer default 300,
  p_target_site_domain text default null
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
  v_candidate_id uuid;
begin
  select pj.id
  into v_candidate_id
  from public.publish_jobs pj
  join public.content_request_targets crt
    on crt.id = pj.content_request_target_id
  join public.sites s
    on s.id = crt.site_id
  where pj.job_status in ('queued', 'retry_scheduled')
    and pj.attempt_count < pj.max_attempts
    and (
      pj.job_status <> 'retry_scheduled'
      or pj.next_retry_at is null
      or pj.next_retry_at <= now()
    )
    and (
      p_target_site_domain is null
      or s.domain = p_target_site_domain
    )
  order by
    coalesce(pj.next_retry_at, pj.queued_at, pj.created_at) asc,
    pj.created_at asc
  for update skip locked
  limit 1;

  if v_candidate_id is null then
    return query select false, 'no_eligible_jobs'::text, null::jsonb;
    return;
  end if;

  return query
    select c.claimed, c.reason, c.job
    from public.rpc_publish_job_claim(
      v_candidate_id,
      p_worker_id,
      p_claim_ttl_seconds
    ) as c;
end;
$$;

revoke all on function public.rpc_publish_job_claim_next(text, integer, text) from public;
grant execute on function public.rpc_publish_job_claim_next(text, integer, text) to service_role;

commit;
