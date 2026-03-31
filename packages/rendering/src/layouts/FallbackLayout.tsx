import type { LayoutProps } from './LayoutProps.js'
import { SlotRenderer } from '../slots/SlotRenderer.js'

/**
 * FallbackLayout — used when no registered layout matches the layout_key.
 *
 * Renders all slots sequentially by display_order. No special header or
 * footer chrome — just the content, in order.
 *
 * This ensures published articles are never blank even when a layout
 * component has not yet been built for a particular layout_key.
 *
 * In development a visible warning strip is shown above the content so
 * developers know the layout is unhandled. In production the warning is
 * omitted and the article renders cleanly using this fallback.
 */
export function FallbackLayout({
  article,
  layout,
  slot_definitions,
  slots,
  delivery,
  site
}: LayoutProps) {
  const orderedDefs = [...slot_definitions].sort(
    (a, b) => a.display_order - b.display_order
  )

  return (
    <article
      className="shelly-article shelly-article--fallback"
      data-layout-key={layout.layout_key}
    >
      {process.env.NODE_ENV === 'development' && (
        <div
          className="shelly-layout-warning"
          style={{
            background: '#fff3cd',
            border:     '1px solid #ffc107',
            padding:    '0.75rem 1rem',
            marginBottom: '1rem',
            fontFamily:   'monospace',
            fontSize:     '0.8rem'
          }}
        >
          No layout component registered for key:{' '}
          <strong>{layout.layout_key}</strong>{' '}
          — rendering with FallbackLayout
        </div>
      )}

      <header className="shelly-article__header">
        <h1 className="shelly-article__title">{article.title}</h1>
        {article.excerpt && (
          <p className="shelly-article__excerpt">{article.excerpt}</p>
        )}
        {delivery.published_at && (
          <time dateTime={delivery.published_at} className="shelly-article__date">
            {new Date(delivery.published_at).toLocaleDateString(site.target_locale ?? 'en', {
              year:  'numeric',
              month: 'long',
              day:   'numeric'
            })}
          </time>
        )}
      </header>

      <div className="shelly-article__body">
        {orderedDefs.map((slotDef) => (
          <SlotRenderer
            key={slotDef.slot_key}
            slot={slotDef}
            assignments={slots[slotDef.slot_key] ?? []}
          />
        ))}
      </div>
    </article>
  )
}
