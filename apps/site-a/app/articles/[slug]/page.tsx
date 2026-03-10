/**
 * app/articles/[slug]/page.tsx — Individual article page
 *
 * Responsibilities:
 *   1. generateStaticParams — fetch all published slugs at build time so
 *      Next.js can pre-render every article page as static HTML
 *   2. generateMetadata    — per-article SEO metadata (title, description, OG)
 *   3. Page component      — fetch and render the full article payload
 *
 * Rendering strategy:
 *   `dynamicParams = false` means any slug not returned by generateStaticParams
 *   will immediately return 404 at runtime (no fallback SSR fetch).
 *   Change to `dynamicParams = true` to enable ISR fallback for new articles
 *   published after the last build.
 *
 *   Phase 5: On-demand revalidation (revalidatePath, revalidateTag) triggered
 *   by the publish Edge Function will supersede the ISR interval.
 *
 * Route: /articles/[slug]
 */
import type { Metadata }        from 'next'
import { notFound }             from 'next/navigation'
import { getAllPublishedSlugs, getPublishedArticle } from '@/lib/api'
import { ArticleContent }       from '@/components/article/ArticleContent'

// ISR: revalidate article pages every 60 seconds.
// Phase 5: reduce or eliminate with on-demand revalidation.
export const revalidate = 60

/**
 * Any slug not in the statically generated set returns 404 immediately.
 * Set to `true` to enable ISR fallback rendering for slugs published
 * after the last build.
 */
export const dynamicParams = false

// ── Static params ──────────────────────────────────────────────────────────

export async function generateStaticParams(): Promise<{ slug: string }[]> {
  const slugs = await getAllPublishedSlugs()
  return slugs.map((slug) => ({ slug }))
}

// ── Metadata ───────────────────────────────────────────────────────────────

interface PageProps {
  params: Promise<{ slug: string }>
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params
  const payload = await getPublishedArticle(slug)

  if (!payload) {
    return { title: 'Article Not Found' }
  }

  const article = payload.article
  const images  = extractOpenGraphImage(payload)

  return {
    title:       article.seo_title ?? article.title,
    description: article.seo_description ?? article.excerpt ?? undefined,
    keywords:    article.seo_keywords ?? undefined,
    alternates: {
      canonical: payload.delivery.canonical_url ?? undefined
    },
    openGraph: {
      title:       article.seo_title ?? article.title,
      description: article.seo_description ?? article.excerpt ?? undefined,
      url:         payload.delivery.canonical_url ?? undefined,
      type:        'article',
      publishedTime: payload.delivery.published_at ?? undefined,
      ...(images.length > 0 ? { images } : {})
    }
  }
}

// ── Page component ─────────────────────────────────────────────────────────

export default async function ArticlePage({ params }: PageProps) {
  const { slug } = await params
  const payload  = await getPublishedArticle(slug)

  if (!payload) {
    notFound()
  }

  return <ArticleContent payload={payload} />
}

// ── Helpers ────────────────────────────────────────────────────────────────

/**
 * Extract the first image asset from article slots for Open Graph.
 * Walks the slots looking for an image block or an asset_ref slot that has
 * a public_url — returns it as an OG image object.
 *
 * Returns an empty array when no usable image is found.
 */
function extractOpenGraphImage(
  payload: Awaited<ReturnType<typeof getPublishedArticle>>
): { url: string; width?: number; height?: number; alt?: string }[] {
  if (!payload?.slots) return []

  for (const slotKey of Object.keys(payload.slots)) {
    const assignments: unknown[] = payload.slots[slotKey as keyof typeof payload.slots] ?? []
    for (const assignment of assignments) {
      if (typeof assignment !== 'object' || !assignment) continue
      const a = assignment as Record<string, unknown>

      // Direct asset reference on the assignment (asset_ref slot type)
      const asset = a['asset'] as Record<string, unknown> | null
      if (asset?.['public_url']) {
        return [{
          url:    asset['public_url'] as string,
          width:  (asset['width_px']  as number | undefined),
          height: (asset['height_px'] as number | undefined),
          alt:    (asset['alt_text']  as string | undefined)
        }]
      }
    }
  }

  return []
}
