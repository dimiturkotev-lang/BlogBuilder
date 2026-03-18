// Types
export type {
  ContentGoal,
  SearchIntent,
  HandoffContentType,
  Gpt1Brief,
  Gpt1Source,
  Gpt1Claim,
  Gpt1Handoff,
  Gpt1Payload,
  CanonicalBlockType,
  ImagePurpose,
  BodyBlock,
  BodyStructured,
  ImagePlanEntry,
  Gpt2Article,
  Gpt2Payload,
} from './types/index.js'

// Errors
export {
  ingestionFail,
  ingestionOk,
} from './errors.js'
export type {
  IngestionErrorCode,
  IngestionOutcome,
  IngestionWarning,
  IngestionSuccess,
  IngestionFailure,
  IngestionResult,
} from './errors.js'

// Validators
export { validateGpt1Payload, validateGpt2Payload } from './validators/index.js'
export type {
  Gpt1ValidationOk,
  Gpt1ValidationResult,
  Gpt2ValidationOk,
  Gpt2ValidationResult,
} from './validators/index.js'

// Mappers
export {
  mapGpt1Brief,
  mapGpt1Source,
  mapGpt1Claim,
  mapGpt1Handoff,
  mapGpt2Payload,
} from './mappers/index.js'
export type {
  ArticleBriefInsert,
  SourceInsert,
  ClaimInsert,
  WriterHandoffInsert,
  Gpt1WritePlan,
  ArticleDraftInsert,
  ArticleVersionInsert,
  Gpt2MappedRows,
} from './mappers/index.js'

export { buildGpt1WritePlan } from './mappers/index.js'

// Parsers (Zod-based validation + normalization — use these instead of raw validators)
export { parseGpt1Payload, parseGpt2Payload } from './parsers/index.js'
export type {
  NormalizedGpt1Payload,
  ParseGpt1Result,
  NormalizedGpt2Payload,
  ParseGpt2Result,
} from './parsers/index.js'

// Orchestrators — top-level end-to-end ingestion entry points
export { ingestGpt1, ingestGpt2 } from './orchestrators/index.js'
export type { Gpt1IngestResult, Gpt2IngestResult } from './orchestrators/index.js'

// Idempotency — payload fingerprinting helpers (used by orchestrators; exposed for testing)
export { computeGpt1Fingerprint, computeGpt2Fingerprint } from './idempotency/index.js'

// Admin — ingestion run history queries, regeneration guards, and callable run actions
export {
  listIngestionRuns,
  getIngestionRunDetail,
  getLatestIngestionRun,
  prepareGpt1Regeneration,
  prepareGpt2Regeneration,
  validateGpt2Preflight,
  evaluateRetryEligibility,
  // Callable run actions — these are what Phase 6 admin server actions call
  startGpt1Run,
  startGpt2Run,
  retryGpt1Run,
  retryGpt2Run,
  regenerateGpt1,
  regenerateGpt2,
} from './admin/index.js'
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
} from './admin/index.js'

// Persistence, Workflow, Contracts, and Orchestrators are also available as subpath imports:
//   import { persistGpt1, persistGpt2 } from '@shelly/ingestion/persistence'
//   import { ... } from '@shelly/ingestion/workflow'
//   import { Gpt1PayloadSchema, Gpt2PayloadSchema } from '@shelly/ingestion/contracts'
//   import { ingestGpt1, ingestGpt2 } from '@shelly/ingestion/orchestrators'
//   import { computeGpt1Fingerprint } from '@shelly/ingestion/idempotency'
// Persistence is not re-exported from the root barrel to keep the import graph clean.
