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
  ArticleDraftInsert,
  ArticleVersionInsert,
  Gpt2MappedRows,
} from './mappers/index.js'

// Persistence and Workflow are available via subpath imports:
//   import { ... } from '@shelly/ingestion/persistence'
//   import { ... } from '@shelly/ingestion/workflow'
// They are not re-exported from the root barrel to keep it import-graph-clean.
