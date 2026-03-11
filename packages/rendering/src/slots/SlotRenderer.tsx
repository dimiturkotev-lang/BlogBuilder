import type { SlotDefinition, SlotAssignment, ResolvedAsset } from '../types/index.js'
import { BlockRenderer } from '../blocks/BlockRenderer.js'

interface SlotRendererProps {
  slot:        SlotDefinition
  assignments: SlotAssignment[]
}

/**
 * Renders all assignments for a single layout slot.
 *
 * Assignments are sorted by display_order (ascending) so the authored
 * sequence is always preserved regardless of DB fetch order.
 *
 * Three assignment types are handled:
 *   block_ref     → BlockRenderer (heading/paragraph/list/quote/image/callout)
 *   asset_ref     → StandaloneAsset (image/media placed directly in a slot)
 *   text_override → plain paragraph string, no HTML processing
 *
 * Missing optional slots (assignments.length === 0) should be filtered
 * upstream by the layout component — SlotRenderer treats any empty
 * assignment list as nothing to render.
 *
 * The wrapping <section> carries semantic slot metadata via data attributes,
 * which is useful for debugging and future slot-specific styling.
 */
export function SlotRenderer({ slot, assignments }: SlotRendererProps) {
  if (assignments.length === 0) return null

  // Sort by display_order — defensive; DB should already return sorted
  const ordered = [...assignments].sort((a, b) => a.display_order - b.display_order)

  return (
    <section
      className={`shelly-slot shelly-slot--${slot.slot_type}`}
      data-slot-key={slot.slot_key}
      data-slot-type={slot.slot_type}
    >
      {ordered.map((assignment, idx) => (
        <AssignmentRenderer
          key={assignment.assignment_id ?? `a-${idx}`}
          assignment={assignment}
        />
      ))}
    </section>
  )
}

// ── Assignment dispatch ────────────────────────────────────────────────────

interface AssignmentRendererProps {
  assignment: SlotAssignment
}

function AssignmentRenderer({ assignment }: AssignmentRendererProps) {
  switch (assignment.assignment_type) {
    case 'block_ref':
      if (!assignment.block) return null
      return (
        <BlockRenderer
          block={assignment.block}
          asset={assignment.asset}
        />
      )

    case 'asset_ref':
      if (!assignment.asset) return null
      return <StandaloneAsset asset={assignment.asset} />

    case 'text_override':
      if (!assignment.text_override) return null
      return (
        <p className="shelly-text-override">{assignment.text_override}</p>
      )

    default: {
      if (process.env.NODE_ENV === 'development') {
        return (
          <div
            className="shelly-assignment-unknown"
            style={{ border: '2px dashed red', padding: '0.5rem', fontFamily: 'monospace' }}
          >
            Unknown assignment_type: {String(assignment.assignment_type)}
          </div>
        )
      }
      return null
    }
  }
}

// ── Standalone asset (asset_ref slot) ─────────────────────────────────────

interface StandaloneAssetProps {
  asset: ResolvedAsset
}

/**
 * Renders an asset placed directly in a slot (not inside a block).
 * Used when a slot's purpose is purely media (e.g. hero image slot,
 * featured image slot) with no associated block data.
 */
function StandaloneAsset({ asset }: StandaloneAssetProps) {
  if (!asset.public_url) {
    return (
      <div
        className="shelly-asset shelly-asset--missing"
        aria-label="Asset not available"
        role="img"
      />
    )
  }

  return (
    <figure className="shelly-asset">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={asset.public_url}
        alt={asset.alt_text ?? ''}
        width={asset.width_px  ?? undefined}
        height={asset.height_px ?? undefined}
        className="shelly-asset__img"
        loading="lazy"
        decoding="async"
      />
      {asset.caption && (
        <figcaption className="shelly-asset__caption">{asset.caption}</figcaption>
      )}
      {asset.attribution && (
        <small className="shelly-asset__attribution">{asset.attribution}</small>
      )}
    </figure>
  )
}
