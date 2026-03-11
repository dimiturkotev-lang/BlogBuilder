import type { PublishedArticlePayload } from './types/index.js'
import { resolveLayout } from './layouts/LayoutResolver.js'

interface ArticleRendererProps {
  payload: PublishedArticlePayload
}

/**
 * ArticleRenderer — top-level shared renderer for published article pages.
 *
 * This is the single entry point that website apps import to render an article.
 * It orchestrates:
 *   1. Layout resolution  — maps payload.layout.layout_key to a layout component
 *   2. Layout rendering   — the layout component renders the header + slots
 *   3. Fallback handling  — unknown layouts use FallbackLayout
 *
 * Usage in a Next.js Server Component:
 * ```tsx
 *   import { ArticleRenderer } from '@shelly/rendering'
 *
 *   export default async function ArticlePage({ params }) {
 *     const payload = await getPublishedArticle(params.slug)
 *     if (!payload) notFound()
 *     return <ArticleRenderer payload={payload} />
 *   }
 * ```
 *
 * Reusing across websites:
 *   Each website app (apps/site-a, apps/site-b, …) imports this component.
 *   Branding is applied via CSS — sites import their own stylesheet and target
 *   the `shelly-*` class names emitted by this renderer tree. No branding
 *   logic belongs inside this component or any child renderer.
 *
 * Adding styling:
 *   Create a `styles/article.css` in each site app and import it from
 *   app/layout.tsx. Target `.shelly-article`, `.shelly-slot`, `.shelly-heading`,
 *   etc. The renderer emits no inline styles (except inline dev-mode warnings).
 *
 * Extending with new layouts:
 *   Register the new layout component in src/layouts/LayoutResolver.tsx.
 *   No changes needed here or in the site apps.
 */
export function ArticleRenderer({ payload }: ArticleRendererProps) {
  const LayoutComponent = resolveLayout(payload.layout.layout_key)

  return (
    <LayoutComponent
      article={payload.article}
      layout={payload.layout}
      slot_definitions={payload.slot_definitions}
      slots={payload.slots}
      delivery={payload.delivery}
      site={payload.site}
    />
  )
}
