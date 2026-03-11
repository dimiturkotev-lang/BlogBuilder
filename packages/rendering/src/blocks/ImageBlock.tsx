import type { ImageBlockData, ResolvedAsset } from '../types/index.js'

interface ImageBlockProps {
  data:  ImageBlockData
  /**
   * Resolved asset from the parent SlotAssignment.
   * The block's data.asset_id identifies the asset; the actual resolved object
   * (with public_url) lives on the parent SlotAssignment.asset field and is
   * passed here by SlotRenderer.
   * Null/undefined when the asset was not resolved (missing or invalid asset_id).
   */
  asset: ResolvedAsset | null | undefined
}

/**
 * Renders an image block with optional caption and link wrapping.
 *
 * Uses a native <img> element so this component remains framework-agnostic
 * (works in any React app, not just Next.js). Individual site apps can
 * wrap ArticleRenderer and post-process images with next/image or similar.
 *
 * width_hint controls layout class:
 *   full   → full article column width (default)
 *   half   → half-width float (site CSS controls direction)
 *   inline → inline with text flow
 *
 * Graceful fallback: renders an accessible placeholder when public_url
 * is absent (e.g. asset not yet uploaded, broken reference).
 *
 * Block-level alt_text and caption override the asset defaults — they
 * represent the editor's intent for this specific placement.
 */
export function ImageBlock({ data, asset }: ImageBlockProps) {
  const publicUrl = asset?.public_url
  const altText   = data.alt_text ?? asset?.alt_text ?? ''
  const caption   = data.caption  ?? asset?.caption
  const widthHint = data.width_hint ?? 'full'

  if (!publicUrl) {
    return (
      <div
        className="shelly-image shelly-image--missing"
        aria-label="Image not available"
        role="img"
      />
    )
  }

  const img = (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={publicUrl}
      alt={altText}
      width={asset?.width_px  ?? undefined}
      height={asset?.height_px ?? undefined}
      className="shelly-image__img"
      loading="lazy"
      decoding="async"
    />
  )

  return (
    <figure className={`shelly-image shelly-image--${widthHint}`}>
      {data.link_url ? (
        <a
          href={data.link_url}
          className="shelly-image__link"
          target="_blank"
          rel="noopener noreferrer"
        >
          {img}
        </a>
      ) : (
        img
      )}
      {caption && (
        <figcaption className="shelly-image__caption">{caption}</figcaption>
      )}
    </figure>
  )
}
