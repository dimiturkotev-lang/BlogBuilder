import type {
  ArticleMetadata,
  LayoutPayload,
  SlotDefinition,
  SlotAssignment,
  DeliveryContext,
  SiteContext
} from '../types/index.js'

/**
 * Props contract every layout component must accept.
 *
 * All layout components receive the same props shape so the LayoutResolver
 * can substitute one layout for another without touching the call site.
 *
 * Layout components are responsible for:
 *   - Rendering the article header (title, excerpt, meta)
 *   - Determining which slots to render and in what order
 *   - Passing each slot's assignments to SlotRenderer
 *
 * Layout components are NOT responsible for:
 *   - Fetching data (all data arrives as props)
 *   - Navigation or routing
 *   - Site-specific branding (they emit semantic classes; sites add CSS)
 */
export interface LayoutProps {
  article:          ArticleMetadata
  layout:           LayoutPayload
  slot_definitions: SlotDefinition[]
  slots:            Record<string, SlotAssignment[]>
  delivery:         DeliveryContext
  site:             SiteContext
}
