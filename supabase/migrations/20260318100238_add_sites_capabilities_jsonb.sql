-- Migration: add_sites_capabilities_jsonb
-- Purpose: allow durable, per-site capability overrides for publishing/preview/layout behavior.

alter table public.sites
  add column if not exists capabilities jsonb not null default '{}'::jsonb;

comment on column public.sites.capabilities is
  'Optional site capability overrides merged with app registration defaults. JSON object only.';

alter table public.sites
  drop constraint if exists sites_capabilities_object_check;

alter table public.sites
  add constraint sites_capabilities_object_check
  check (jsonb_typeof(capabilities) = 'object');
