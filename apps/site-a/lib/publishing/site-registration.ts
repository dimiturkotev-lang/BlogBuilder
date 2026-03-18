import 'server-only'

import type { PublishSiteRegistration } from '@shelly/publishing'
import { publishWithSiteAAdapter } from './publisher'
import { siteConfig } from '@/lib/site-config'

const SITE_A_KEY = 'site-a'

export const siteAPublishRegistration: PublishSiteRegistration = {
  siteKey: SITE_A_KEY,
  siteSlug: SITE_A_KEY,
  siteDomain: siteConfig.domain,
  publisher: publishWithSiteAAdapter,
  config: {
    metadata: {
      site_name: siteConfig.name,
    },
    routing: {
      articlesPathPrefix: siteConfig.articlesPathPrefix,
    },
  },
}
