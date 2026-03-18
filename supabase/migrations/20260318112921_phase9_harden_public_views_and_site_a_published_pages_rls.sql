-- Migration: phase9_harden_public_views_and_site_a_published_pages_rls
-- Purpose: Remove SECURITY DEFINER behavior from public admin views and enable
--          conservative RLS for the temporary site-a publish sink table.

begin;

-- These public views are admin/internal read surfaces and do not require
-- SECURITY DEFINER semantics. Use invoker semantics so caller RLS applies.
alter view public.editorial_review_queue_v set (security_invoker = true);
alter view public.editorial_site_summary_v set (security_invoker = true);
alter view public.editorial_revision_queue_v set (security_invoker = true);
alter view public.editorial_approval_queue_v set (security_invoker = true);
alter view public.editorial_latest_approval_v set (security_invoker = true);
alter view public.editorial_content_overview_v set (security_invoker = true);
alter view public.editorial_latest_version_v set (security_invoker = true);
alter view public.ingestion_run_log set (security_invoker = true);

-- Temporary site-a publish sink: enforce RLS and allow only internal staff
-- reads plus admin mutation paths (service-role still bypasses RLS).
alter table public.site_a_published_pages enable row level security;

-- Ensure idempotent policy setup for environments where policies may already exist.
drop policy if exists site_a_published_pages_staff_select on public.site_a_published_pages;
drop policy if exists site_a_published_pages_admin_all on public.site_a_published_pages;

create policy site_a_published_pages_staff_select
  on public.site_a_published_pages
  for select
  using (get_staff_role() = any (array['admin', 'editor', 'reviewer']));

create policy site_a_published_pages_admin_all
  on public.site_a_published_pages
  for all
  using (get_staff_role() = 'admin')
  with check (get_staff_role() = 'admin');

commit;
