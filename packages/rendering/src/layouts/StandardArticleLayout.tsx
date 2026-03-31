import type { LayoutProps } from './LayoutProps.js'
import { SlotRenderer } from '../slots/SlotRenderer.js'
import { formatPublishedDate, hasAssignments, resolveSlotOrder } from './LayoutUtils.js'

const HERO_SLOT_KEY = 'hero_image'
const MAIN_SLOT_KEYS = new Set(['intro', 'body', 'conclusion'])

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
  delivery,
  site
}: LayoutProps) {
  const orderedSlots = resolveSlotOrder(layout.slot_order, slot_definitions)
  const heroSlot = orderedSlots.find((slot) => slot.slot_key === HERO_SLOT_KEY) ?? null
  const mainSlots = orderedSlots.filter((slot) => MAIN_SLOT_KEYS.has(slot.slot_key))
  const nonMainSlots = orderedSlots.filter(
    (slot) => slot.slot_key !== HERO_SLOT_KEY && !MAIN_SLOT_KEYS.has(slot.slot_key)
  )

  const hasHeroContent = heroSlot ? hasAssignments(slots, heroSlot.slot_key) : false
  const hasMainNarrativeContent = mainSlots.some((slot) => hasAssignments(slots, slot.slot_key))

  // If intro/body/conclusion are absent, render all non-hero slots in main flow.
  const mainSlotsToRender = hasMainNarrativeContent
    ? mainSlots
    : orderedSlots.filter((slot) => slot.slot_key !== HERO_SLOT_KEY)

  const supportingSlots = hasMainNarrativeContent ? nonMainSlots : []
  const hasSupportingContent = supportingSlots.some((slot) => hasAssignments(slots, slot.slot_key))

  return (
    <article className="shelly-article shelly-article--standard">
      <header className="shelly-standard__header">
        <h1 className="shelly-article__title">{article.title}</h1>

        {article.excerpt && (
          <p className="shelly-article__excerpt">{article.excerpt}</p>
        )}

        {delivery.published_at && (
          <time
            dateTime={delivery.published_at}
            className="shelly-standard__date"
          >
            {formatPublishedDate(delivery.published_at, site.target_locale)}
          </time>
        )}
      </header>

      {heroSlot && hasHeroContent && (
        <section className="shelly-standard__hero" aria-label="Article hero media">
          <SlotRenderer
            slot={heroSlot}
            assignments={slots[heroSlot.slot_key] ?? []}
          />
        </section>
      )}

      <div className={`shelly-standard__content ${hasSupportingContent ? 'shelly-standard__content--with-rail' : ''}`}>
        <div className="shelly-standard__main">
          {mainSlotsToRender.map((slotDef) => (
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

      {/* Article footer */}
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
          max-width: 1140px;
          margin: 0 auto;
          display: flex;
          flex-direction: column;
          gap: 1.25rem;
          color: #1f1f1f;
          padding: 0 0.15rem;
        }

        .shelly-standard__header {
          display: flex;
          flex-direction: column;
          gap: 0.65rem;
          padding-top: 0.25rem;
        }

        .shelly-standard__header .shelly-article__title {
          margin: 0;
          font-family: 'Iowan Old Style', 'Palatino Linotype', 'Book Antiqua', Georgia, serif;
          font-size: clamp(2rem, 4.2vw, 3.2rem);
          font-weight: 700;
          line-height: 0.95;
          letter-spacing: -0.02em;
          max-width: 18ch;
        }

        .shelly-standard__header .shelly-article__excerpt {
          margin: 0;
          max-width: 61ch;
          font-size: 1.06rem;
          line-height: 1.5;
          color: #4f4f4f;
          font-family: 'Segoe UI', system-ui, sans-serif;
        }

        .shelly-standard__date {
          font-size: 0.76rem;
          font-weight: 600;
          letter-spacing: 0.08em;
          text-transform: uppercase;
          color: #6a6a6a;
          font-family: 'Segoe UI', system-ui, sans-serif;
        }

        .shelly-standard__hero {
          border-radius: 12px;
          overflow: hidden;
          background: #f7f6f2;
          border: 1px solid #e2dfd7;
          box-shadow: 0 1px 0 rgba(28, 23, 15, 0.05);
        }

        .shelly-standard__hero .shelly-slot {
          margin: 0;
        }

        .shelly-standard__hero .shelly-asset,
        .shelly-standard__hero .shelly-image {
          margin: 0;
        }

        .shelly-standard__hero .shelly-asset__img,
        .shelly-standard__hero .shelly-image__img,
        .shelly-standard__hero img {
          display: block;
          width: 100%;
          height: auto;
          max-height: 430px;
          object-fit: cover;
        }

        .shelly-standard__content {
          display: block;
        }

        .shelly-standard__content--with-rail {
          display: grid;
          grid-template-columns: minmax(0, 2.45fr) minmax(270px, 1fr);
          gap: 1.28rem;
          align-items: start;
        }

        .shelly-standard__main,
        .shelly-standard__rail {
          border: 1px solid #e3ded2;
          border-radius: 12px;
          background: #fff;
          padding: 1.08rem 1.12rem;
          display: flex;
          flex-direction: column;
          gap: 0.85rem;
          box-shadow: 0 1px 0 rgba(28, 23, 15, 0.04);
        }

        .shelly-standard__rail {
          background: #f8f5ee;
        }

        .shelly-standard__main .shelly-slot {
          margin: 0;
        }

        .shelly-standard__main .shelly-slot + .shelly-slot {
          border-top: 1px solid #e2ddcf;
          padding-top: 0.95rem;
        }

        .shelly-standard__rail-title {
          margin: 0;
          font-size: 0.82rem;
          text-transform: uppercase;
          letter-spacing: 0.06em;
          color: #4f4a42;
        }

        .shelly-standard__rail .shelly-slot {
          margin: 0;
          border: 1px solid #ddd5c4;
          border-radius: 10px;
          background: #fff;
          padding: 0.76rem;
        }

        .shelly-standard__rail .shelly-slot + .shelly-slot {
          margin-top: 0.2rem;
        }

        .shelly-standard__main .shelly-heading--h2,
        .shelly-standard__main .shelly-heading--h3,
        .shelly-standard__main .shelly-heading--h4 {
          margin-top: 0;
          margin-bottom: 0.45rem;
          line-height: 1.18;
          color: #24211d;
          font-family: 'Iowan Old Style', 'Palatino Linotype', 'Book Antiqua', Georgia, serif;
        }

        .shelly-standard__main .shelly-paragraph {
          margin-top: 0;
          margin-bottom: 0.85rem;
          line-height: 1.56;
          color: #2f2f2f;
          font-family: 'Segoe UI', system-ui, sans-serif;
        }

        .shelly-standard__main [data-slot-key='intro'] {
          position: relative;
        }

        .shelly-standard__main [data-slot-key='intro']::after,
        .shelly-standard__main [data-slot-key='body']::after {
          content: '';
          display: block;
          border-bottom: 1px solid #e1dbce;
          margin-top: 0.7rem;
        }

        @media (max-width: 960px) {
          .shelly-standard__content--with-rail {
            grid-template-columns: 1fr;
          }

          .shelly-standard__rail {
            margin-top: 0.25rem;
          }

          .shelly-standard__main,
          .shelly-standard__rail {
            padding: 0.92rem;
          }
        }

        @media (max-width: 680px) {
          .shelly-article--standard {
            gap: 0.72rem;
            padding: 0;
          }

          .shelly-standard__header {
            gap: 0.4rem;
            padding-top: 0.12rem;
          }

          .shelly-standard__header .shelly-article__title {
            font-size: clamp(1.86rem, 8.8vw, 2.42rem);
            line-height: 0.96;
            max-width: 14ch;
          }

          .shelly-standard__header .shelly-article__excerpt {
            font-size: 0.95rem;
            line-height: 1.34;
            max-width: 42ch;
          }

          .shelly-standard__date {
            font-size: 0.7rem;
            letter-spacing: 0.07em;
          }

          .shelly-standard__hero {
            border-radius: 10px;
          }

          .shelly-standard__content {
            margin-top: 0.08rem;
          }

          .shelly-standard__main {
            gap: 0.65rem;
          }

          .shelly-standard__hero .shelly-asset__img,
          .shelly-standard__hero .shelly-image__img,
          .shelly-standard__hero img {
            max-height: 235px;
          }

          .shelly-standard__main,
          .shelly-standard__rail {
            padding: 0.72rem;
            border-radius: 10px;
          }

          .shelly-standard__main .shelly-slot + .shelly-slot {
            padding-top: 0.72rem;
          }

          .shelly-standard__main .shelly-paragraph {
            margin-bottom: 0.68rem;
            line-height: 1.48;
          }

          .shelly-standard__main [data-slot-key='intro']::after,
          .shelly-standard__main [data-slot-key='body']::after {
            margin-top: 0.52rem;
          }

          .shelly-standard__rail {
            gap: 0.58rem;
          }

          .shelly-standard__rail-title {
            font-size: 0.76rem;
          }

          .shelly-standard__rail .shelly-slot {
            padding: 0.52rem;
            border-radius: 8px;
            border-color: #ddd4c3;
          }

          .shelly-standard__rail .shelly-slot + .shelly-slot {
            margin-top: 0.08rem;
          }
        }
      `}</style>
    </article>
  )
}
