/**
 * components/article/ArticleCard.tsx
 *
 * Reusable article summary card used on the homepage and article listing page.
 * Accepts a single ArticleListingCard from the published-content read model.
 *
 * Styling targets the .article-card* class names defined in app/globals.css.
 * No client-side JavaScript is required — this is a pure Server Component.
 *
 * Props:
 *   article          — listing card from getSiteArticleListing / getRecentArticles
 *   articlesPathPrefix — path prefix for article URLs (default from siteConfig).
 *                        Pass explicitly when rendering cards outside site-a
 *                        or when the prefix differs per site.
 *
 * Locale:
 *   Date is formatted using the article's target_locale so future multi-locale
 *   sites display dates in the reader's language without extra plumbing.
 *
 * Scaling:
 *   Extract variant props (compact, featured) when design requires it.
 *   Add cover image rendering here once the listing card includes asset_url.
 */
import Link from 'next/link'
import type { ArticleListingCard } from '@shelly/rendering'
import { siteConfig } from '@/lib/site-config'

interface ArticleCardProps {
  article: ArticleListingCard
  /**
   * URL path prefix for article detail pages.
   * Defaults to siteConfig.articlesPathPrefix ('/articles').
   * Override per site or when a different articles root is needed.
   */
  articlesPathPrefix?: string
}

/**
 * Format a published_at ISO string to a human-readable date.
 * Uses the article's target_locale for natural locale-aware formatting.
 * Falls back to 'en' when the locale is not supported by Intl.DateTimeFormat.
 */
function formatDate(isoString: string, locale: string): string {
  try {
    return new Date(isoString).toLocaleDateString(locale, {
      year:  'numeric',
      month: 'long',
      day:   'numeric',
    })
  } catch {
    return new Date(isoString).toLocaleDateString('en', {
      year:  'numeric',
      month: 'long',
      day:   'numeric',
    })
  }
}

export function ArticleCard({
  article,
  articlesPathPrefix = siteConfig.articlesPathPrefix,
}: ArticleCardProps) {
  const href        = `${articlesPathPrefix}/${article.slug}`
  const displayDate = article.published_at
    ? formatDate(article.published_at, article.target_locale ?? 'en')
    : null

  return (
    <article className="article-card">
      <h2 className="article-card__title">
        <Link href={href}>
          {article.title}
        </Link>
      </h2>

      {article.excerpt && (
        <p className="article-card__excerpt">{article.excerpt}</p>
      )}

      <footer className="article-card__meta">
        {displayDate && article.published_at && (
          <time
            dateTime={article.published_at}
            className="article-card__date"
          >
            {displayDate}
          </time>
        )}
        <Link
          href={href}
          className="article-card__read-more"
          aria-label={`Read ${article.title}`}
        >
          Read article →
        </Link>
      </footer>
    </article>
  )
}
