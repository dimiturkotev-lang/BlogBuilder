import type { HeadingBlockData } from '../types/index.js'

interface HeadingBlockProps {
  data: HeadingBlockData
}

/**
 * Renders a heading block (h2, h3, or h4).
 * Uses data.anchor as the element id when present, enabling deep-link navigation.
 * CSS class follows BEM: shelly-heading--h2, shelly-heading--h3, shelly-heading--h4.
 * Sites can target these classes for typography without touching shared code.
 */
export function HeadingBlock({ data }: HeadingBlockProps) {
  const raw = Number(data.level)
  const level = Number.isInteger(raw) && raw >= 1 && raw <= 6 ? raw : 2
  const Tag = `h${level}` as 'h1' | 'h2' | 'h3' | 'h4' | 'h5' | 'h6'
  return (
    <Tag
      id={data.anchor ?? undefined}
      className={`shelly-heading shelly-heading--h${level}`}
    >
      {data.text}
    </Tag>
  )
}
