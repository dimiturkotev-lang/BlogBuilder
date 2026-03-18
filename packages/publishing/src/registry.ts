import type {
  PublishJobDispatchContext,
  PublishResolvedSiteContext,
  PublishSiteRegistration,
  PublisherHandler,
} from './types.js'
import { normalizePublishSiteCapabilities } from './site-capabilities.js'

interface SiteLookupKey {
  key: string
  slug: string
  domain: string
}

function normalizeIdentity(value: string | null | undefined): string {
  return (value ?? '').trim().toLowerCase()
}

function getLookupKey(context: PublishJobDispatchContext): SiteLookupKey {
  const key = normalizeIdentity(context.siteTarget.site.site_key)
  const slug = normalizeIdentity(context.siteTarget.site.slug)
  const domain = normalizeIdentity(context.siteTarget.site.domain)

  return {
    key: key || slug,
    slug,
    domain,
  }
}

function registrationMatchesContext(
  registration: PublishSiteRegistration,
  context: PublishJobDispatchContext,
): boolean {
  const target = context.siteTarget.site

  if (normalizeIdentity(registration.siteSlug) !== normalizeIdentity(target.slug)) {
    return false
  }

  if (!registration.siteDomain) {
    return true
  }

  return normalizeIdentity(registration.siteDomain) === normalizeIdentity(target.domain)
}

export class SitePublisherRegistry {
  private readonly registrationsByKey = new Map<string, PublishSiteRegistration>()
  private readonly registrationsBySlug = new Map<string, PublishSiteRegistration>()
  private readonly registrationsByDomain = new Map<string, PublishSiteRegistration>()

  register(registration: PublishSiteRegistration): void {
    const siteKey = normalizeIdentity(registration.siteKey)
    const siteSlug = normalizeIdentity(registration.siteSlug)
    const siteDomain = normalizeIdentity(registration.siteDomain)

    if (!siteKey) {
      throw new Error('Site registration requires a non-empty siteKey.')
    }

    if (!siteSlug) {
      throw new Error('Site registration requires a non-empty siteSlug.')
    }

    const existingByKey = this.registrationsByKey.get(siteKey)
    if (existingByKey && existingByKey !== registration) {
      throw new Error(`Duplicate site registration for siteKey "${registration.siteKey}".`)
    }

    const existingBySlug = this.registrationsBySlug.get(siteSlug)
    if (existingBySlug && existingBySlug !== registration) {
      throw new Error(`Duplicate site registration for siteSlug "${registration.siteSlug}".`)
    }

    if (siteDomain) {
      const existingByDomain = this.registrationsByDomain.get(siteDomain)
      if (existingByDomain && existingByDomain !== registration) {
        throw new Error(`Duplicate site registration for siteDomain "${registration.siteDomain}".`)
      }
    }

    this.registrationsByKey.set(siteKey, registration)
    this.registrationsBySlug.set(siteSlug, registration)

    if (siteDomain) {
      this.registrationsByDomain.set(siteDomain, registration)
    }
  }

  getRegisteredSites(): PublishSiteRegistration[] {
    return Array.from(this.registrationsByKey.values())
  }

  resolveSiteRegistration(context: PublishJobDispatchContext): PublishSiteRegistration | null {
    const lookup = getLookupKey(context)

    const candidate = this.registrationsByKey.get(lookup.key)
      ?? this.registrationsBySlug.get(lookup.slug)
      ?? this.registrationsByDomain.get(lookup.domain)

    if (!candidate) {
      return null
    }

    return registrationMatchesContext(candidate, context) ? candidate : null
  }

  async resolvePublisher(context: PublishJobDispatchContext): Promise<PublisherHandler | null> {
    const registration = this.resolveSiteRegistration(context)
    return registration?.publisher ?? null
  }

  resolveSiteCapabilities(context: PublishJobDispatchContext) {
    const registration = this.resolveSiteRegistration(context)
    return normalizePublishSiteCapabilities(registration?.config?.capabilities)
  }

  async resolveSiteContext(context: PublishJobDispatchContext): Promise<PublishResolvedSiteContext> {
    const registration = this.resolveSiteRegistration(context)

    return {
      registration,
      capabilities: normalizePublishSiteCapabilities(registration?.config?.capabilities),
    }
  }
}

export function createSitePublisherRegistry(
  registrations: PublishSiteRegistration[] = [],
): SitePublisherRegistry {
  const registry = new SitePublisherRegistry()

  for (const registration of registrations) {
    registry.register(registration)
  }

  return registry
}

export function createRegistryPublisherResolver(registry: SitePublisherRegistry) {
  return async (context: PublishJobDispatchContext): Promise<PublisherHandler | null> => {
    return registry.resolvePublisher(context)
  }
}

export function createRegistrySiteContextResolver(registry: SitePublisherRegistry) {
  return async (context: PublishJobDispatchContext): Promise<PublishResolvedSiteContext> => {
    return registry.resolveSiteContext(context)
  }
}
