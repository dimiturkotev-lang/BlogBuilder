-- Migration: phase10_create_article_translations
-- Purpose: Lightweight MVP translation table for Phase 10 multilingual publishing.
--          Plain-text translated fields linked to an approved source article_version.

begin;

create table public.article_translations (
  id                  uuid        primary key default gen_random_uuid(),
  article_version_id  uuid        not null references public.article_versions(id) on delete cascade,
  locale              text        not null,
  title               text        not null,
  slug                text        not null,
  excerpt             text,
  body_text           text        not null,
  seo_title           text,
  seo_description     text,
  seo_keywords        text[]      not null default '{}',
  translation_status  text        not null default 'draft',
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),

  constraint article_translations_version_locale_uk
    unique (article_version_id, locale),

  constraint article_translations_status_check
    check (translation_status in ('draft', 'approved'))
);

create index ix_article_translations_locale_status
  on public.article_translations (locale, translation_status);

-- Auto-update updated_at on row modification.
create or replace function public.set_article_translations_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger trg_article_translations_updated_at
before update on public.article_translations
for each row
execute function public.set_article_translations_updated_at();

commit;
