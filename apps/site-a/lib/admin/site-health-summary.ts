export type SiteCheckState = 'pass' | 'pending' | 'n/a'

export type SiteReadinessState =
  | 'fully_ready'
  | 'partially_integrated'
  | 'missing_key_requirements'

export interface SiteHealthChecks {
  siteRegistered: SiteCheckState
  capabilityConfigPresent: SiteCheckState
  publisherAdapterPresent: SiteCheckState
  previewPayloadContractWired: SiteCheckState
  publishedPayloadContractWired: SiteCheckState
  sharedRenderingIntegrationWired: SiteCheckState
  publishRunnerResolutionWorking: SiteCheckState
  basicPublishValidationCompleted: SiteCheckState
  validationMatrixStatus: SiteCheckState
}

export interface SiteCapabilityProfile {
  previewEnabled: boolean
}

export interface SiteHealthSummaryRow {
  siteKey: string
  siteName: string
  siteDomain: string
  capabilityProfile: SiteCapabilityProfile
  checks: SiteHealthChecks
  notes: string
}

export interface SiteHealthResolvedRow extends SiteHealthSummaryRow {
  readiness: SiteReadinessState
  missingMandatoryChecks: Array<keyof SiteHealthChecks>
  missingOptionalChecks: Array<keyof SiteHealthChecks>
}

const MANDATORY_CHECK_KEYS: Array<keyof SiteHealthChecks> = [
  'siteRegistered',
  'capabilityConfigPresent',
  'publisherAdapterPresent',
  'publishedPayloadContractWired',
  'sharedRenderingIntegrationWired',
  'publishRunnerResolutionWorking',
  'basicPublishValidationCompleted',
  'validationMatrixStatus',
]

const OPTIONAL_CHECK_KEYS: Array<keyof SiteHealthChecks> = [
  'previewPayloadContractWired',
]

function isCheckPassing(value: SiteCheckState): boolean {
  return value === 'pass'
}

function isOptionalCheckRequired(
  row: SiteHealthSummaryRow,
  key: keyof SiteHealthChecks,
): boolean {
  if (key === 'previewPayloadContractWired') {
    return row.capabilityProfile.previewEnabled
  }

  return false
}

function resolveReadiness(
  missingMandatoryCount: number,
  missingOptionalCount: number,
): SiteReadinessState {
  if (missingMandatoryCount === 0 && missingOptionalCount === 0) {
    return 'fully_ready'
  }

  if (missingMandatoryCount >= 2) {
    return 'missing_key_requirements'
  }

  return 'partially_integrated'
}

const SITE_HEALTH_ROWS: SiteHealthSummaryRow[] = [
  {
    siteKey: 'site-a',
    siteName: 'Shelly Site A',
    siteDomain: 'site-a (env-configured)',
    capabilityProfile: {
      previewEnabled: true,
    },
    checks: {
      siteRegistered: 'pass',
      capabilityConfigPresent: 'pass',
      publisherAdapterPresent: 'pass',
      previewPayloadContractWired: 'pass',
      publishedPayloadContractWired: 'pass',
      sharedRenderingIntegrationWired: 'pass',
      publishRunnerResolutionWorking: 'pass',
      basicPublishValidationCompleted: 'pass',
      validationMatrixStatus: 'pass',
    },
    notes: 'Full editorial/admin workflow with preview and publish validation coverage.',
  },
  {
    siteKey: 'site-b',
    siteName: 'Shelly Site B',
    siteDomain: 'site-b (env-configured)',
    capabilityProfile: {
      previewEnabled: false,
    },
    checks: {
      siteRegistered: 'pass',
      capabilityConfigPresent: 'pass',
      publisherAdapterPresent: 'pass',
      previewPayloadContractWired: 'n/a',
      publishedPayloadContractWired: 'pass',
      sharedRenderingIntegrationWired: 'pass',
      publishRunnerResolutionWorking: 'pass',
      basicPublishValidationCompleted: 'pass',
      validationMatrixStatus: 'pass',
    },
    notes: 'Minimal Phase 9 target. Preview/admin workflow intentionally not enabled.',
  },
]

export function getSiteHealthSummary(): SiteHealthResolvedRow[] {
  return SITE_HEALTH_ROWS.map((row) => {
    const missingMandatoryChecks = MANDATORY_CHECK_KEYS.filter(
      (key) => !isCheckPassing(row.checks[key]),
    )

    const missingOptionalChecks = OPTIONAL_CHECK_KEYS.filter((key) => {
      if (!isOptionalCheckRequired(row, key)) return false
      return !isCheckPassing(row.checks[key])
    })

    return {
      ...row,
      readiness: resolveReadiness(missingMandatoryChecks.length, missingOptionalChecks.length),
      missingMandatoryChecks,
      missingOptionalChecks,
    }
  })
}
