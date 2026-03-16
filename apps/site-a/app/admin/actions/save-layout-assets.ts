'use server'

import { createClient } from '@supabase/supabase-js'
import { revalidatePath } from 'next/cache'
import { AdminAuthError, requireAdminSession } from '@/lib/admin/require-admin-session'
import { siteConfig } from '@/lib/site-config'

export interface SaveLayoutAssetsInput {
  versionId: string
  layoutId: string
  slotAssetSelections: Array<{
    slotKey: string
    assetId: string | null
  }>
}

export type SaveLayoutAssetsResult =
  | { ok: true; versionId: string; draftId: string; layoutKey: string }
  | { ok: false; error: string; phase: 'auth' | 'validation' | 'db' }

interface LayoutRow {
  id: string
  layout_key: string
  layout_status: string | null
}

interface LayoutSlotRow {
  slot_key: string
  slot_type: 'content' | 'media' | 'mixed'
}

interface AssetRow {
  id: string
  alt_text: string | null
  caption: string | null
  metadata: unknown
}

interface SiteRow {
  id: string
  slug: string
}

function makeClient() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!supabaseUrl || !serviceKey) return null
  return createClient(supabaseUrl, serviceKey)
}

function asObject(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  return value as Record<string, unknown>
}

function copyRootWithBlocks(
  bodyStructured: unknown,
): {
  root: unknown
  blocks: Record<string, unknown>[]
  apply: (nextBlocks: Record<string, unknown>[]) => unknown
} {
  if (Array.isArray(bodyStructured)) {
    const blocks = bodyStructured
      .map((entry) => asObject(entry))
      .filter((entry): entry is Record<string, unknown> => entry !== null)
      .map((entry) => structuredClone(entry))

    return {
      root: bodyStructured,
      blocks,
      apply: (nextBlocks) => nextBlocks,
    }
  }

  const root = asObject(bodyStructured)
  if (!root) {
    return {
      root: { schema_version: 1, layout_hint: null, blocks: [] },
      blocks: [],
      apply: (nextBlocks) => ({ schema_version: 1, layout_hint: null, blocks: nextBlocks }),
    }
  }

  if (Array.isArray(root.blocks)) {
    const blocks = root.blocks
      .map((entry) => asObject(entry))
      .filter((entry): entry is Record<string, unknown> => entry !== null)
      .map((entry) => structuredClone(entry))

    return {
      root,
      blocks,
      apply: (nextBlocks) => ({ ...root, blocks: nextBlocks }),
    }
  }

  if (Array.isArray(root.sections)) {
    const blocks = root.sections
      .map((entry) => asObject(entry))
      .filter((entry): entry is Record<string, unknown> => entry !== null)
      .map((entry) => structuredClone(entry))

    return {
      root,
      blocks,
      apply: (nextBlocks) => ({ ...root, sections: nextBlocks }),
    }
  }

  return {
    root,
    blocks: [],
    apply: (nextBlocks) => ({ ...root, blocks: nextBlocks }),
  }
}

function safeNumber(value: unknown, fallback: number): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  return fallback
}

function nextImageBlockId(seed: string, index: number): string {
  return `b_img_${seed}_${index + 1}`
}

function assetBelongsToSite(params: {
  metadata: unknown
  currentSiteId: string
  currentSiteSlug: string
}): boolean {
  const { metadata, currentSiteId, currentSiteSlug } = params
  const obj = asObject(metadata)
  if (!obj) return true

  const siteId = typeof obj.site_id === 'string' ? obj.site_id.trim() : ''
  if (siteId) return siteId === currentSiteId

  const siteSlug = typeof obj.site_slug === 'string' ? obj.site_slug.trim() : ''
  if (siteSlug) return siteSlug === currentSiteSlug

  return true
}

