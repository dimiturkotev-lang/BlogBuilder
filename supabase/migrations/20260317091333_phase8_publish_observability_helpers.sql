-- Migration: phase8_publish_observability_helpers
-- Version: 20260317121500
-- Purpose: Add lightweight aggregate RPC for Phase 8 publish observability.

begin;

create or replace function public.rpc_publish_observability_summary(
  p_window interval default interval '24 hours'
)
returns table (
  total_jobs_created bigint,
  total_published bigint,
  total_failed bigint,
  total_retry_scheduled bigint,
  total_canceled bigint,
  avg_attempts_per_published_job numeric,
  recent_success_rate numeric,
  recent_failed_count bigint,
  recent_retry_scheduled_count bigint,
  recent_published_count bigint,
  recent_total_terminal_count bigint,
  recent_window_started_at timestamptz,
  per_site_status_counts jsonb
)
language sql
security definer
set search_path = public
as $$
with window_anchor as (
  select now() - greatest(coalesce(p_window, interval '24 hours'), interval '1 hour') as since
),
all_time as (
  select
    count(*)::bigint as total_jobs_created,
    count(*) filter (where pj.job_status = 'published')::bigint as total_published,
    count(*) filter (where pj.job_status = 'failed')::bigint as total_failed,
    count(*) filter (where pj.job_status = 'retry_scheduled')::bigint as total_retry_scheduled,
    count(*) filter (where pj.job_status = 'canceled')::bigint as total_canceled,
    avg(pj.attempt_count::numeric) filter (where pj.job_status = 'published') as avg_attempts_per_published_job
  from public.publish_jobs pj
),
recent as (
  select
    count(*) filter (
      where pj.job_status = 'published'
        and coalesce(pj.published_at, pj.updated_at, pj.created_at) >= (select since from window_anchor)
    )::bigint as recent_published_count,
    count(*) filter (
      where pj.job_status = 'failed'
        and coalesce(pj.failed_at, pj.updated_at, pj.created_at) >= (select since from window_anchor)
    )::bigint as recent_failed_count,
    count(*) filter (
      where pj.job_status = 'retry_scheduled'
        and coalesce(pj.last_attempted_at, pj.updated_at, pj.created_at) >= (select since from window_anchor)
    )::bigint as recent_retry_scheduled_count,
    (select since from window_anchor) as recent_window_started_at
  from public.publish_jobs pj
),
per_site_grouped as (
  select
    s.id as site_id,
    s.slug as site_slug,
    s.domain as site_domain,
    count(*)::bigint as total_jobs,
    count(*) filter (where pj.job_status = 'published')::bigint as published,
    count(*) filter (where pj.job_status = 'failed')::bigint as failed,
    count(*) filter (where pj.job_status = 'retry_scheduled')::bigint as retry_scheduled,
    count(*) filter (where pj.job_status = 'queued')::bigint as queued,
    count(*) filter (where pj.job_status = 'processing')::bigint as processing,
    count(*) filter (where pj.job_status = 'canceled')::bigint as canceled
  from public.publish_jobs pj
  join public.content_request_targets crt on crt.id = pj.content_request_target_id
  join public.sites s on s.id = crt.site_id
  group by s.id, s.slug, s.domain
),
per_site as (
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'site_id', psg.site_id,
        'site_slug', psg.site_slug,
        'site_domain', psg.site_domain,
        'total_jobs', psg.total_jobs,
        'published', psg.published,
        'failed', psg.failed,
        'retry_scheduled', psg.retry_scheduled,
        'queued', psg.queued,
        'processing', psg.processing,
        'canceled', psg.canceled
      )
      order by psg.site_slug
    ),
    '[]'::jsonb
  ) as per_site_status_counts
  from per_site_grouped psg
)
select
  at.total_jobs_created,
  at.total_published,
  at.total_failed,
  at.total_retry_scheduled,
  at.total_canceled,
  round(at.avg_attempts_per_published_job, 2) as avg_attempts_per_published_job,
  case
    when (r.recent_published_count + r.recent_failed_count) = 0 then null
    else round((r.recent_published_count::numeric / (r.recent_published_count + r.recent_failed_count)::numeric) * 100, 2)
  end as recent_success_rate,
  r.recent_failed_count,
  r.recent_retry_scheduled_count,
  r.recent_published_count,
  (r.recent_published_count + r.recent_failed_count)::bigint as recent_total_terminal_count,
  r.recent_window_started_at,
  ps.per_site_status_counts
from all_time at
cross join recent r
cross join per_site ps;
$$;

revoke all on function public.rpc_publish_observability_summary(interval) from public;
grant execute on function public.rpc_publish_observability_summary(interval) to service_role;

comment on function public.rpc_publish_observability_summary(interval)
is 'Phase 8 lightweight observability helper. Durable source-of-truth remains publish_jobs; this RPC provides aggregate health metrics for internal operations surfaces.';

commit;
