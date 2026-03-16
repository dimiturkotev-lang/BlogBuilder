import type { BlockPayload, BlockType } from '@shelly/rendering'

interface LegacyPreviewBlock {
  type?: string
  heading?: string
  paragraphs?: string[]
  bullet_points?: string[]
}

const RENDERABLE_BLOCK_TYPES: ReadonlySet<BlockType> = new Set([
  'heading',
  'paragraph',
  'list',
  'quote',
  'image',
  'callout',
])

function asObject(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  return value as Record<string, unknown>
}

function asString(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0 ? value : null
}

function asNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function asBlockType(value: unknown): BlockType | null {
  if (typeof value !== 'string') return null
  return RENDERABLE_BLOCK_TYPES.has(value as BlockType) ? (value as BlockType) : null
}

function normalizeRoot(bodyStructured: unknown): unknown[] {
  if (Array.isArray(bodyStructured)) return bodyStructured

  const root = asObject(bodyStructured)
  if (!root) return []

  if (Array.isArray(root.blocks)) return root.blocks
  if (Array.isArray(root.sections)) return root.sections

  return []
}

function toCanonicalBlock(raw: unknown, idx: number): BlockPayload | null {
  const row = asObject(raw)
  if (!row) return null

  const type = asBlockType(row.type)
  const data = asObject(row.data)

  if (!type || !data) return null

  const id = asString(row.id) ?? `b_preview_${idx + 1}`
  const slot = asString(row.slot) ?? 'body'
  const order = asNumber(row.order) ?? idx + 1

  return {
    id,
    type,
    slot,
    order,
    data: data as unknown as BlockPayload['data'],
  }
}

function legacyToBlocks(raw: unknown, idx: number): BlockPayload[] {
  const row = asObject(raw) as LegacyPreviewBlock | null
  if (!row) return []

  const blocks: BlockPayload[] = []
  const baseId = `b_legacy_${idx + 1}`

  if (asString(row.heading)) {
    blocks.push({
      id: `${baseId}_heading`,
      type: 'heading',
      slot: 'body',
      order: idx * 10 + 1,
      data: {
        level: 2,
        text: row.heading as string,
        anchor: null,
      },
    })
  }

  if (Array.isArray(row.paragraphs)) {
    for (const [paragraphIdx, paragraph] of row.paragraphs.entries()) {
      if (typeof paragraph !== 'string' || paragraph.trim().length === 0) continue
      blocks.push({
        id: `${baseId}_paragraph_${paragraphIdx + 1}`,
        type: 'paragraph',
        slot: 'body',
        order: idx * 10 + 2 + paragraphIdx,
        data: { html: paragraph },
      })
    }
  }

  if (Array.isArray(row.bullet_points) && row.bullet_points.length > 0) {
    const items = row.bullet_points
      .filter((point): point is string => typeof point === 'string' && point.trim().length > 0)
      .map((point, itemIdx) => ({
        id: `li_${idx + 1}_${itemIdx + 1}`,
        html: point,
      }))

    if (items.length > 0) {
      blocks.push({
        id: `${baseId}_list`,
        type: 'list',
        slot: 'body',
        order: idx * 10 + 9,
        data: {
          style: 'unordered',
          items,
        },
      })
    }
  }

  return blocks
}

/**
 * Adapts stored `article_versions.body_structured` into the canonical
 * @shelly/rendering block payload shape for admin-side read preview.
 */
export function adaptBodyStructuredToRenderableBlocks(bodyStructured: unknown): BlockPayload[] {
  const rawBlocks = normalizeRoot(bodyStructured)

  const canonical = rawBlocks
    .map((row, idx) => toCanonicalBlock(row, idx))
    .filter((block): block is BlockPayload => block !== null)

  if (canonical.length > 0) {
    return canonical.sort((a, b) => a.order - b.order)
  }

  const legacyFallback = rawBlocks.flatMap((row, idx) => legacyToBlocks(row, idx))
  return legacyFallback.sort((a, b) => a.order - b.order)
}
