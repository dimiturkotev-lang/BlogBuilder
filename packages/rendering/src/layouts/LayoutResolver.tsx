import type React from 'react'
import type { LayoutProps } from './LayoutProps.js'
import { StandardArticleLayout } from './StandardArticleLayout.js'
import { FallbackLayout }        from './FallbackLayout.js'

/**
 * Layout component registry.
 *
 * Maps layout_key values (as stored in the `layouts.layout_key` DB column)
 * to their React component implementations.
 *
 * Adding a new layout:
 *   1. Create src/layouts/YourLayout.tsx implementing LayoutProps
 *   2. Add an entry here: 'your_layout_key': YourLayout
 *   3. Rebuild the package: pnpm --filter @shelly/rendering build
 *   4. Insert the layout row in the DB layouts table with the matching key
 *
 * Layout keys are case-sensitive and must exactly match the DB value.
 *
 * This registry is defined at module level (not inside a component) so the
 * map is constructed once and not recreated on every render.
 */
const LAYOUT_REGISTRY: Record<string, React.ComponentType<LayoutProps>> = {
  standard_article: StandardArticleLayout,
  // --- Register additional layouts here as they are built ---
  // blog_with_sidebar:  BlogWithSidebarLayout,
  // landing_page:       LandingPageLayout,
  // product_review:     ProductReviewLayout,
}

/**
 * Resolve a layout component by layout_key.
 * Returns FallbackLayout for any key not in the registry.
 */
export function resolveLayout(
  layoutKey: string
): React.ComponentType<LayoutProps> {
  return LAYOUT_REGISTRY[layoutKey] ?? FallbackLayout
}

/**
 * Check whether a layout_key has a dedicated component registered.
 * Useful for admin panel feature flags and diagnostics.
 */
export function isLayoutRegistered(layoutKey: string): boolean {
  return layoutKey in LAYOUT_REGISTRY
}

/**
 * Return all registered layout keys.
 * Useful for admin dropdowns and layout selection UI.
 */
export function getRegisteredLayoutKeys(): string[] {
  return Object.keys(LAYOUT_REGISTRY)
}

export type { LayoutProps }
