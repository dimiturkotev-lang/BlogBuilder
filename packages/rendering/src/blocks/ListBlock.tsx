import type { ListBlockData } from '../types/index.js'

interface ListBlockProps {
  data: ListBlockData
}

/**
 * Renders an ordered or unordered list block.
 * Each item contains pre-sanitised HTML (same rationale as ParagraphBlock).
 * Item ids (li_<8chars>) are used as React keys for stable reconciliation.
 */
export function ListBlock({ data }: ListBlockProps) {
  if (!Array.isArray(data.items) || data.items.length === 0) return null

  const Tag = data.style === 'ordered' ? 'ol' : 'ul'

  return (
    <Tag className={`shelly-list shelly-list--${data.style}`}>
      {data.items.map((item) => (
        <li
          key={item.id}
          className="shelly-list__item"
          dangerouslySetInnerHTML={{ __html: item.html }}
        />
      ))}
    </Tag>
  )
}
