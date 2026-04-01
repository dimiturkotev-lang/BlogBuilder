-- Migration: enable_rls_on_article_translations
-- Purpose: Resolve Security Advisor error by enabling RLS on public.article_translations.

begin;

alter table public.article_translations enable row level security;

commit;
