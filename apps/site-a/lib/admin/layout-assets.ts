import 'server-only'

import { createClient } from '@supabase/supabase-js'

export interface LayoutOption {
  id: string
  layoutKey: string
  name: string
  description: string | null
  layoutStatus: string | null
  isActive: boolean
}

export interface LayoutSlotOption {
  id: string
  layoutId: string
  slotKey: string
  slotName: string
  slotType: 'content' | 'media' | 'mixed'
  isRequired: boolean
  displayOrder: number
  slotConfig: Record<string, unknown>
}

export interface AssetOption {
  id: string
  fileName: string
  altText: string | null
  caption: string | null
  mimeType: string | null
  widthPx: number | null
  heightPx: number | null
  assetStatus: string | null
  createdAt: string | null
}

export interface SlotAssetSelection {
  slotKey: string
  assetId: string | null
}

export interface LayoutAssetsEditorData {
  versionId: string
  draftId: string
  contentRequestId: string
  contentRequestTitle: string
  versionNumber: number
  versionStatus: string
  draftStatus: string
  title: string
  currentLayoutId: string | null
  currentLayoutKey: string | null
  layouts: LayoutOption[]
  slots: LayoutSlotOption[]
  slotAssetSelections: SlotAssetSelection[]
  assets: AssetOption[]
}

export type LayoutAssetsFetchResult =
  | { ok: true; data: LayoutAssetsEditorData }
  | { ok: false; error: string; notFound?: boolean }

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

function normalizeBlockRoot(bodyStructured: unknown): unknown[] {
  if (Array.isArray(bodyStructured)) return bodyStructured
  const root = asObject(bodyStructured)
  if (!root) return []
  if (Array.isArray(root.blocks)) return root.blocks
  if (Array.isArray(root.sections)) return root.sections
  return []
}

function getSlotAssetSelections(
  bodyStructured: unknown,
  slots: LayoutSlotOption[],
): SlotAssetSelection[] {
  const blocks = normalizeBlockRoot(bodyStructured)

  return slots
    .filter((slot) => slot.slotType === 'media' || slot.slotType === 'mixed')
    .map((slot) => {
      let assetId: string | null = null
      for (const rawBlock of blocks) {
        const block = asObject(rawBlock)
        if (!block) continue
        if (block.type !== 'image') continue
        if (block.slot !== slot.slotKey) continue

        const data = asObject(block.data)
        if (!data) continue
        const value = data.asset_id
        if (typeof value === 'string' && value.trim().length > 0) {
          assetId = value
          break
        }
      }

      return {
        slotKey: slot.slotKey,
        assetId,
      }
    })
}

/**
 * Load all data needed for the Layout & Assets editor page.
 */
export async function fetchLayoutAssetsEditorData(
  versionId: string,
): Promise<LayoutAssetsFetchResult> {
  const supabase = makeClient()
  if (!supabase) {
    return { ok: false, error: 'Missing server environment variables.' }
  }

  const { data: versionRow, error: versionError } = await supabase
    .from('article_versions')
    .select(`
      id,
      article_draft_id,
      version_number,
      version_status,
      title,
      body_structured,
      layout_id,
      layout_key_snap
    `)
    .eq('id', versionId)
    .single()

  if (versionError || !versionRow) {
    return {
      ok: false,
      error: versionError?.code === 'PGRST116'
        ? 'Article version not found.'
        : `Failed to load article version: ${versionError?.message ?? 'Unknown error.'}`,
      notFound: versionError?.code === 'PGRST116',
    }
  }

  const draftId = versionRow.article_draft_id as string

  const { data: draftRow, error: draftError } = await supabase
    .from('article_drafts')
    .select('id, content_request_id, draft_status, layout_id')
    .eq('id', draftId)
    .single()

  if (draftError || !draftRow) {
    return {
      ok: false,
      error: 'Failed to load parent draft. The version may be orphaned.',
    }
  }

  const contentRequestId = draftRow.content_request_id as string

  const [requestResult, layoutsResult, assetsResult] = await Promise.all([
    supabase
      .from('content_requests')
      .select('id, title')
      .eq('id', contentRequestId)
      .single(),
    supabase
      .from('layouts')
      .select('id, layout_key, name, description, layout_status')
      .order('name', { ascending: true }),
    supabase
      .from('assets')
      .select('id, file_name, alt_text, caption, mime_type, width_px, height_px, asset_status, created_at')
      .eq('asset_type', 'image')
      .in('asset_status', ['approved', 'active'])
      .order('created_at', { ascending: false }),
  ])

  if (requestResult.error || !requestResult.data) {
    return {
      ok: false,
      error: 'Failed to load content request context for this draft.',
    }
  }

  if (layoutsResult.error) {
    return {
      ok: false,
      error: `Failed to load layouts: ${layoutsResult.error.message}`,
    }
  }

  if (assetsResult.error) {
    return {
      ok: false,
      error: `Failed to load assets: ${assetsResult.error.message}`,
    }
  }

  const layouts: LayoutOption[] = (layoutsResult.data ?? []).map((layout) => ({
    id: layout.id as string,
    layoutKey: layout.layout_key as string,
    name: layout.name as string,
    description: layout.description as string | null,
    layoutStatus: layout.layout_status as string | null,
    isActive: (layout.layout_status as string | null) === 'active',
  }))

  const selectedLayoutId =
    (draftRow.layout_id as string | null) ??
    (versionRow.layout_id as string | null) ??
    null

  let slots: LayoutSlotOption[] = []
  const layoutIds = layouts.map((layout) => layout.id)
  if (layoutIds.length > 0) {
    const { data: slotRows, error: slotError } = await supabase
      .from('layout_slots')
      .select('id, layout_id, slot_key, slot_name, slot_type, is_required, display_order, slot_config')
      .in('layout_id', layoutIds)
      .order('display_order', { ascending: true })

    if (slotError) {
      return {
        ok: false,
        error: `Failed to load layout slots: ${slotError.message}`,
      }
    }

    slots = (slotRows ?? []).map((slot) => ({
      id: slot.id as string,
      layoutId: slot.layout_id as string,
      slotKey: slot.slot_key as string,
      slotName: slot.slot_name as string,
      slotType: slot.slot_type as 'content' | 'media' | 'mixed',
      isRequired: Boolean(slot.is_required),
      displayOrder: slot.display_order as number,
      slotConfig: (slot.slot_config as Record<string, unknown> | null) ?? {},
    }))
  }

  const slotAssetSelections = getSlotAssetSelections(versionRow.body_structured ?? null, slots)

  const assets: AssetOption[] = (assetsResult.data ?? []).map((asset) => ({
    id: asset.id as string,
    fileName: asset.file_name as string,
    altText: asset.alt_text as string | null,
    caption: asset.caption as string | null,
    mimeType: asset.mime_type as string | null,
    widthPx: asset.width_px as number | null,
    heightPx: asset.height_px as number | null,
    assetStatus: asset.asset_status as string | null,
    createdAt: asset.created_at as string | null,
  }))

  return {
    ok: true,
    data: {
      versionId: versionRow.id as string,
      draftId,
      contentRequestId,
      contentRequestTitle: requestResult.data.title as string,
      versionNumber: versionRow.version_number as number,
      versionStatus: versionRow.version_status as string,
      draftStatus: draftRow.draft_status as string,
      title: versionRow.title as string,
      currentLayoutId: selectedLayoutId,
      currentLayoutKey: versionRow.layout_key_snap as string | null,
      layouts,
      slots,
      slotAssetSelections,
      assets,
    },
  }
}
