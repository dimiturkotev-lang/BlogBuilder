-- Migration: phase10_multilingual_translation_foundation
-- Date: 2026-03-19
-- Purpose:
--   1) Introduce locale-first multilingual article modeling
--   2) Add translation family/linkage table
--   3) Enable per-site, per-locale targeting for content_request_targets
--   4) Add DB-backed site locale support
--
-- Notes:
-- - This is a foundation migration. App layer rollout should be staged.
-- - Backfill is included before NOT NULL enforcement.
-- - Keep this migration aligned with remote migration versioning workflow.

begin;

-- ---------------------------------------------------------------------------
-- 1) Locale on article_drafts
-- ---------------------------------------------------------------------------
alter table public.article_drafts
  add column if not exists locale text;

comment on column public.article_drafts.locale
  is 'BCP-47 locale for this draft (for example en, en-US, fr-FR). First-class content locale, independent of publish target rows.';

-- Backfill using target locale when available, else site default locale, else en.
update public.article_drafts ad
set locale = coalesce(
  (
    select crt.target_locale
    from public.content_request_targets crt
    where crt.content_request_id = ad.content_request_id
      and crt.target_locale is not null
    order by crt.created_at asc
    limit 1
  ),
  (
    select s.default_locale
    from public.content_request_targets crt
    join public.sites s on s.id = crt.site_id
    where crt.content_request_id = ad.content_request_id
    order by crt.created_at asc
    limit 1
  ),
  'en'
)
where ad.locale is null;

alter table public.article_drafts
  alter column locale set not null;

-- Basic BCP-47-lite check aligned with current ingestion validators.
do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'article_drafts_locale_bcp47_chk'
      and conrelid = 'public.article_drafts'::regclass
  ) then
    alter table public.article_drafts
      add constraint article_drafts_locale_bcp47_chk
      check (locale ~ '^[a-z]{2,3}(-[A-Z]{2,3})?$');
  end if;
end $$;

create index if not exists idx_article_drafts_locale
  on public.article_drafts (locale);

-- ---------------------------------------------------------------------------
-- 2) Locale + lineage on article_versions
-- ---------------------------------------------------------------------------
alter table public.article_versions
  add column if not exists locale text;

comment on column public.article_versions.locale
  is 'Snapshot locale copied from article_drafts.locale at version creation time.';

update public.article_versions av
set locale = ad.locale
from public.article_drafts ad
where ad.id = av.article_draft_id
  and av.locale is null;

alter table public.article_versions
  alter column locale set not null;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'article_versions_locale_bcp47_chk'
      and conrelid = 'public.article_versions'::regclass
  ) then
    alter table public.article_versions
      add constraint article_versions_locale_bcp47_chk
      check (locale ~ '^[a-z]{2,3}(-[A-Z]{2,3})?$');
  end if;
end $$;

create index if not exists idx_article_versions_locale
  on public.article_versions (locale);

alter table public.article_versions
  add column if not exists translation_source_version_id uuid references public.article_versions(id) on delete set null;

comment on column public.article_versions.translation_source_version_id
  is 'For translated versions, points to the source language article_versions.id used as translation baseline. Null for original/source versions.';

create index if not exists idx_article_versions_translation_source_version_id
  on public.article_versions (translation_source_version_id)
  where translation_source_version_id is not null;

-- ---------------------------------------------------------------------------
-- 3) Translation family/linkage table
-- ---------------------------------------------------------------------------
create table if not exists public.article_translations (
  id uuid primary key default gen_random_uuid(),
  article_draft_id uuid not null references public.article_drafts(id) on delete cascade,
  translation_family_id uuid not null,
  locale text not null,
  is_source boolean not null default false,
  source_article_draft_id uuid null references public.article_drafts(id) on delete set null,
  source_article_version_id uuid null references public.article_versions(id) on delete set null,
  translation_status text not null default 'not_requested',
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint article_translations_translation_status_chk
    check (translation_status = any (array[
      'not_requested'::text,
      'requested'::text,
      'in_progress'::text,
      'in_review'::text,
      'approved'::text,
      'published'::text,
      'rejected'::text,
      'stale_source'::text
    ])),
  constraint article_translations_locale_bcp47_chk
    check (locale ~ '^[a-z]{2,3}(-[A-Z]{2,3})?$'),
  constraint article_translations_source_requirements_chk
    check (
      (is_source = true and source_article_draft_id is null)
      or
      (is_source = false and source_article_draft_id is not null)
    )
);

