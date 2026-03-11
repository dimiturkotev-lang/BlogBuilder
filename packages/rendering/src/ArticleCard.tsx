/**
 * ArticleCard — shared article listing card component.
 *
 * Renders a single ArticleListingCard from the Shelly published-content
 * read model. Used on homepage and article listing pages across all site apps.
 *
 * Ownership:
 *   This component lives in @shelly/rendering because it is pure rendering
 *   logic tied directly to the ArticleListingCard contract type. It contains
 *   no site-specific branding, config, or defaults.
 *
 * Styling:
 *   Target `.article-card`, `.article-card__title`, `.article-card__excerpt`,
 *   `.article-card__meta`, `.article-card__date`, `.article-card__read-more`
 *   in each site's globals.css. The component emits no inline styles.
 *
 * articlesPathPrefix:
 *   Pass siteConfig.articlesPathPrefix from each consuming app. The component
 *   does not read env vars or site config directly — the caller is responsible
 *   for providing the correct path prefix for its deployment.
 *
 * Extending:
 *   Add variant, featured, or compact props here when design requires it.
 *   Add cover image rendering once ArticleListingCard includes an asset_url.
 */
import Link from 'next/link'
import type { ArticleListingCard } from './types/index.js'

export interface ArticleCardProps {
  article: ArticleListingCard
  /**
   * URL path prefix for article detail pages.
   * Typically siteConfig.articlesPathPrefix — e.g. '/articles' or '/blog'.
   * Must be provided by the consuming app; no default is assumed.
   */
  articlesPathPrefix: string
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

export function ArticleCard({ article, articlesPathPrefix }: ArticleCardProps) {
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
