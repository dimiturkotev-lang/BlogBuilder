import type { CalloutBlockData } from '../types/index.js'

interface CalloutBlockProps {
  data: CalloutBlockData
}

/**
 * Renders a callout / highlight block.
 *
 * Variants: tip | warning | key_fact | note | info
 * Each variant maps to a CSS modifier class (shelly-callout--tip, etc.)
 * allowing site themes to apply distinct colours/icons per variant.
 *
 * Optional heading renders as <strong> inside the callout so it is
 * semantically associated with the callout content.
 *
 * role="note" communicates supplementary content to screen readers.
 * role="alert" would be appropriate for warning variants — overrideable
 * by site theme via ARIA if needed.
 */
export function CalloutBlock({ data }: CalloutBlockProps) {
  return (
    <aside
      className={`shelly-callout shelly-callout--${data.variant}`}
      role="note"
    >
      {data.heading && (
        <strong className="shelly-callout__heading">{data.heading}</strong>
      )}
      <div
        className="shelly-callout__body"
        dangerouslySetInnerHTML={{ __html: data.html }}
      />
    </aside>
  )
}
