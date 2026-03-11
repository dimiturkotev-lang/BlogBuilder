/**
 * app/articles/[slug]/page.tsx — Individual article page
 *
 * Responsibilities:
 *   1. generateStaticParams — fetch all published slugs at build time
 *   2. generateMetadata    — per-article SEO/OG metadata via lib/seo.ts
 *   3. Page component      — fetch payload, render via ArticleContent
 *
 * Content is scoped to this site via NEXT_PUBLIC_SITE_DOMAIN — the DB
 * function enforces that only articles published under this domain are
 * returned. Site B and Site A can publish articles with the same slug
 * without collision.
 *
 * Metadata is assembled by buildArticleMetadata() in lib/seo.ts which
 * handles field priority, fallbacks, OG image extraction, and Twitter
 * card assembly. The page component stays clean — no metadata logic here.
 *
 * Phase 5: On-demand revalidation triggered by the publish Edge Function
 * will supersede the ISR interval.
 *
 * Route: /articles/[slug]
 */
import type { Metadata }  from 'next'
import { notFound }       from 'next/navigation'
import { getAllPublishedSlugs, getPublishedArticle } from '@/lib/api'
import { buildArticleMetadata }                      from '@/lib/seo'
import { ArticleContent }                            from '@/components/article/ArticleContent'

// ISR: revalidate article pages every 60 seconds.
export const revalidate = 60

// slugs not in generateStaticParams → immediate 404 (no fallback SSR).
// Set true to enable ISR fallback for articles published after last build.
export const dynamicParams = false

// ── Static params ─────────────────────────────────────────────────────────

export async function generateStaticParams(): Promise<{ slug: string }[]> {
  const slugs = await getAllPublishedSlugs()
  return slugs.map((slug) => ({ slug }))
}

// ── Metadata ──────────────────────────────────────────────────────────────

interface PageProps {
  params: Promise<{ slug: string }>
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug }  = await params
  const payload   = await getPublishedArticle(slug)
  return buildArticleMetadata(payload)
}

// ── Page component ────────────────────────────────────────────────────────

export default async function ArticlePage({ params }: PageProps) {
  const { slug } = await params
  const payload  = await getPublishedArticle(slug)

  if (!payload) {
    notFound()
  }

  return <ArticleContent payload={payload} />
}
