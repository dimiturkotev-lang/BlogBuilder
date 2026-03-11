import type { ParagraphBlockData } from '../types/index.js'

interface ParagraphBlockProps {
  data: ParagraphBlockData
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
  return (
    <p
      className="shelly-paragraph"
      dangerouslySetInnerHTML={{ __html: data.html }}
    />
  )
}
