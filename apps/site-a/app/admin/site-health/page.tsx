import { redirect } from 'next/navigation'
import { AdminAuthError, requireAdminSession } from '@/lib/admin/require-admin-session'
import { getSiteHealthSummary, type SiteCheckState, type SiteReadinessState } from '@/lib/admin/site-health-summary'
import { AdminPageHeader } from '../_components/AdminPageHeader'
import { AdminCard } from '../_components/AdminCard'
import { StatusBadge } from '../_components/StatusBadge'

export const dynamic = 'force-dynamic'

const CHECK_COLUMNS: Array<{ key: string; label: string }> = [
  { key: 'siteRegistered', label: 'Registered' },
  { key: 'capabilityConfigPresent', label: 'Capabilities' },
  { key: 'publisherAdapterPresent', label: 'Publisher Adapter' },
  { key: 'previewPayloadContractWired', label: 'Preview Contract' },
  { key: 'publishedPayloadContractWired', label: 'Published Contract' },
  { key: 'sharedRenderingIntegrationWired', label: 'Shared Rendering' },
  { key: 'publishRunnerResolutionWorking', label: 'Runner Resolution' },
  { key: 'basicPublishValidationCompleted', label: 'Publish Validation' },
  { key: 'validationMatrixStatus', label: 'Validation Matrix' },
]

function mapCheckToBadge(status: SiteCheckState): { status: string; label: string } {
  if (status === 'pass') return { status: 'ready', label: 'pass' }
  if (status === 'pending') return { status: 'pending', label: 'pending' }
  return { status: 'neutral', label: 'n/a' }
}

function mapReadinessToBadge(status: SiteReadinessState): { status: string; label: string } {
  if (status === 'fully_ready') return { status: 'ready', label: 'fully ready' }
  if (status === 'partially_integrated') return { status: 'pending', label: 'partially integrated' }
  return { status: 'failed', label: 'missing key requirements' }
}

export default async function SiteHealthAdminPage() {
  try {
    await requireAdminSession()
  } catch (error) {
    if (error instanceof AdminAuthError) redirect('/admin/sign-in')
    throw error
  }

  const rows = getSiteHealthSummary()
  const fullyReadyCount = rows.filter((row) => row.readiness === 'fully_ready').length
  const partiallyIntegratedCount = rows.filter((row) => row.readiness === 'partially_integrated').length
  const missingRequirementsCount = rows.filter((row) => row.readiness === 'missing_key_requirements').length

  return (
    <>
      <AdminPageHeader
        title="Site Health Summary"
        description="Internal summary of shared publishing/rendering integration readiness across registered site apps."
        breadcrumbs={[
          { label: 'Admin', href: '/admin' },
          { label: 'Site Health' },
        ]}
        statusChips={[
          { label: `Sites: ${rows.length}`, tone: 'info' },
          { label: `Fully ready: ${fullyReadyCount}`, tone: 'success' },
          { label: `Partial: ${partiallyIntegratedCount}`, tone: 'warning' },
          { label: `Missing key: ${missingRequirementsCount}`, tone: missingRequirementsCount > 0 ? 'warning' : 'neutral' },
        ]}
      />

      <div className="site-health-grid">
        {rows.map((row) => {
          const readinessBadge = mapReadinessToBadge(row.readiness)
          return (
            <AdminCard
              key={row.siteKey}
              title={`${row.siteName} (${row.siteKey})`}
              description={`${row.siteDomain}`}
              tone={row.readiness === 'missing_key_requirements' ? 'warning' : 'default'}
            >
              <div className="site-health-row-head">
                <span className="site-health-row-label">Readiness</span>
                <StatusBadge status={readinessBadge.status} label={readinessBadge.label} />
              </div>

              <table className="site-health-table">
                <thead>
                  <tr>
                    <th>Check</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {CHECK_COLUMNS.map((column) => {
                    const checkValue = row.checks[column.key as keyof typeof row.checks]
                    const badge = mapCheckToBadge(checkValue)
                    return (
                      <tr key={column.key}>
                        <td>{column.label}</td>
                        <td>
                          <StatusBadge status={badge.status} label={badge.label} />
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>

              <p className="site-health-notes">{row.notes}</p>

              {row.missingMandatoryChecks.length > 0 && (
                <p className="site-health-missing">
                  Missing mandatory: {row.missingMandatoryChecks.join(', ')}
                </p>
              )}

              {row.missingOptionalChecks.length > 0 && (
                <p className="site-health-missing">
                  Missing optional (enabled by capability): {row.missingOptionalChecks.join(', ')}
                </p>
              )}
            </AdminCard>
          )
        })}
      </div>

      <AdminCard title="Implementation Notes" tone="subtle">
        <ul className="site-health-notes-list">
          <li>Source of truth: update the validation matrix first, then mirror status in this summary helper.</li>
          <li>When adding site-c+, add one row in `lib/admin/site-health-summary.ts` and set capability-gated checks to `n/a` only when disabled by config.</li>
          <li>Readiness should only be `fully ready` when all mandatory checks are `pass` and required optional checks are also `pass`.</li>
        </ul>
      </AdminCard>

      <style>{`
        .site-health-grid {
          display: grid;
          gap: 0.9rem;
          grid-template-columns: repeat(auto-fit, minmax(340px, 1fr));
        }

        .site-health-row-head {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 0.5rem;
        }

        .site-health-row-label {
          font-size: 0.82rem;
          color: #666;
          text-transform: uppercase;
          letter-spacing: 0.03em;
        }

        .site-health-table {
          width: 100%;
          border-collapse: collapse;
          font-size: 0.82rem;
        }

        .site-health-table th,
        .site-health-table td {
          border-bottom: 1px solid var(--shelly-color-border, #e0e0e0);
          text-align: left;
          padding: 0.38rem 0.2rem;
          vertical-align: top;
        }

        .site-health-table th {
          font-size: 0.72rem;
          text-transform: uppercase;
          letter-spacing: 0.03em;
          color: #666;
        }

        .site-health-notes {
          margin: 0;
          font-size: 0.83rem;
          color: #575757;
        }

        .site-health-missing {
          margin: 0;
          font-size: 0.8rem;
          color: #7c4314;
        }

        .site-health-notes-list {
          margin: 0;
          padding-left: 1.1rem;
          display: flex;
          flex-direction: column;
          gap: 0.45rem;
          color: #5b5b5b;
          font-size: 0.84rem;
        }
      `}</style>
    </>
  )
}
