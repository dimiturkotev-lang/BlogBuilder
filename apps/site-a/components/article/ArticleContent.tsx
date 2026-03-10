/**
 * components/article/ArticleContent.tsx
 *
 * The primary article render component.
 *
 * Receives a fully assembled PublishedArticlePayload (already enriched with
 * resolved asset public_url values) and renders the article structure.
 *
 * Architecture:
 *   - This is a Server Component (no 'use client').
 *   - It dispatches to per-block-type render functions.
 *   - Block renderers are kept inline here for Phase 4 MVP simplicity.
 *     Phase 5: extract to @shelly/rendering/src/blocks/ so they can be
 *     shared with the admin preview panel.
 *
 * Slot layout:
 *   The payload.slots object is keyed by slot IDs from the layout definition.
 *   Phase 4 renders slots sequentially — the slot order from payload.layout.slots
 *   defines reading order. Visual layout (grid, sidebar, hero) is future work.
 *
 * Extending:
 *   - To add a new block type: add a case to renderBlock().
 *   - To add layout variants: add a condition on payload.layout.layout_key.
 *   - To add client interactivity: extract that part with 'use client'.
 */
import type { PublishedArticlePayload, SlotAssignment, SlotDefinition } from '@shelly/rendering'
import Image from 'next/image'

interface ArticleContentProps {
  payload: PublishedArticlePayload
}

/**
 * Top-level article render component.
 * Renders article header (title, excerpt, byline) then each slot in order.
 */
export function ArticleContent({ payload }: ArticleContentProps) {
  const { article, layout, slot_definitions, slots, delivery } = payload

  // Use layout.slot_order (ordered slot_key array) to determine render sequence,
  // falling back to slot_definitions sorted by display_order.
  const orderedSlots: SlotDefinition[] = layout.slot_order.length > 0
    ? layout.slot_order
        .map((key) => slot_definitions.find((sd) => sd.slot_key === key))
        .filter((sd): sd is SlotDefinition => sd !== undefined)
    : [...slot_definitions].sort((a, b) => a.display_order - b.display_order)

  return (
    <article
      className="article"
      data-layout={layout?.layout_key ?? 'unknown'}
    >
      {/* ── Article header ───────────────────────────────────────────── */}
      <header className="article__header">
        <h1 className="article__title">{article.title}</h1>

        {article.excerpt && (
          <p className="article__excerpt">{article.excerpt}</p>
        )}

        <div className="article__meta">
          {delivery.published_at && (
            <time
              dateTime={delivery.published_at}
              className="article__date"
            >
              Published{' '}
              {new Date(delivery.published_at).toLocaleDateString('en-US', {
                year:  'numeric',
                month: 'long',
                day:   'numeric'
              })}
            </time>
          )}
        </div>
      </header>

      {/* ── Article body (slots) ─────────────────────────────────────── */}
      <div className="article__body">
        {orderedSlots.length === 0 ? (
          <p className="article__no-content">
            This article has no content yet.
          </p>
        ) : (
          orderedSlots.map((slotDef) => {
            const slotAssignments = slots[slotDef.slot_key] ?? []

            if (!slotAssignments.length) return null

            return (
              <section
                key={slotDef.slot_key}
                className={`article__slot article__slot--${slotDef.slot_type}`}
                data-slot={slotDef.slot_key}
                data-slot-type={slotDef.slot_type}
              >
                {slotAssignments.map((assignment, idx) =>
                  renderAssignment(assignment, idx)
                )}
              </section>
            )
          })
        )}
      </div>

      {/* ── Article footer ───────────────────────────────────────────── */}
      <footer className="article__footer">
        <a
          href={delivery.canonical_url ?? undefined}
          rel="canonical"
          className="article__canonical"
          aria-label="Canonical URL for this article"
        >
          {delivery.canonical_url}
        </a>
      </footer>
    </article>
  )
}

// ── Slot assignment renderer ──────────────────────────────────────────────

/**
 * Render a single slot assignment.
 * Dispatches on assignment_type to the appropriate renderer.
 */
function renderAssignment(assignment: SlotAssignment, idx: number) {
  const key = assignment.assignment_id ?? `assignment-${idx}`

  switch (assignment.assignment_type) {
    case 'block_ref':
      return assignment.block
        ? renderBlock(assignment.block, assignment.asset, key)
        : null

    case 'asset_ref':
      return assignment.asset
        ? renderStandaloneAsset(assignment.asset, key)
        : null

    case 'text_override':
      return assignment.text_override
        ? (
          <p key={key} className="slot-text-override">
            {assignment.text_override}
          </p>
        )
        : null

    default:
      // Unknown assignment type — render nothing in production.
      // In development, indicate the problem.
      if (process.env.NODE_ENV === 'development') {
        return (
          <div key={key} className="slot-unknown" style={{ border: '1px solid red', padding: 8 }}>
            Unknown assignment_type: {String(assignment.assignment_type)}
          </div>
        )
      }
      return null
  }
}

// ── Block renderers ───────────────────────────────────────────────────────

/**
 * Dispatch a block to its per-type renderer.
 * Phase 5: extract each case to @shelly/rendering/src/blocks/<type>.tsx
 * `asset` is the resolved asset from the parent SlotAssignment (for image blocks).
 */
