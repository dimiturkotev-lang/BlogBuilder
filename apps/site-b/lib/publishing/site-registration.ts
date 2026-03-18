import 'server-only'

import type { PublishSiteRegistration } from '@shelly/publishing'
import { publishWithSiteBAdapter } from './publisher'
import { siteConfig } from '@/lib/site-config'

export const siteBPublishRegistration: PublishSiteRegistration = {
  siteKey: siteConfig.siteKey,
  siteSlug: siteConfig.siteKey,
  siteDomain: siteConfig.domain,
  publisher: publishWithSiteBAdapter,
  config: {
    metadata: {
      site_name: siteConfig.name,
      publish_target: siteConfig.publishCapabilities.publishing.targetType,
    },
    routing: {
      articlesPathPrefix: siteConfig.articlesPathPrefix,
    },
    capabilities: siteConfig.publishCapabilities,
  },
}
