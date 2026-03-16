import type { LayoutProps } from './LayoutProps.js'
import { SlotRenderer } from '../slots/SlotRenderer.js'
import { formatPublishedDate, hasAssignments, resolveSlotOrder } from './LayoutUtils.js'

/**
 * StandardArticleLayout — layout_key: 'standard_article'
 *
 * Native shared implementation for the seeded `standard_article` layout.
 * Distinct structure:
 *   1. Hero media panel + title/excerpt/date
 *   2. Main editorial column for intro/body/conclusion
 *   3. Optional supporting rail for additional slots
 *
 * Slot rendering still respects layout.slot_order so DB layout definitions
 * remain the source of truth for content sequencing.
 */
export function StandardArticleLayout({
  article,
  layout,
  slot_definitions,
  slots,
  delivery
}: LayoutProps) {
  const orderedSlots = resolveSlotOrder(layout.slot_order, slot_definitions)
  const heroSlot = orderedSlots.find((slot) => slot.slot_key === 'hero_image') ?? null
  const mainSlotKeys = new Set(['intro', 'body', 'conclusion'])

  const mainSlots = orderedSlots.filter((slot) => mainSlotKeys.has(slot.slot_key))
  const supportingSlots = orderedSlots.filter(
    (slot) => slot.slot_key !== 'hero_image' && !mainSlotKeys.has(slot.slot_key)
  )

  const hasSupportingContent = supportingSlots.some((slot) => hasAssignments(slots, slot.slot_key))

  const orderedMainSlots = mainSlots.length > 0
    ? mainSlots
    : orderedSlots.filter((slot) => slot.slot_key !== 'hero_image')

  return (
    <article className="shelly-article shelly-article--standard">
      <header className="shelly-standard__header">
        <div className="shelly-standard__header-copy">
          <h1 className="shelly-article__title">{article.title}</h1>

          {article.excerpt && (
            <p className="shelly-article__excerpt">{article.excerpt}</p>
          )}

          {delivery.published_at && (
            <time
              dateTime={delivery.published_at}
              className="shelly-standard__date"
            >
              Published {formatPublishedDate(delivery.published_at)}
            </time>
          )}
        </div>

        {heroSlot && (
          <div className="shelly-standard__hero" aria-label="Article hero media">
            <SlotRenderer
              slot={heroSlot}
              assignments={slots[heroSlot.slot_key] ?? []}
            />
          </div>
        )}
      </header>

      <div className={`shelly-standard__content ${hasSupportingContent ? 'shelly-standard__content--with-rail' : ''}`}>
        <div className="shelly-standard__main">
          {orderedMainSlots.map((slotDef) => (
            <SlotRenderer
              key={slotDef.slot_key}
              slot={slotDef}
              assignments={slots[slotDef.slot_key] ?? []}
            />
          ))}
        </div>

        {hasSupportingContent && (
          <aside className="shelly-standard__rail" aria-label="Supporting article content">
            <h2 className="shelly-standard__rail-title">Supporting details</h2>
            {supportingSlots.map((slotDef) => (
              <SlotRenderer
                key={slotDef.slot_key}
                slot={slotDef}
                assignments={slots[slotDef.slot_key] ?? []}
              />
            ))}
          </aside>
        )}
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

      <style>{`
        .shelly-article--standard {
          max-width: 980px;
          margin: 0 auto;
          display: flex;
          flex-direction: column;
          gap: 1rem;
        }

        .shelly-standard__header {
          border: 1px solid #e1e1e1;
          border-radius: 10px;
          background: #fff;
          padding: 1rem;
          display: grid;
          grid-template-columns: minmax(0, 3fr) minmax(220px, 2fr);
          gap: 0.85rem;
          align-items: start;
        }

        .shelly-standard__header-copy {
          display: flex;
          flex-direction: column;
          gap: 0.5rem;
        }

        .shelly-standard__date {
          font-size: 0.82rem;
          color: #585858;
        }

        .shelly-standard__hero {
          border: 1px solid #e4e8ec;
          border-radius: 8px;
          background: #fafafa;
          padding: 0.6rem;
        }

        .shelly-standard__content {
          display: block;
        }

        .shelly-standard__content--with-rail {
          display: grid;
          grid-template-columns: minmax(0, 2fr) minmax(220px, 1fr);
          gap: 1rem;
          align-items: start;
        }

        .shelly-standard__main,
        .shelly-standard__rail {
          border: 1px solid #e4e4e4;
          border-radius: 10px;
          background: #fff;
          padding: 0.9rem;
          display: flex;
          flex-direction: column;
          gap: 0.75rem;
        }

        .shelly-standard__rail {
          background: #fafafa;
        }

        .shelly-standard__rail-title {
          margin: 0;
          font-size: 0.82rem;
          text-transform: uppercase;
          letter-spacing: 0.05em;
          color: #555;
        }

        @media (max-width: 860px) {
          .shelly-standard__header {
            grid-template-columns: 1fr;
          }

          .shelly-standard__content--with-rail {
            grid-template-columns: 1fr;
          }
        }
      `}</style>
    </article>
  )
}
