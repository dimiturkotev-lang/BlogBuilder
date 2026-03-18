import 'server-only'

import type { PublishSiteRegistration } from '@shelly/publishing'
import { publishWithSiteBAdapter } from './publisher'
import { siteConfig } from '@/lib/site-config'

const SITE_B_KEY = 'site-b'

export const siteBPublishRegistration: PublishSiteRegistration = {
  siteKey: SITE_B_KEY,
  siteSlug: SITE_B_KEY,
  siteDomain: siteConfig.domain,
  publisher: publishWithSiteBAdapter,
  config: {
    metadata: {
      site_name: siteConfig.name,
      publish_target: 'minimal_phase9_validation',
    },
    routing: {
      articlesPathPrefix: siteConfig.articlesPathPrefix,
    },
  },
}