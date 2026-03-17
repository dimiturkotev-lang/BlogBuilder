# Phase 8 Site-A Publishing Validation Checklist

## Purpose
Finalize operational signoff for Phase 8 by validating the full site-a publish workflow end-to-end using existing publish runner, scheduler automation, reconciliation, and manual remediation paths.

## Placement
- Validation UI (internal admin): `apps/site-a/app/admin/publish-jobs/validation/page.tsx`
- Validation checklist and fixture helpers: `apps/site-a/lib/admin/publish-validation.ts`
- Existing action reuse (runner/reconciliation/remediation + scheduled tick helper): `apps/site-a/app/admin/actions/run-publish-jobs.ts`
- Existing operations dashboard: `apps/site-a/app/admin/publish-jobs/page.tsx`

## Required Signoff Checks
1. Final approval creates publish job correctly.
- Evidence: `publish_jobs` row exists with expected request/article target references and initial queued lifecycle state.

2. Queued job can be executed manually.
- Evidence: run-by-id or run-next transitions job to terminal/retry state through existing runner.

3. Scheduled execution can process eligible jobs.
- Evidence: scheduled tick returns processed jobs or queue-empty stop reason, using scheduler worker identity.

4. Successful publish stores URL and timestamps.
- Evidence: `publish_jobs.published_url` and `publish_jobs.published_at` are populated and URL resolves.

5. Failed publish stores error and retry details.
- Evidence: `last_error_code/message`, attempts, and `next_retry_at` (when retry scheduled) are persisted.

6. Retryable failure can be retried successfully.
- Evidence: manual retry runs existing retry flow and reaches published/retry outcome with audit data.

7. Reconciliation confirms publish state matches output.
- Evidence: reconciliation outcome and reason codes are logged and expected/observed state aligns for ok rows.

8. Manual republish/retry actions work and remain auditable.
- Evidence: accepted/rejected outcomes are logged and traceable in remediation/reconciliation/admin feedback.

9. Observability views reflect outcomes.
- Evidence: health metrics and recent lists in Publish Jobs align with scenarios executed in this checklist.

## Optional Stress / Manual Checks
1. Scheduler batch cap and time-budget behavior.
2. Larger recent reconciliation runs for signal quality.
3. Guardrail rejection checks for ineligible manual retry/republish inputs.

## Temporary Phase 8 Limitations
- Validation tooling is internal-only admin UI for site-a.
- Scheduled tick helper is for validation; production scheduling still uses protected automation route/cron wiring.
- Reconciliation assumptions are currently site-a specific (`site_a_published_pages`, site-a URL/domain shape).

## Site-A Phase 8 Completion Criteria
1. All required signoff checks pass at least once with evidence captured in admin state/logs.
2. Happy path validated from final approval to published URL with reconciliation `ok`.
3. Failure + retry path validated with durable retry/error metadata.
4. Manual remediation actions validated as functional and auditable.
5. Observability/reconciliation surfaces align with executed validation scenarios without manual data edits.

## Future Reuse Notes (Phase 9+)
- Keep checklist structure and fixture helper patterns reusable for site-b by introducing site-specific validation adapters, not by copying runner logic.
- Continue treating `publish_jobs` + logs as durable truth; keep validation surface read-mostly orchestration over existing flows.
