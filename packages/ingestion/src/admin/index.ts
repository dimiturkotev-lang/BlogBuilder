// Query — read-side service functions
export {
  listIngestionRuns,
  getIngestionRunDetail,
  getLatestIngestionRun,
} from './query.js'

// Guards — pre-flight checks and context preparation
// Call these to evaluate whether an action is safe BEFORE triggering it.
// Use the returned `guard.allowed` to enable/disable admin UI buttons.
// Use the returned `context` to build the correct payload for the run action.
export {
  prepareGpt1Regeneration,
  prepareGpt2Regeneration,
  validateGpt2Preflight,
  evaluateRetryEligibility,
} from './actions.js'

// Run actions — callable backend functions for GPT pipeline operations.
// These are the functions admin server actions call to actually execute runs.
// Each enforces its own guard layer(s) before delegating to the orchestrator.
//
// Calling pattern (Next.js server action example):
//   import { startGpt1Run } from '@shelly/ingestion/admin'
//   const result = await startGpt1Run(serviceClient, { content_request_id, payload }, actorId)
//   if (result.action_blocked) return { error: result.guard.reason }
//   if (!result.result.success) return { error: result.result.message }
//   return { data: result.result.data }
export {
  startGpt1Run,
  startGpt2Run,
  retryGpt1Run,
  retryGpt2Run,
  regenerateGpt1,
  regenerateGpt2,
} from './run-actions.js'

// Types
export type {
  // Read-model types
  IngestionRunStatus,
  IngestionRunKind,
  IngestionRunRecord,
  IngestionHistoryEntry,
  // Guard types
  ActionGuardResult,
  Gpt2PreflightInput,
  Gpt2PreflightContext,
  Gpt2PreflightResult,
  Gpt1RegenerationContext,
  Gpt2RegenerationContext,
  Gpt1RegenerateActionResult,
  Gpt2RegenerateActionResult,
  // Run-action input types
  StartGpt1RunInput,
  StartGpt2RunInput,
  RetryGpt1RunInput,
  RetryGpt2RunInput,
  RegenerateGpt1Input,
  RegenerateGpt2Input,
  // Run-action result types
  RunActionPassed,
  RunActionBlocked,
  RunActionResult,
} from './types.js'
