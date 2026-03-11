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

// Persistence, Workflow, and Contracts are available via subpath imports:
//   import { ... } from '@shelly/ingestion/persistence'
//   import { ... } from '@shelly/ingestion/workflow'
//   import { Gpt1PayloadSchema, Gpt2PayloadSchema } from '@shelly/ingestion/contracts'
// They are not re-exported from the root barrel to keep it import-graph-clean.
