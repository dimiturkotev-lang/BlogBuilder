/**
 * @shelly/rendering — barrel export
 *
 * Shared rendering layer for Shelly published article pages.
 *
 * Primary export for website apps:
 *   import { ArticleRenderer } from '@shelly/rendering'
 *
 * Granular imports for admin panel / preview:
 *   import { BlockRenderer }  from '@shelly/rendering/blocks'
 *   import { SlotRenderer }   from '@shelly/rendering/slots'
 *   import { resolveLayout }  from '@shelly/rendering/layouts'
 */

// Types — single source of truth for the rendering contract
export * from './types/index.js'
export * from './payloads/article-page.js'
export * from './seo/article-metadata.js'

// Top-level renderer — the primary integration point for website apps
export { ArticleRenderer } from './ArticleRenderer.js'

// Article listing card — shared component for homepage and listing pages
export { ArticleCard } from './ArticleCard.js'
export type { ArticleCardProps } from './ArticleCard.js'

// Layout layer
export {
  StandardArticleLayout,
  ComparisonLayout,
  FallbackLayout,
  resolveLayout,
  isLayoutRegistered,
  getRegisteredLayoutKeys,
  getNativeLayoutDescriptors,
  getNativeLayoutDescriptor
} from './layouts/index.js'
export type { LayoutProps, NativeLayoutDescriptor } from './layouts/index.js'

// Slot layer
export { SlotRenderer } from './slots/index.js'

// Block layer
export {
  BlockRenderer,
  HeadingBlock,
  ParagraphBlock,
  ListBlock,
  QuoteBlock,
  ImageBlock,
  CalloutBlock
} from './blocks/index.js'