function patchBodyStructuredForLayoutAndAssets(params: {
  bodyStructured: unknown
  layoutKey: string
  slots: LayoutSlotRow[]
  slotAssetSelections: Array<{ slotKey: string; assetId: string | null }>
  assetsById: Map<string, AssetRow>
}): unknown {
  const { bodyStructured, layoutKey, slots, slotAssetSelections, assetsById } = params

  const rootState = copyRootWithBlocks(bodyStructured)
  const blocks = rootState.blocks

  const selectionBySlot = new Map<string, string | null>()
  for (const row of slotAssetSelections) {
    selectionBySlot.set(row.slotKey, row.assetId)
  }

  const mediaSlots = slots.filter((slot) => slot.slot_type === 'media' || slot.slot_type === 'mixed')
  const nowSeed = Date.now().toString(36)

  for (const slot of mediaSlots) {
    if (!selectionBySlot.has(slot.slot_key)) continue

    const desiredAssetId = selectionBySlot.get(slot.slot_key) ?? null
    const imageBlockIndex = blocks.findIndex((block) => block.type === 'image' && block.slot === slot.slot_key)

    if (imageBlockIndex >= 0) {
      const existing = blocks[imageBlockIndex]
      const data = asObject(existing.data) ?? {}
      const asset = desiredAssetId ? assetsById.get(desiredAssetId) ?? null : null

      const patchedData: Record<string, unknown> = {
        ...data,
        // Slot-to-asset mapping persistence: this is the canonical write to
        // body_structured.blocks[].data.asset_id. Next preview consumes this in
        // lib/admin/final-preview.ts when it assembles slot assignments.
        asset_id: desiredAssetId,
      }

      if (asset && (!patchedData.alt_text || typeof patchedData.alt_text !== 'string')) {
        patchedData.alt_text = asset.alt_text
      }
      if (asset && (!patchedData.caption || typeof patchedData.caption !== 'string')) {
        patchedData.caption = asset.caption
      }

      blocks[imageBlockIndex] = {
        ...existing,
        data: patchedData,
      }
      continue
    }

    if (!desiredAssetId) continue

    const asset = assetsById.get(desiredAssetId) ?? null
    const maxOrder = blocks.reduce((max, row, idx) => {
      const rowOrder = safeNumber(row.order, idx + 1)
      return rowOrder > max ? rowOrder : max
    }, 0)

    blocks.push({
      id: nextImageBlockId(nowSeed, blocks.length),
      type: 'image',
      slot: slot.slot_key,
      order: maxOrder + 1,
      data: {
        // Slot-to-asset mapping persistence for newly inserted media block.
        asset_id: desiredAssetId,
        alt_text: asset?.alt_text ?? null,
        caption: asset?.caption ?? null,
        image_plan: null,
        width_hint: slot.slot_type === 'media' ? 'full' : 'inline',
        link_url: null,
      },
    })
  }

  const nextRoot = rootState.apply(blocks)

  const rootObject = asObject(nextRoot)
  if (!rootObject) return nextRoot

  return {
    ...rootObject,
    // Keep advisory layout_hint synced with hard FK layout_id selection.
    layout_hint: layoutKey,
  }
}

