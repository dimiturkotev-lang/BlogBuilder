-- Migration: seed_sites
-- Seeds the `sites` table with the initial site entries for the Shelly pipeline.
--
-- MULTI-SITE PATTERN:
--   Each deployed website gets one row in this table.
--   The `slug` is the stable internal identifier used throughout the pipeline.
--   The `domain` should match NEXT_PUBLIC_SITE_DOMAIN in that site's .env.local.
--   Add a new INSERT block for each new site — never delete existing rows here.
--
-- TO ADD SITE-B:
--   Run this INSERT (or add it to this file and re-apply for new environments):
--
--   INSERT INTO sites (slug, name, domain, status, default_locale)
--   VALUES ('site-b', 'Shelly Site B', 'site-b.example.com', 'active', 'en')
--   ON CONFLICT (slug) DO NOTHING;


-- ── Site A ────────────────────────────────────────────────────────────────────
-- Local dev domain: localhost (matches NEXT_PUBLIC_SITE_DOMAIN in apps/site-a/.env.local)
-- Production: update `domain` to the live domain before deploying to production.

INSERT INTO sites (slug, name, domain, status, default_locale)
VALUES ('site-a', 'Shelly Site A', 'localhost', 'active', 'en')
ON CONFLICT (slug) DO NOTHING;
