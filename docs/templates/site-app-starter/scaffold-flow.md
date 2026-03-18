# Scaffold to Working Publish Target

1. Copy this starter into apps/site-x and rename .template files.
2. Fill lib/site-config.ts placeholders and set environment variables.
3. Add Supabase migration to insert or update public.sites row and optional capabilities JSON.
4. Implement lib/publishing/publisher.ts with site delivery behavior.
5. Confirm lib/publishing/site-registration.ts maps routing and capabilities from siteConfig.
6. Use lib/publishing/worker.ts shared registry resolvers: createSitePublisherRegistry, createRegistryPublisherResolver, createRegistrySiteContextResolver.
7. Validate published page data flow through shared payload helpers in lib/api.ts.
8. Validate article routes and metadata generation.
9. Run:
   - pnpm --filter @shelly/publishing build
   - pnpm --filter @shelly/rendering build
   - pnpm --filter @shelly/site-x typecheck
