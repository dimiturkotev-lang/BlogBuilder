/**
 * app/not-found.tsx — Global 404 page
 *
 * Next.js renders this component automatically when:
 *   - A page exports notFound()
 *   - A URL matches no route
 *
 * This is a Server Component (no 'use client' needed — no browser APIs).
 */
import type { Metadata } from 'next'
import Link from 'next/link'

export const metadata: Metadata = {
  title: 'Page Not Found'
}

export default function NotFound() {
  return (
    <div className="not-found">
      <h1>404 — Page Not Found</h1>
      <p>The page you&apos;re looking for doesn&apos;t exist or has been moved.</p>
      <Link href="/">← Back to home</Link>
    </div>
  )
}
