import type { SlotDefinition } from '../types/index.js'
import type { LayoutProps } from './LayoutProps.js'
import { SlotRenderer } from '../slots/SlotRenderer.js'

/**
 * StandardArticleLayout — layout_key: 'standard_article'
 *
 * The primary MVP layout. Renders:
 *   1. Article header — title, excerpt, publication date
 *   2. Body slots — each slot from layout.slot_order, in order
 *   3. Article footer — canonical URL
 *
 * Slot ordering:
 *   Uses layout.slot_order (an ordered array of slot_keys defined in the
 *   layout record) to determine render sequence. This mirrors the designer's
 *   intent for the layout and is independent of DB fetch order.
 *   Falls back to slot_definitions sorted by display_order when slot_order
 *   is empty (should not happen for this layout in production).
 *
 * Optional slots:
 *   Slots with no assignments render nothing — SlotRenderer returns null.
 *   Required-but-empty slots should have been caught by the approval workflow
 *   and never reach the published read layer.
 *
 * CSS classes follow the `shelly-` prefix convention so sites can target
 * them without specificity conflicts. Sites add their own CSS file; this
 * component emits no inline styles.
 */
export function StandardArticleLayout({
  article,
  layout,
  slot_definitions,
  slots,
  delivery
}: LayoutProps) {
  const orderedSlots = resolveSlotOrder(layout.slot_order, slot_definitions)

  return (
    <article className="shelly-article shelly-article--standard">

      {/* ── Article header ──────────────────────────────────────────── */}
      <header className="shelly-article__header">
        <h1 className="shelly-article__title">{article.title}</h1>

        {article.excerpt && (
          <p className="shelly-article__excerpt">{article.excerpt}</p>
        )}

        <div className="shelly-article__meta">
          {delivery.published_at && (
            <time
              dateTime={delivery.published_at}
              className="shelly-article__date"
            >
              {formatDate(delivery.published_at)}
            </time>
          )}
        </div>
      </header>

      {/* ── Article body — slots in layout order ────────────────────── */}
      <div className="shelly-article__body">
        {orderedSlots.map((slotDef) => (
          <SlotRenderer
            key={slotDef.slot_key}
            slot={slotDef}
            assignments={slots[slotDef.slot_key] ?? []}
          />
        ))}
      </div>

      {/* ── Article footer ──────────────────────────────────────────── */}
      {delivery.canonical_url && (
        <footer className="shelly-article__footer">
          <a
            href={delivery.canonical_url}
            rel="canonical"
            className="shelly-article__canonical"
            aria-label="Canonical URL"
          >
            {delivery.canonical_url}
          </a>
        </footer>
      )}

    </article>
  )
}

// ── Helpers ────────────────────────────────────────────────────────────────

/**
 * Build the ordered slot list for rendering.
 * Prefers layout.slot_order (designer intent) over slot_definitions order.
 */
function resolveSlotOrder(
  slotOrder:       string[],
  slotDefinitions: SlotDefinition[]
): SlotDefinition[] {
  if (slotOrder.length > 0) {
    return slotOrder
      .map((key) => slotDefinitions.find((sd) => sd.slot_key === key))
      .filter((sd): sd is SlotDefinition => sd !== undefined)
  }
  return [...slotDefinitions].sort((a, b) => a.display_order - b.display_order)
}

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString('en-US', {
    year:  'numeric',
    month: 'long',
    day:   'numeric'
  })
}
