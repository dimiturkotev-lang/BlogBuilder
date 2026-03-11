import type { BlockPayload, ResolvedAsset } from '../types/index.js'
import { HeadingBlock }   from './HeadingBlock.js'
import { ParagraphBlock } from './ParagraphBlock.js'
import { ListBlock }      from './ListBlock.js'
import { QuoteBlock }     from './QuoteBlock.js'
import { ImageBlock }     from './ImageBlock.js'
import { CalloutBlock }   from './CalloutBlock.js'
import type {
  HeadingBlockData,
  ParagraphBlockData,
  ListBlockData,
  QuoteBlockData,
  ImageBlockData,
  CalloutBlockData
} from '../types/index.js'

interface BlockRendererProps {
  block: BlockPayload
  /**
   * Resolved asset for image blocks.
   * Passed from the SlotRenderer which has access to the full SlotAssignment
   * (which carries the resolved asset alongside the block payload).
   */
  asset?: ResolvedAsset | null
}

/**
 * Central block dispatcher.
 * Receives a BlockPayload and routes it to the correct typed block component.
 *
 * Unknown block types render nothing in production and a visible warning in
 * development — enabling safe forward-compatibility when new block types are
 * added to the editorial pipeline before the renderer is updated.
 *
 * Adding a new block type:
 *   1. Add the type to BlockType union in types/index.ts
 *   2. Create src/blocks/NewBlock.tsx
 *   3. Add a case here
 *   4. Export from src/blocks/index.ts
 */
export function BlockRenderer({ block, asset }: BlockRendererProps) {
  switch (block.type) {
    case 'heading':
      return <HeadingBlock data={block.data as HeadingBlockData} />

    case 'paragraph':
      return <ParagraphBlock data={block.data as ParagraphBlockData} />

    case 'list':
      return <ListBlock data={block.data as ListBlockData} />

    case 'quote':
      return <QuoteBlock data={block.data as QuoteBlockData} />

    case 'image':
      return <ImageBlock data={block.data as ImageBlockData} asset={asset} />

    case 'callout':
      return <CalloutBlock data={block.data as CalloutBlockData} />

    default: {
      // Exhaustiveness check — TS will warn if BlockType grows without update
      const _exhaustive: never = block.type as never
      void _exhaustive

      if (process.env.NODE_ENV === 'development') {
        return (
          <div
            className="shelly-block-unknown"
            style={{
              border:     '2px dashed orange',
              padding:    '0.75rem',
              fontFamily: 'monospace',
              fontSize:   '0.8rem'
            }}
          >
            Unknown block type: <strong>{String((block as { type: string }).type)}</strong>
          </div>
        )
      }

      return null
    }
  }
}
