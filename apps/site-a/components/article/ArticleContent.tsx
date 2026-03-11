/**
 * components/article/ArticleContent.tsx
 *
 * Site A article render wrapper.
 * Delegates all rendering to the shared ArticleRenderer from @shelly/rendering.
 * Add site-specific chrome here: breadcrumbs, social share, schema.org, etc.
 *
 * Styling: create apps/site-a/styles/article.css, import from app/layout.tsx,
 * and target the shelly-* classes emitted by the renderer.
 *
 * Reuse for Site B: copy this file to apps/site-b, import ArticleRenderer,
 * add site-b-specific chrome. No changes to @shelly/rendering needed.
 */
import type { PublishedArticlePayload } from '@shelly/rendering'
import { ArticleRenderer } from '@shelly/rendering'

interface ArticleContentProps {
  payload: PublishedArticlePayload
}

export function ArticleContent({ payload }: ArticleContentProps) {
  return (
    <div className="site-a-article">
      <ArticleRenderer payload={payload} />
    </div>
  )
}
