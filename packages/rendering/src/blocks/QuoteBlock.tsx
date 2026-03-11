import type { QuoteBlockData } from '../types/index.js'

interface QuoteBlockProps {
  data: QuoteBlockData
}

/**
 * Renders a blockquote with optional attribution and source URL.
 * Wrapped in <figure>/<figcaption> for semantic correctness.
 * source_url is attached to the attribution as a cite link when present.
 */
export function QuoteBlock({ data }: QuoteBlockProps) {
  return (
    <figure className="shelly-quote">
      <blockquote
        className="shelly-quote__text"
        dangerouslySetInnerHTML={{ __html: data.html }}
      />
      {data.attribution && (
        <figcaption className="shelly-quote__attribution">
          {'— '}
          {data.source_url ? (
            <a
              href={data.source_url}
              className="shelly-quote__source"
              target="_blank"
              rel="noopener noreferrer"
            >
              {data.attribution}
            </a>
          ) : (
            data.attribution
          )}
        </figcaption>
      )}
    </figure>
  )
}
