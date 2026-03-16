import 'server-only'

/**
 * Single public bucket for editorial media. Multi-site isolation is handled by
 * a site-scoped object path prefix (see buildEditorialImageStoragePath).
 */
export const EDITORIAL_IMAGE_BUCKET = 'article-media'

const PATH_SAFE_RE = /[^a-z0-9._-]+/g

function normalizeSegment(input: string): string {
  const cleaned = input.trim().toLowerCase().replace(PATH_SAFE_RE, '-').replace(/-+/g, '-')
  return cleaned.replace(/^-|-$/g, '') || 'file'
}

function extensionFromFileName(fileName: string): string {
  const idx = fileName.lastIndexOf('.')
  if (idx <= 0 || idx === fileName.length - 1) return ''
  return fileName.slice(idx).toLowerCase()
}

export interface BuildEditorialImagePathInput {
  siteSlug: string
  fileName: string
  contentRequestId?: string | null
  draftId?: string | null
  now?: Date
}

/**
 * Path convention for future multi-site uploads:
 * sites/{site_slug}/editorial-images/{yyyy}/{mm}/{scope}/{token}-{safe-name}.{ext}
 */
export function buildEditorialImageStoragePath(input: BuildEditorialImagePathInput): string {
  const now = input.now ?? new Date()
  const year = now.getUTCFullYear().toString()
  const month = String(now.getUTCMonth() + 1).padStart(2, '0')

  const ext = extensionFromFileName(input.fileName)
  const base = normalizeSegment(ext ? input.fileName.slice(0, -ext.length) : input.fileName)
  const token = `${now.getTime().toString(36)}-${Math.random().toString(36).slice(2, 8)}`

  const scope = input.contentRequestId
    ? `cr-${normalizeSegment(input.contentRequestId)}`
    : input.draftId
      ? `draft-${normalizeSegment(input.draftId)}`
      : 'library'

  return [
    'sites',
    normalizeSegment(input.siteSlug),
    'editorial-images',
    year,
    month,
    scope,
    `${token}-${base}${ext}`,
  ].join('/')
}
