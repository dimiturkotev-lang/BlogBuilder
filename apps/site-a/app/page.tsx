/**
 * app/page.tsx — Homepage: recent published articles
 *
 * Responsibilities:
 *   - Fetch a small set of recent published articles (RECENT_LIMIT)
 *   - Display them using the shared ArticleCard component
 *   - Link to the full article listing at /articles
 *   - Handle empty and error states cleanly
 *
 * This page is intentionally narrower than the full listing page (/articles).
 * It provides a "recent highlights" view, not a paginated archive.
 *
 * Revalidation:
 *   ISR at 60 seconds. Phase 5: replaced by on-demand revalidatePath()
 *   triggered by the publishing Edge Function.
 *
 * Scaling:
 *   - Add a featured/hero article slot above the list when design allows
 *   - Add category or tag filters at the listing page level, not here
 *   - Increase RECENT_LIMIT or paginate when content volume warrants it
 */
import type { Metadata } from 'next'
import Link from 'next/link'
import { getSiteArticleListing } from '@/lib/api'
import { siteConfig } from '@/lib/site-config'
import { ArticleCard } from '@shelly/rendering'

// ISR: revalidate homepage every 60 seconds.
export const revalidate = 60

/** Number of recent articles shown on the homepage. */
const RECENT_LIMIT = 6

// ── Metadata ──────────────────────────────────────────────────────────────

export const metadata: Metadata = {
  title: {
    absolute: siteConfig.name,
  },
  description: siteConfig.seo.description,
}

// ── Page component ────────────────────────────────────────────────────────

export default async function HomePage() {
  const listing = await getSiteArticleListing(RECENT_LIMIT, 0)

  // API error (RPC failed or site not found in DB)
  if (listing === null) {
    return (
      <section className="article-listing article-listing--error">
        <h1 className="article-listing__title">Welcome to {siteConfig.name}</h1>
        <p className="article-listing__message">
          Content is temporarily unavailable. Please try again shortly.
        </p>
      </section>
    )
  }

  // Site live but no published articles yet
  if (listing.articles.length === 0) {
    return (
      <section className="article-listing article-listing--empty">
        <h1 className="article-listing__title">Welcome to {siteConfig.name}</h1>
        <p className="article-listing__message">
          No articles have been published yet. Check back soon.
        </p>
      </section>
    )
  }

  return (
    <section className="article-listing">
      <h1 className="article-listing__title">Recent Articles</h1>

      <ul className="article-listing__list" role="list">
        {listing.articles.map((article) => (
          <li key={article.slug}>
            <ArticleCard article={article} articlesPathPrefix={siteConfig.articlesPathPrefix} />
          </li>
        ))}
      </ul>

      {/* Link to full listing — visible when there are more articles than shown */}
      {listing.total > RECENT_LIMIT && (
        <nav className="article-listing__more" aria-label="Article archive">
          <Link href="/articles" className="article-listing__view-all">
            View all {listing.total} articles →
          </Link>
        </nav>
      )}
    </section>
  )
}
