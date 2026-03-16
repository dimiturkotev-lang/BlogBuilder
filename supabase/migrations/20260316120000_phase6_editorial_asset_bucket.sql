-- Migration: phase6_editorial_asset_bucket
-- Purpose:
-- 1) Ensure the MVP editorial image bucket exists.
-- 2) Keep one bucket for now and isolate sites via object path prefixes:
--    sites/{site_slug}/editorial-images/...

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'article-media',
  'article-media',
  true,
  10485760,
  array['image/jpeg', 'image/png', 'image/webp', 'image/gif']::text[]
)
on conflict (id) do update
set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;
