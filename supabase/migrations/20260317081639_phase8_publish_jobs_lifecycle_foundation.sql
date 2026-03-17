-- Migration: phase8_publish_jobs_lifecycle_foundation
-- Version: 20260317113000
-- Purpose: Make publish_jobs the durable source of truth for publishing execution.

begin;

-- 1) Normalize legacy statuses to the Phase 8 lifecycle vocabulary.
update public.publish_jobs
set job_status = 'processing'
where job_status = 'running';

update public.publish_jobs
set job_status = 'published'
where job_status = 'completed';

update public.publish_jobs
set job_status = 'canceled'
where job_status in ('cancelled', 'skipped');

-- 2) Add retry, observability, and lock metadata.
alter table public.publish_jobs
  add column if not exists attempt_count integer not null default 0,
  add column if not exists max_attempts integer not null default 5,
  add column if not exists last_attempted_at timestamptz null,
  add column if not exists next_retry_at timestamptz null,
  add column if not exists published_url text null,
  add column if not exists published_at timestamptz null,
  add column if not exists last_error_code text null,
  add column if not exists last_error_message text null,
  add column if not exists claimed_by text null,
  add column if not exists claimed_at timestamptz null,
  add column if not exists claim_expires_at timestamptz null;

-- 3) Backfill published_at from completed_at when available.
do $$
begin
  if exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'publish_jobs'
      and column_name = 'completed_at'
  ) then
    execute $sql$
      update public.publish_jobs
      set published_at = coalesce(published_at, completed_at, created_at)
      where job_status = 'published'
    $sql$;
  else
    update public.publish_jobs
    set published_at = coalesce(published_at, created_at)
    where job_status = 'published';
  end if;
end
$$;

-- 4) Core lifecycle guardrails.
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'publish_jobs_job_status_phase8_chk'
      and conrelid = 'public.publish_jobs'::regclass
  ) then
    alter table public.publish_jobs
      add constraint publish_jobs_job_status_phase8_chk
      check (job_status in ('queued', 'processing', 'published', 'failed', 'retry_scheduled', 'canceled'));
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'publish_jobs_attempt_bounds_chk'
      and conrelid = 'public.publish_jobs'::regclass
  ) then
    alter table public.publish_jobs
      add constraint publish_jobs_attempt_bounds_chk
      check (attempt_count >= 0 and max_attempts > 0 and attempt_count <= max_attempts);
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'publish_jobs_retry_requires_next_retry_chk'
      and conrelid = 'public.publish_jobs'::regclass
  ) then
    alter table public.publish_jobs
      add constraint publish_jobs_retry_requires_next_retry_chk
      check (job_status <> 'retry_scheduled' or next_retry_at is not null);
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'publish_jobs_published_requires_timestamp_chk'
      and conrelid = 'public.publish_jobs'::regclass
  ) then
    alter table public.publish_jobs
      add constraint publish_jobs_published_requires_timestamp_chk
      check (job_status <> 'published' or published_at is not null);
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'publish_jobs_processing_requires_claim_chk'
      and conrelid = 'public.publish_jobs'::regclass
  ) then
    alter table public.publish_jobs
      add constraint publish_jobs_processing_requires_claim_chk
      check (
        job_status <> 'processing'
        or (
          claimed_by is not null
          and claimed_at is not null
          and claim_expires_at is not null
        )
      );
  end if;
end
$$;

-- 5) Idempotency and claim/retry query performance.
create unique index if not exists ux_publish_jobs_active_target_draft
  on public.publish_jobs (content_request_target_id, article_draft_id)
  where job_status in ('queued', 'processing', 'retry_scheduled');

create index if not exists ix_publish_jobs_queue_claim
  on public.publish_jobs (job_status, next_retry_at, created_at)
  where job_status in ('queued', 'retry_scheduled');

create index if not exists ix_publish_jobs_processing_lock_expiry
  on public.publish_jobs (claim_expires_at)
  where job_status = 'processing';

create index if not exists ix_publish_jobs_published_lookup
  on public.publish_jobs (content_request_target_id, article_draft_id, published_at desc)
  where job_status = 'published';

-- 6) Enforce allowed status transitions at write time.
create or replace function public.enforce_publish_jobs_status_transition()
returns trigger
language plpgsql
as $$
begin
  if new.job_status = old.job_status then
    return new;
  end if;

  if old.job_status = 'queued' and new.job_status in ('processing', 'canceled') then
    return new;
  end if;

  if old.job_status = 'processing' and new.job_status in ('published', 'failed', 'retry_scheduled', 'canceled') then
    return new;
  end if;

  if old.job_status = 'retry_scheduled' and new.job_status in ('queued', 'processing', 'canceled') then
    return new;
  end if;

  if old.job_status = 'failed' and new.job_status in ('retry_scheduled', 'canceled') then
    return new;
  end if;

  raise exception 'Invalid publish_jobs status transition: % -> %', old.job_status, new.job_status;
end;
$$;

drop trigger if exists trg_publish_jobs_status_transition on public.publish_jobs;

create trigger trg_publish_jobs_status_transition
before update of job_status on public.publish_jobs
for each row
execute function public.enforce_publish_jobs_status_transition();

commit;