comment on table public.article_translations
  is 'Maps each article_draft to a translation family and source lineage references. Enables multilingual sibling modeling without replacing article_drafts/article_versions.';

create unique index if not exists ux_article_translations_article_draft
  on public.article_translations (article_draft_id);

create unique index if not exists ux_article_translations_family_locale
  on public.article_translations (translation_family_id, locale);

create index if not exists idx_article_translations_source_draft
  on public.article_translations (source_article_draft_id)
  where source_article_draft_id is not null;

create index if not exists idx_article_translations_status
  on public.article_translations (translation_status);

-- Seed existing drafts as source-only translation families.
insert into public.article_translations (
  article_draft_id,
  translation_family_id,
  locale,
  is_source,
  source_article_draft_id,
  source_article_version_id,
  translation_status
)
select
  ad.id,
  gen_random_uuid(),
  ad.locale,
  true,
  null,
  null,
  case
    when ad.draft_status = 'approved' then 'approved'
    else 'not_requested'
  end
from public.article_drafts ad
where not exists (
  select 1
  from public.article_translations at
  where at.article_draft_id = ad.id
);

-- ---------------------------------------------------------------------------
-- 4) Per-site, per-locale content targets
-- ---------------------------------------------------------------------------
-- Ensure target_locale is populated so uniqueness can include locale safely.
update public.content_request_targets crt
set target_locale = s.default_locale
from public.sites s
where s.id = crt.site_id
  and crt.target_locale is null;

alter table public.content_request_targets
  alter column target_locale set not null;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'content_request_targets_target_locale_bcp47_chk'
      and conrelid = 'public.content_request_targets'::regclass
  ) then
    alter table public.content_request_targets
      add constraint content_request_targets_target_locale_bcp47_chk
      check (target_locale ~ '^[a-z]{2,3}(-[A-Z]{2,3})?$');
  end if;
end $$;

alter table public.content_request_targets
  drop constraint if exists content_request_targets_unique;

-- Preserve deterministic uniqueness per request, site, locale.
create unique index if not exists ux_content_request_targets_request_site_locale
  on public.content_request_targets (content_request_id, site_id, target_locale);

create index if not exists idx_crt_site_locale
  on public.content_request_targets (site_id, target_locale);

-- ---------------------------------------------------------------------------
-- 5) Site locale capabilities table
-- ---------------------------------------------------------------------------
create table if not exists public.site_locales (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null references public.sites(id) on delete cascade,
  locale text not null,
  is_default boolean not null default false,
  status text not null default 'active',
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint site_locales_status_chk
    check (status = any (array['active'::text, 'inactive'::text, 'deprecated'::text])),
  constraint site_locales_locale_bcp47_chk
    check (locale ~ '^[a-z]{2,3}(-[A-Z]{2,3})?$')
);

comment on table public.site_locales
  is 'DB-backed list of locales supported by each site. Used for translation target validation and per-site locale policy.';

create unique index if not exists ux_site_locales_site_locale
  on public.site_locales (site_id, locale);

create index if not exists idx_site_locales_default
  on public.site_locales (site_id, is_default)
  where is_default = true;

-- Seed defaults from sites.default_locale.
insert into public.site_locales (site_id, locale, is_default, status)
select s.id, s.default_locale, true, 'active'
from public.sites s
where not exists (
  select 1
  from public.site_locales sl
  where sl.site_id = s.id
    and sl.locale = s.default_locale
);

commit;