export async function saveLayoutAndAssets(
  input: SaveLayoutAssetsInput,
): Promise<SaveLayoutAssetsResult> {
  try {
    await requireAdminSession()
  } catch (error) {
    const message = error instanceof AdminAuthError ? error.message : 'Authentication failed.'
    return { ok: false, error: message, phase: 'auth' }
  }

  const versionId = input.versionId?.trim()
  const layoutId = input.layoutId?.trim()

  if (!versionId) {
    return { ok: false, error: 'Missing version ID.', phase: 'validation' }
  }
  if (!layoutId) {
    return { ok: false, error: 'Please select a layout before saving.', phase: 'validation' }
  }

  const supabase = makeClient()
  if (!supabase) {
    return { ok: false, error: 'Missing server environment variables.', phase: 'db' }
  }

  const { data: versionRow, error: versionError } = await supabase
    .from('article_versions')
    .select('id, article_draft_id, body_structured')
    .eq('id', versionId)
    .single()

  if (versionError || !versionRow) {
    return {
      ok: false,
      error: versionError?.code === 'PGRST116'
        ? 'Article version not found.'
        : `Failed to load version: ${versionError?.message ?? 'Unknown error.'}`,
      phase: 'db',
    }
  }

  const draftId = versionRow.article_draft_id as string

  const { data: siteRow, error: siteError } = await supabase
    .from('sites')
    .select('id, slug')
    .eq('domain', siteConfig.domain)
    .single()

  if (siteError || !siteRow) {
    return {
      ok: false,
      error: `Failed to resolve site context for ${siteConfig.domain}.`,
      phase: 'db',
    }
  }

  const currentSite = siteRow as SiteRow

  const [layoutResult, slotsResult] = await Promise.all([
    supabase
      .from('layouts')
      .select('id, layout_key, layout_status')
      .eq('id', layoutId)
      .single(),
    supabase
      .from('layout_slots')
      .select('slot_key, slot_type')
      .eq('layout_id', layoutId)
      .order('display_order', { ascending: true }),
  ])

  if (layoutResult.error || !layoutResult.data) {
    return {
      ok: false,
      error: layoutResult.error?.code === 'PGRST116'
        ? 'Selected layout was not found.'
        : `Failed to validate layout: ${layoutResult.error?.message ?? 'Unknown error.'}`,
      phase: 'db',
    }
  }

  if (slotsResult.error) {
    return {
      ok: false,
      error: `Failed to load layout slots: ${slotsResult.error.message}`,
      phase: 'db',
    }
  }

  const layout = layoutResult.data as LayoutRow
  if (layout.layout_status !== 'active') {
    return {
      ok: false,
      error: 'Selected layout is inactive. Choose an active layout.',
      phase: 'validation',
    }
  }

  const slots = (slotsResult.data ?? []) as LayoutSlotRow[]
  if (slots.length === 0) {
    return {
      ok: false,
      error: 'Selected layout has no slots configured.',
      phase: 'validation',
    }
  }

  const allowedSlotKeys = new Set(slots.map((slot) => slot.slot_key))
  const selectedRows = (input.slotAssetSelections ?? []).filter((row) => row && typeof row.slotKey === 'string')

  for (const row of selectedRows) {
    if (!allowedSlotKeys.has(row.slotKey)) {
      return {
        ok: false,
        error: `Invalid slot selection for "${row.slotKey}". Reload and try again.`,
        phase: 'validation',
      }
    }
  }

  const candidateAssetIds = Array.from(new Set(
    selectedRows
      .map((row) => (typeof row.assetId === 'string' ? row.assetId.trim() : null))
      .filter((value): value is string => Boolean(value)),
  ))

  let assetsById = new Map<string, AssetRow>()
  if (candidateAssetIds.length > 0) {
    const { data: assetRows, error: assetsError } = await supabase
      .from('assets')
      .select('id, alt_text, caption, metadata')
      .in('id', candidateAssetIds)
      .eq('asset_type', 'image')
      .in('asset_status', ['approved', 'active'])

    if (assetsError) {
      return {
        ok: false,
        error: `Failed to validate assets: ${assetsError.message}`,
        phase: 'db',
      }
    }

    assetsById = new Map((assetRows ?? []).map((asset) => [asset.id as string, {
      id: asset.id as string,
      alt_text: asset.alt_text as string | null,
      caption: asset.caption as string | null,
      metadata: asset.metadata,
    }]))

    for (const assetId of candidateAssetIds) {
      const asset = assetsById.get(assetId)
      if (!asset) {
        return {
          ok: false,
          error: `Asset ${assetId} is missing, inactive, or not an image.`,
          phase: 'validation',
        }
      }

      if (!assetBelongsToSite({
        metadata: asset.metadata,
        currentSiteId: currentSite.id,
        currentSiteSlug: currentSite.slug,
      })) {
        return {
          ok: false,
          error: `Asset ${assetId} belongs to a different site and cannot be assigned here.`,
          phase: 'validation',
        }
      }
    }
  }

  const nextBodyStructured = patchBodyStructuredForLayoutAndAssets({
    bodyStructured: versionRow.body_structured ?? null,
    layoutKey: layout.layout_key,
    slots,
    slotAssetSelections: selectedRows,
    assetsById,
  })

  // Layout assignment persistence: draft.layout_id is the canonical FK used
  // by editorial workflow and future readiness checks.
  const { error: draftUpdateError } = await supabase
    .from('article_drafts')
    .update({
      layout_id: layout.id,
      body_structured: nextBodyStructured,
      updated_at: new Date().toISOString(),
    })
    .eq('id', draftId)

  if (draftUpdateError) {
    return {
      ok: false,
      error: `Failed to save draft layout assignment: ${draftUpdateError.message}`,
      phase: 'db',
    }
  }

  // Keep current editable version synchronized for immediate reload/preview checks.
  const { error: versionUpdateError } = await supabase
    .from('article_versions')
    .update({
      layout_id: layout.id,
      layout_key_snap: layout.layout_key,
      body_structured: nextBodyStructured,
    })
    .eq('id', versionId)

  if (versionUpdateError) {
    return {
      ok: false,
      error: `Failed to save version layout assignment: ${versionUpdateError.message}`,
      phase: 'db',
    }
  }

  // Prevent stale App Router payloads after server action mutation.
  revalidatePath(`/admin/article-versions/${versionId}/layout-assets`)
  revalidatePath(`/admin/article-versions/${versionId}/proofread`)
  revalidatePath(`/admin/article-versions/${versionId}/preview`)

  return {
    ok: true,
    versionId,
    draftId,
    layoutKey: layout.layout_key,
  }
}
