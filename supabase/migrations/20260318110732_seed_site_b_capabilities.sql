-- Migration: seed_site_b_capabilities
-- Purpose: seed Site B row (if missing) and initialize capability overrides.

insert into public.sites (slug, name, domain, status, default_locale)
values ('site-b', 'Shelly Site B', 'site-b.example.com', 'active', 'en')
on conflict (slug) do nothing;

update public.sites
set capabilities = jsonb_build_object(
  'layouts', jsonb_build_object('policy', 'all_registered'),
  'preview', jsonb_build_object('enabled', true, 'mode', 'read_only'),
  'publishing', jsonb_build_object(
    'enabled', true,
    'targetType', 'minimal_phase9_validation',
    'workerId', 'site-b-publisher-worker',
    'claimTtlSecondsDefault', 300
  ),
  'assets', jsonb_build_object('enforceSlotMediaAssignments', false, 'allowExternalImages', true),
  'workflow', jsonb_build_object('adminWorkflowVisible', false, 'requiresFinalApproval', false),
  'featureFlags', jsonb_build_object('minimal_publishing_validation', true)
),
updated_at = now()
where slug = 'site-b';
