import 'server-only'

import type { PublishSiteRegistration } from '@shelly/publishing'
import { publishWithSiteAAdapter } from './publisher'
import { siteConfig } from '@/lib/site-config'

export const siteAPublishRegistration: PublishSiteRegistration = {
  siteKey: siteConfig.siteKey,
  siteSlug: siteConfig.siteKey,
  siteDomain: siteConfig.domain,
  publisher: publishWithSiteAAdapter,
  config: {
    metadata: {
      site_name: siteConfig.name,
    },
    routing: {
      articlesPathPrefix: siteConfig.articlesPathPrefix,
    },
    capabilities: siteConfig.publishCapabilities,
  },
}