function renderBlock(
  block: NonNullable<SlotAssignment['block']>,
  asset: SlotAssignment['asset'],
  key: string
): React.ReactNode {
  // Cast data to a loose Record so each block renderer can pick its fields
  const data = block.data as unknown as Record<string, unknown>

  switch (block.type) {
    case 'heading':    return <HeadingBlock    key={key} data={data} />
    case 'paragraph':  return <ParagraphBlock  key={key} data={data} />
    case 'list':       return <ListBlock       key={key} data={data} />
    case 'quote':      return <QuoteBlock      key={key} data={data} />
    case 'image':      return <ImageBlock      key={key} data={data} asset={asset} />
    case 'callout':    return <CalloutBlock    key={key} data={data} />
    default:
      if (process.env.NODE_ENV === 'development') {
        return (
          <div key={key} className="block-unknown" style={{ border: '1px solid orange', padding: 8 }}>
            Unknown block type: {String((block as { type: string }).type)}
          </div>
        )
      }
      return null
  }
}

// ── Inline block components ───────────────────────────────────────────────

function HeadingBlock({ data }: { data: Record<string, unknown> }) {
  // HeadingBlockData: { level: 2|3|4, text: string, anchor: string|null }
  const level = Number(data['level'] ?? 2)
  const text  = String(data['text'] ?? '')
  const Tag   = `h${Math.min(Math.max(level, 1), 6)}` as 'h1'|'h2'|'h3'|'h4'|'h5'|'h6'
  const id    = (data['anchor'] as string | null) ?? undefined
  return <Tag id={id} className={`block-heading block-heading--h${level}`}>{text}</Tag>
}

function ParagraphBlock({ data }: { data: Record<string, unknown> }) {
  // ParagraphBlockData: { html: string }
  const html = data['html'] as string | undefined
  if (!html) return null
  // dangerouslySetInnerHTML: html comes from the editorial pipeline.
  // Phase 5: sanitise via isomorphic-dompurify if untrusted input can reach DB.
  return (
    <p
      className="block-paragraph"
      dangerouslySetInnerHTML={{ __html: html }}
    />
  )
}

function ListBlock({ data }: { data: Record<string, unknown> }) {
  // ListBlockData: { style: 'unordered'|'ordered', items: {id, html}[] }
  const style   = data['style'] as string ?? 'unordered'
  const items   = data['items'] as Array<{ id: string; html: string }> ?? []
  const ordered = style === 'ordered'
  const Tag     = ordered ? 'ol' : 'ul'
  return (
    <Tag className={`block-list block-list--${style}`}>
      {items.map((item) => (
        <li
          key={item.id}
          className="block-list__item"
          dangerouslySetInnerHTML={{ __html: item.html }}
        />
      ))}
    </Tag>
  )
}

function QuoteBlock({ data }: { data: Record<string, unknown> }) {
  // QuoteBlockData: { html: string, attribution: string|null, source_url: string|null }
  const html        = String(data['html']        ?? '')
  const attribution = data['attribution'] as string | null
  return (
    <figure className="block-quote">
      <blockquote
        className="block-quote__text"
        dangerouslySetInnerHTML={{ __html: html }}
      />
      {attribution && (
        <figcaption className="block-quote__attribution">— {attribution}</figcaption>
      )}
    </figure>
  )
}

function ImageBlock({
  data,
  asset
}: {
  data:  Record<string, unknown>
  asset?: SlotAssignment['asset']
}) {
  // ImageBlockData: { asset_id, alt_text, caption, image_plan, width_hint, link_url }
  // `asset` (from parent SlotAssignment.asset) is the resolved ResolvedAsset object.
  // Block-level alt_text/caption can override asset defaults (editorial intent).
  const publicUrl  = asset?.public_url
  const altText    = (data['alt_text'] as string | null) ?? asset?.alt_text
  const caption    = (data['caption']  as string | null) ?? asset?.caption
  const width      = asset?.width_px  ?? 1200
  const height     = asset?.height_px ?? 630
  const widthHint  = (data['width_hint'] as string | null) ?? 'full'
  const linkUrl    = data['link_url'] as string | null

  if (!publicUrl) {
    return (
      <div className="block-image block-image--missing" aria-hidden="true" />
    )
  }

  const img = (
    <figure className={`block-image block-image--${widthHint}`}>
      <Image
        src={publicUrl}
        alt={altText ?? ''}
        width={width}
        height={height}
        className="block-image__img"
        sizes="(max-width: 768px) 100vw, (max-width: 1280px) 80vw, 1200px"
      />
      {caption && (
        <figcaption className="block-image__caption">{caption}</figcaption>
      )}
    </figure>
  )

  return linkUrl
    ? <a href={linkUrl} className="block-image__link" target="_blank" rel="noopener noreferrer">{img}</a>
    : img
}

function CalloutBlock({ data }: { data: Record<string, unknown> }) {
  // CalloutBlockData: { variant: CalloutVariant, heading: string|null, html: string }
  const variant = String(data['variant'] ?? 'info')
  const heading = data['heading'] as string | null
  const html    = String(data['html'] ?? '')
  return (
    <aside
      className={`block-callout block-callout--${variant}`}
      role="note"
    >
      {heading && <strong className="block-callout__heading">{heading}</strong>}
      <div
        className="block-callout__body"
        dangerouslySetInnerHTML={{ __html: html }}
      />
    </aside>
  )
}

// ── Standalone asset (asset_ref slot) ────────────────────────────────────

function renderStandaloneAsset(
  asset: NonNullable<SlotAssignment['asset']>,
  key: string
): React.ReactNode {
  const { public_url, alt_text, caption, width_px, height_px } = asset
  if (!public_url) return null

  return (
    <figure key={key} className="slot-asset">
      <Image
        src={public_url}
        alt={alt_text ?? ''}
        width={width_px   ?? 1200}
        height={height_px ?? 630}
        className="slot-asset__img"
        sizes="(max-width: 768px) 100vw, 1200px"
      />
      {caption && (
        <figcaption className="slot-asset__caption">{caption}</figcaption>
      )}
    </figure>
  )
}
