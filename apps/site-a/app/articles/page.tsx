/**
 * app/articles/page.tsx — Full article listing / archive
 *
 * Responsibilities:
 *   - Fetch one page of published articles for this site
 *   - Render each article using the shared ArticleCard component
 *   - Provide simple prev/next page navigation via ?page=N query param
 *   - Handle empty and error states cleanly
 *
 * Route: /articles
 * Route with page: /articles?page=2
 *
 * This page is separate from the homepage (/) which shows only recent content.
 * The listing page is the browsable archive — all published articles, paginated.
 *
 * Pagination model:
 *   Offset-based via ?page=N (1-indexed). PAGE_SIZE controls depth.
 *   Phase 5: replace with cursor-based pagination when content volume warrants.
 *   Filtering by category/tag will be added here via additional query params.
 *
 * Revalidation:
 *   ISR at 60 seconds. Phase 5: on-demand revalidation via revalidatePath()
 *   triggered by the publishing Edge Function.
 *
 * Scaling:
 *   - Add ?category=, ?tag= query params here when tag filtering is needed
 *   - Replace offset pagination with cursor-based when hitting performance limits
 *   - Add RSS link <head> element here pointing to /articles/feed.xml
 *   - Site B uses the same file structure — copy with its own siteConfig
 */
import type { Metadata } from 'next'
import Link from 'next/link'
import { getSiteArticleListing } from '@/lib/api'
import { siteConfig } from '@/lib/site-config'
import { ArticleCard } from '@shelly/rendering'

// ISR: revalidate listing every 60 seconds.
export const revalidate = 60

/** Articles per listing page. */
const PAGE_SIZE = 20

// ── Metadata ──────────────────────────────────────────────────────────────

interface PageProps {
  searchParams: Promise<{ page?: string }>
}

export async function generateMetadata({ searchParams }: PageProps): Promise<Metadata> {
  const { page } = await searchParams
  const currentPage = parsePage(page)

  const title =
    currentPage === 1
      ? `Articles — ${siteConfig.name}`
      : `Articles (page ${currentPage}) — ${siteConfig.name}`

  return {
    title,
    description: siteConfig.seo.description,
    // Canonical points to page 1 for page 1 (no ?page=1 in URL)
    alternates: {
      canonical:
        currentPage === 1
          ? `https://${siteConfig.domain}/articles`
          : `https://${siteConfig.domain}/articles?page=${currentPage}`,
    },
  }
}

// ── Helpers ───────────────────────────────────────────────────────────────

/** Parse ?page= to a safe 1-based integer. Clamps to 1 on invalid input. */
function parsePage(raw: string | undefined): number {
  const n = raw ? parseInt(raw, 10) : 1
  return Number.isFinite(n) && n >= 1 ? n : 1
}

/** Build the href for a pagination link. Returns '/articles' for page 1. */
function pageHref(page: number): string {
  return page === 1 ? '/articles' : `/articles?page=${page}`
}

// ── Page component ────────────────────────────────────────────────────────

export default async function ArticlesListingPage({ searchParams }: PageProps) {
  const { page } = await searchParams
  const currentPage = parsePage(page)
  const offset = (currentPage - 1) * PAGE_SIZE

  const listing = await getSiteArticleListing(PAGE_SIZE, offset)

  // ── Error state ──────────────────────────────────────────────────────────
  if (listing === null) {
    return (
      <section className="article-listing article-listing--error">
        <h1 className="article-listing__title">Articles</h1>
        <p className="article-listing__message">
          Content is temporarily unavailable. Please try again shortly.
        </p>
        <Link href="/" className="article-listing__back-link">
          ← Return home
        </Link>
      </section>
    )
  }

  const totalPages = Math.max(1, Math.ceil(listing.total / PAGE_SIZE))

  // ── Empty state ───────────────────────────────────────────────────────────
  if (listing.articles.length === 0) {
    return (
      <section className="article-listing article-listing--empty">
        <h1 className="article-listing__title">Articles</h1>
        <p className="article-listing__message">
          {currentPage > 1
            ? 'No articles on this page.'
            : 'No articles have been published yet. Check back soon.'}
        </p>
        {currentPage > 1 && (
          <Link href="/articles" className="article-listing__back-link">
            ← Back to first page
          </Link>
        )}
      </section>
    )
  }

  const hasPrev = currentPage > 1
  const hasNext = currentPage < totalPages

  // ── Listing ───────────────────────────────────────────────────────────────
  return (
    <section className="article-listing">
      <header className="article-listing__header">
        <h1 className="article-listing__title">Articles</h1>
        <p className="article-listing__count">
          {listing.total === 1
            ? '1 article'
            : `${listing.total} articles`}
          {totalPages > 1 && ` — page ${currentPage} of ${totalPages}`}
        </p>
      </header>

      <ul className="article-listing__list" role="list">
        {listing.articles.map((article) => (
          <li key={article.slug}>
            <ArticleCard article={article} articlesPathPrefix={siteConfig.articlesPathPrefix} />
          </li>
        ))}
      </ul>

      {/* Pagination — structured for future enhancement */}
      {totalPages > 1 && (
        <nav
          className="article-listing__pagination"
          aria-label="Article page navigation"
        >
          {hasPrev ? (
            <Link
              href={pageHref(currentPage - 1)}
              className="article-listing__page-link article-listing__page-link--prev"
              rel="prev"
            >
              ← Newer articles
            </Link>
          ) : (
            <span className="article-listing__page-link article-listing__page-link--disabled">
              ← Newer articles
            </span>
          )}

          <span className="article-listing__page-indicator">
            {currentPage} / {totalPages}
          </span>

          {hasNext ? (
            <Link
              href={pageHref(currentPage + 1)}
              className="article-listing__page-link article-listing__page-link--next"
              rel="next"
            >
              Older articles →
            </Link>
          ) : (
            <span className="article-listing__page-link article-listing__page-link--disabled">
              Older articles →
            </span>
          )}
        </nav>
      )}
    </section>
  )
}
