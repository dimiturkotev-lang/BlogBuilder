import type {
  PublishPermalinkContext,
  PublishSiteCapabilities,
  PublishSiteCapabilitiesInput,
  PublishSiteRoutingConfig,
} from './types.js'

const DEFAULT_ARTICLES_PATH_PREFIX = '/articles'

export const DEFAULT_PUBLISH_SITE_CAPABILITIES: PublishSiteCapabilities = {
  layouts: {
    policy: 'all_registered',
  },
  preview: {
    enabled: true,
    mode: 'full',
  },
  publishing: {
    enabled: true,
    targetType: 'unspecified',
  },
  assets: {
    enforceSlotMediaAssignments: false,
  },
  workflow: {
    adminWorkflowVisible: true,
  },
  featureFlags: {},
}

export function normalizePublishSiteCapabilities(
  input?: PublishSiteCapabilitiesInput,
): PublishSiteCapabilities {
  return {
    layouts: {
      policy: input?.layouts?.policy ?? DEFAULT_PUBLISH_SITE_CAPABILITIES.layouts.policy,
      enabledLayoutKeys: input?.layouts?.enabledLayoutKeys ?? undefined,
    },
    preview: {
      enabled: input?.preview?.enabled ?? DEFAULT_PUBLISH_SITE_CAPABILITIES.preview.enabled,
      mode: input?.preview?.mode ?? DEFAULT_PUBLISH_SITE_CAPABILITIES.preview.mode,
    },
    publishing: {
      enabled: input?.publishing?.enabled ?? DEFAULT_PUBLISH_SITE_CAPABILITIES.publishing.enabled,
      targetType: input?.publishing?.targetType ?? DEFAULT_PUBLISH_SITE_CAPABILITIES.publishing.targetType,
      workerId: input?.publishing?.workerId,
      claimTtlSecondsDefault: input?.publishing?.claimTtlSecondsDefault,
    },
    assets: {
      enforceSlotMediaAssignments:
        input?.assets?.enforceSlotMediaAssignments
        ?? DEFAULT_PUBLISH_SITE_CAPABILITIES.assets.enforceSlotMediaAssignments,
      allowExternalImages: input?.assets?.allowExternalImages,
      allowedMimeTypes: input?.assets?.allowedMimeTypes,
    },
    workflow: {
      adminWorkflowVisible:
        input?.workflow?.adminWorkflowVisible
        ?? DEFAULT_PUBLISH_SITE_CAPABILITIES.workflow.adminWorkflowVisible,
      requiresFinalApproval: input?.workflow?.requiresFinalApproval,
    },
    featureFlags: {
      ...DEFAULT_PUBLISH_SITE_CAPABILITIES.featureFlags,
      ...(input?.featureFlags ?? {}),
    },
  }
}

export function mergePublishSiteCapabilities(
  base?: PublishSiteCapabilitiesInput,
  override?: PublishSiteCapabilitiesInput,
): PublishSiteCapabilities {
  return normalizePublishSiteCapabilities({
    layouts: {
      ...(base?.layouts ?? {}),
      ...(override?.layouts ?? {}),
    },
    preview: {
      ...(base?.preview ?? {}),
      ...(override?.preview ?? {}),
    },
    publishing: {
      ...(base?.publishing ?? {}),
      ...(override?.publishing ?? {}),
    },
    assets: {
      ...(base?.assets ?? {}),
      ...(override?.assets ?? {}),
    },
    workflow: {
      ...(base?.workflow ?? {}),
      ...(override?.workflow ?? {}),
    },
    featureFlags: {
      ...(base?.featureFlags ?? {}),
      ...(override?.featureFlags ?? {}),
    },
  })
}

export function isPublishingEnabledForSite(capabilities?: PublishSiteCapabilities): boolean {
  return normalizePublishSiteCapabilities(capabilities).publishing.enabled
}

export function isLayoutEnabledForSite(layoutKey: string, capabilities?: PublishSiteCapabilities): boolean {
  const normalized = normalizePublishSiteCapabilities(capabilities)

  if (normalized.layouts.policy === 'all_registered') {
    return true
  }

  const allowList = normalized.layouts.enabledLayoutKeys ?? []
  return allowList.includes(layoutKey)
}

function normalizePathPrefix(prefix: string | null | undefined): string {
  const trimmed = (prefix ?? '').trim()
  if (!trimmed) return DEFAULT_ARTICLES_PATH_PREFIX
  if (trimmed === '/') return ''
  if (!trimmed.startsWith('/')) return `/${trimmed}`
  return trimmed
}

export function buildSitePermalink(
  context: PublishPermalinkContext,
  routing?: PublishSiteRoutingConfig,
): string {
  if (routing?.buildPermalink) {
    return routing.buildPermalink(context)
  }

  const prefix = normalizePathPrefix(routing?.articlesPathPrefix)
  return `${prefix}/${context.slug}`.replace(/\/+/g, '/')
}
