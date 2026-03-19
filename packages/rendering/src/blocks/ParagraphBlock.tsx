import type { ParagraphBlockData } from '../types/index.js'

interface ParagraphBlockProps {
  data: ParagraphBlockData
}

function normalizeParagraphHtml(html: unknown): string {
  if (typeof html !== 'string') return ''

  const trimmed = html.trim()

  // Some payload sources wrap paragraph content in an outer <p>...</p>.
  // Rendering that inside a <p> causes invalid nested markup and hydration drift.
  const outerParagraphMatch = trimmed.match(/^<p(?:\s[^>]*)?>([\s\S]*)<\/p>$/i)
  if (!outerParagraphMatch) {
    return trimmed
  }

  return outerParagraphMatch[1].trim()
}

/**
 * Renders a paragraph block.
 * The `html` field contains pre-sanitised rich text from the editorial pipeline
 * (inline bold, italic, links). It is NOT raw user input — no additional
 * sanitisation is needed here for Phase 4 MVP.
 * Phase 5: If the pipeline ever accepts external/untrusted HTML, add
 * isomorphic-dompurify before this point in the build_render_payload() function.
 */
export function ParagraphBlock({ data }: ParagraphBlockProps) {
  const normalizedHtml = normalizeParagraphHtml(data.html)

  if (!normalizedHtml) {
    return null
  }

  return (
    <p
      className="shelly-paragraph"
      dangerouslySetInnerHTML={{ __html: normalizedHtml }}
    />
  )
}
