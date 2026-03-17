-- Migration: phase8_site_a_published_pages_temporary_target
-- Version: 20260317124500
-- Purpose: Temporary site-a publishing target with deterministic upsert behavior.

begin;

create table if not exists public.site_a_published_pages (
  id uuid primary key default gen_random_uuid(),
  publish_job_id uuid not null references public.publish_jobs(id) on delete cascade,
  site_id uuid not null references public.sites(id) on delete restrict,
  content_request_target_id uuid not null references public.content_request_targets(id) on delete restrict,
  article_draft_id uuid not null references public.article_drafts(id) on delete restrict,
  article_version_id uuid not null references public.article_versions(id) on delete restrict,
  slug text not null,
  canonical_path text not null,
  canonical_url text not null,
  title text not null,
  excerpt text null,
  seo_title text null,
  seo_description text null,
  seo_keywords text[] not null default '{}',
  layout_id uuid not null references public.layouts(id) on delete restrict,
  layout_key text not null,
  body_structured jsonb not null,
  slot_assignments jsonb not null,
  referenced_assets jsonb not null default '[]'::jsonb,
  publish_payload jsonb not null,
  payload_hash text not null,
  published_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint site_a_published_pages_publish_job_uk unique (publish_job_id),
  constraint site_a_published_pages_site_slug_uk unique (site_id, slug)
);

create index if not exists ix_site_a_published_pages_site_slug
  on public.site_a_published_pages (site_id, slug);

create index if not exists ix_site_a_published_pages_version
  on public.site_a_published_pages (article_version_id, published_at desc);

create index if not exists ix_site_a_published_pages_publish_job
  on public.site_a_published_pages (publish_job_id);

comment on table public.site_a_published_pages is
  'Phase 8 temporary site-a publish target. Durable contract: publish_jobs lifecycle and payloads. Replaceable surface: this table can be swapped for external publish sinks in later phases.';

comment on column public.site_a_published_pages.publish_payload is
  'Temporary persisted site-a page payload for deterministic testing/replay until final production target is finalized.';

commit;
