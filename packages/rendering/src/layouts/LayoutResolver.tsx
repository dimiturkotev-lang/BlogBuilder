import type React from 'react'
import type { LayoutProps } from './LayoutProps.js'
import { StandardArticleLayout } from './StandardArticleLayout.js'
import { ComparisonLayout } from './ComparisonLayout.js'
import { FallbackLayout }        from './FallbackLayout.js'

export interface NativeLayoutDescriptor {
  layoutKey: string
  name: string
  shortDescription: string
  visualSummary: string[]
}

const NATIVE_LAYOUT_DESCRIPTORS: Record<string, NativeLayoutDescriptor> = {
  standard_article: {
    layoutKey: 'standard_article',
    name: 'Standard Article',
    shortDescription: 'Classic editorial layout with hero, narrative body, and optional supporting rail.',
    visualSummary: ['Hero panel', 'Main body column', 'Optional supporting rail']
  },
  comparison: {
    layoutKey: 'comparison',
    name: 'Comparison Article',
    shortDescription: 'Comparison-focused layout with analysis column and an at-a-glance summary panel.',
    visualSummary: ['Hero panel', 'Comparison analysis column', 'Summary panel + supporting media']
  }
}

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
  // Seeded DB keys currently backed by real shared components:
  //   - standard_article
  //   - comparison
  standard_article: StandardArticleLayout,
  comparison: ComparisonLayout,
  // --- Register additional layouts here as they are built ---
  // 1) Implement component in src/layouts
  // 2) Add entry here with the exact DB layout_key
  // 3) Add descriptor in NATIVE_LAYOUT_DESCRIPTORS above for admin UX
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

/**
 * Native layouts are those with dedicated shared components (not fallback).
 * Admin surfaces use this to show what is truly renderable today.
 */
export function getNativeLayoutDescriptors(): NativeLayoutDescriptor[] {
  return Object.values(NATIVE_LAYOUT_DESCRIPTORS)
}

export function getNativeLayoutDescriptor(layoutKey: string): NativeLayoutDescriptor | null {
  return NATIVE_LAYOUT_DESCRIPTORS[layoutKey] ?? null
}

export type { LayoutProps }
