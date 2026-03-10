/**
 * app/page.tsx — Homepage (article listing)
 *
 * Renders the first page of published articles for this site.
 * This is a React Server Component — data fetching happens server-side,
 * no client JavaScript required for the page content.
 *
 * Revalidation:
 *   `export const revalidate = 60` triggers Next.js ISR — the page is
 *   regenerated at most once per minute on demand. Change this to 0 for
 *   fully dynamic (SSR) or `false` for fully static (rebuild only).
 *   Phase 5: On-demand revalidation via revalidatePath() will be triggered
 *   by the publishing Edge Function, making manual ISR intervals unnecessary.
 */
import type { Metadata } from 'next'
import Link from 'next/link'
import { getSiteArticleListing } from '@/lib/api'
import { siteConfig } from '@/lib/site-config'

// ISR: revalidate homepage listing every 60 seconds.
export const revalidate = 60

export const metadata: Metadata = {
  title: {
    absolute: siteConfig.name
  },
  description: `Latest articles from ${siteConfig.name}.`
}

export default async function HomePage() {
  const listing = await getSiteArticleListing(12, 0)

  // No listing → site not found in DB or no published articles yet
  if (!listing || listing.articles.length === 0) {
    return (
      <section className="article-listing article-listing--empty">
        <h1>Welcome to {siteConfig.name}</h1>
        <p>No articles have been published yet. Check back soon.</p>
      </section>
    )
  }

  return (
    <section className="article-listing">
      <h1 className="article-listing__title">Latest Articles</h1>

      <ul className="article-listing__list" role="list">
        {listing.articles.map((article) => (
          <li key={article.slug} className="article-card">
            <article>
              <h2 className="article-card__title">
                <Link href={`/articles/${article.slug}`}>
                  {article.title}
                </Link>
              </h2>

              {article.excerpt && (
                <p className="article-card__excerpt">{article.excerpt}</p>
              )}

              <footer className="article-card__meta">
                {article.published_at && (
                  <time
                    dateTime={article.published_at}
                    className="article-card__date"
                  >
                    {new Date(article.published_at).toLocaleDateString('en-US', {
                      year:  'numeric',
                      month: 'long',
                      day:   'numeric'
                    })}
                  </time>
                )}
                <Link
                  href={`/articles/${article.slug}`}
                  className="article-card__read-more"
                  aria-label={`Read ${article.title}`}
                >
                  Read article →
                </Link>
              </footer>
            </article>
          </li>
        ))}
      </ul>

      {/* Pagination — Phase 4 MVP: single page. Phase 5: add prev/next controls. */}
      <p className="article-listing__total">
        Showing {listing.articles.length} of {listing.total} articles
      </p>
    </section>
  )
}
