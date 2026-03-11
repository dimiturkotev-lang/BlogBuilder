/**
 * components/article/ArticleContent.tsx
 *
 * Site B article render wrapper.
 * Delegates all rendering to the shared ArticleRenderer from @shelly/rendering.
 * Add site-specific chrome here: breadcrumbs, social share, schema.org, etc.
 *
 * The .site-b-article wrapper class allows site-b-specific CSS overrides that
 * only apply within article pages, without affecting the shared renderer classes.
 *
 * Styling: target the shelly-* classes emitted by the renderer inside
 * .site-b-article to apply site-b-specific visual overrides.
 *
 * Reuse pattern: each site owns its ArticleContent wrapper; the shared
 * ArticleRenderer from @shelly/rendering handles all block/slot/layout logic.
 */
import type { PublishedArticlePayload } from '@shelly/rendering'
import { ArticleRenderer } from '@shelly/rendering'

interface ArticleContentProps {
  payload: PublishedArticlePayload
}

export function ArticleContent({ payload }: ArticleContentProps) {
  return (
    <div className="site-b-article">
      <ArticleRenderer payload={payload} />
    </div>
  )
}
