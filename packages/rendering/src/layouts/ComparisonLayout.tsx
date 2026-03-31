import type { LayoutProps } from './LayoutProps.js'
import { SlotRenderer } from '../slots/SlotRenderer.js'
import { formatPublishedDate, hasAssignments, resolveSlotOrder } from './LayoutUtils.js'

const HERO_SLOT_KEY = 'hero_image'
const PRIMARY_SLOT_KEY = 'comparison_body'
const SUMMARY_SLOT_KEYS = ['intro', 'criteria', 'verdict']
const MEDIA_SLOT_KEY = 'comparison_media'

/**
 * ComparisonLayout — layout_key: 'comparison'
 *
 * Distinct comparison-oriented structure:
 * - Hero region + title/excerpt/date
 * - Two-column analysis area (main comparison + summary panel)
 * - Optional supporting media strip beneath primary comparison content
 */
export function ComparisonLayout({
  article,
  layout,
  slot_definitions,
  slots,
  delivery,
  site
}: LayoutProps) {
  const orderedSlots = resolveSlotOrder(layout.slot_order, slot_definitions)
  const heroSlot = orderedSlots.find((slot) => slot.slot_key === HERO_SLOT_KEY) ?? null
  const comparisonBodySlot = orderedSlots.find((slot) => slot.slot_key === PRIMARY_SLOT_KEY) ?? null
  const summarySlots = orderedSlots.filter((slot) => SUMMARY_SLOT_KEYS.includes(slot.slot_key))
  const comparisonMediaSlot = orderedSlots.find((slot) => slot.slot_key === MEDIA_SLOT_KEY) ?? null

  const usedKeys = new Set([
    HERO_SLOT_KEY,
    PRIMARY_SLOT_KEY,
    MEDIA_SLOT_KEY,
    ...SUMMARY_SLOT_KEYS
  ])
  const remainingSlots = orderedSlots.filter((slot) => !usedKeys.has(slot.slot_key))

  const hasSummaryContent = summarySlots.some((slot) => hasAssignments(slots, slot.slot_key))
  const hasComparisonMedia = comparisonMediaSlot
    ? hasAssignments(slots, comparisonMediaSlot.slot_key)
    : false

  return (
    <article className="shelly-article shelly-article--comparison">
      <header className="shelly-comparison__header">
        <p className="shelly-comparison__eyebrow">Comparison Guide</p>
        <h1 className="shelly-article__title">{article.title}</h1>

        {article.excerpt && (
          <p className="shelly-article__excerpt">{article.excerpt}</p>
        )}

        {delivery.published_at && (
          <time dateTime={delivery.published_at} className="shelly-comparison__date">
            Updated {formatPublishedDate(delivery.published_at, site.target_locale)}
          </time>
        )}
      </header>

      {heroSlot && (
        <section className="shelly-comparison__hero" aria-label="Comparison hero media">
          <SlotRenderer
            slot={heroSlot}
            assignments={slots[heroSlot.slot_key] ?? []}
          />
        </section>
      )}

      <section className="shelly-comparison__content-grid">
        <div className="shelly-comparison__main">
          {comparisonBodySlot ? (
            <SlotRenderer
              slot={comparisonBodySlot}
              assignments={slots[comparisonBodySlot.slot_key] ?? []}
            />
          ) : null}

          {hasComparisonMedia && comparisonMediaSlot ? (
            <section className="shelly-comparison__media" aria-label="Supporting comparison media">
              <h2 className="shelly-comparison__subheading">Supporting visuals</h2>
              <SlotRenderer
                slot={comparisonMediaSlot}
                assignments={slots[comparisonMediaSlot.slot_key] ?? []}
              />
            </section>
          ) : null}

          {remainingSlots.map((slotDef) => (
            <SlotRenderer
              key={slotDef.slot_key}
              slot={slotDef}
              assignments={slots[slotDef.slot_key] ?? []}
            />
          ))}
        </div>

        {hasSummaryContent && (
          <aside className="shelly-comparison__summary" aria-label="Comparison summary">
            <h2 className="shelly-comparison__subheading">At a glance</h2>
            {summarySlots.map((slotDef) => (
              <SlotRenderer
                key={slotDef.slot_key}
                slot={slotDef}
                assignments={slots[slotDef.slot_key] ?? []}
              />
            ))}
          </aside>
        )}
      </section>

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
        .shelly-article--comparison {
          max-width: 980px;
          margin: 0 auto;
          display: flex;
          flex-direction: column;
          gap: 1rem;
        }

        .shelly-comparison__header {
          border: 1px solid #d8e2ea;
          border-radius: 10px;
          padding: 1rem;
          background: linear-gradient(140deg, #f6fafc 0%, #ffffff 100%);
          display: flex;
          flex-direction: column;
          gap: 0.5rem;
        }

        .shelly-comparison__eyebrow {
          margin: 0;
          font-size: 0.75rem;
          font-weight: 700;
          letter-spacing: 0.08em;
          text-transform: uppercase;
          color: #22536d;
        }

        .shelly-comparison__date {
          font-size: 0.82rem;
          color: #4d6070;
        }

        .shelly-comparison__hero {
          border: 1px solid #dfe7ed;
          border-radius: 10px;
          padding: 0.85rem;
          background: #fff;
        }

        .shelly-comparison__content-grid {
          display: grid;
          grid-template-columns: minmax(0, 2fr) minmax(260px, 1fr);
          gap: 1rem;
          align-items: start;
        }

        .shelly-comparison__main,
        .shelly-comparison__summary {
          border: 1px solid #e0e6eb;
          border-radius: 10px;
          padding: 0.9rem;
          background: #fff;
          display: flex;
          flex-direction: column;
          gap: 0.75rem;
        }

        .shelly-comparison__summary {
          background: #f9fbfd;
        }

        .shelly-comparison__subheading {
          margin: 0;
          font-size: 0.9rem;
          font-weight: 700;
          color: #234155;
          text-transform: uppercase;
          letter-spacing: 0.04em;
        }

        .shelly-comparison__media {
          border-top: 1px solid #e2e8ee;
          padding-top: 0.7rem;
          display: flex;
          flex-direction: column;
          gap: 0.6rem;
        }

        @media (max-width: 900px) {
          .shelly-comparison__content-grid {
            grid-template-columns: 1fr;
          }
        }
      `}</style>
    </article>
  )
}
