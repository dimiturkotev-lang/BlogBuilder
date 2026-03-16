import 'server-only'

import { createClient } from '@supabase/supabase-js'
import { siteConfig } from '@/lib/site-config'
import { EDITORIAL_IMAGE_BUCKET } from '@/lib/admin/asset-storage'

export interface AssetRowRecord {
  id: string
  asset_type: string
  storage_bucket: string
  storage_path: string
  file_name: string
  mime_type: string | null
  file_size_bytes: number | null
  width_px: number | null
  height_px: number | null
  alt_text: string | null
  caption: string | null
  attribution: string | null
  asset_status: string
  metadata: Record<string, unknown>
  uploaded_by: string | null
  created_at: string
  updated_at: string
}

export interface CreateAssetFromStorageInput {
  storagePath: string
  storageBucket?: string | null
  fileName: string
  mimeType?: string | null
  fileSizeBytes?: number | null
  widthPx?: number | null
  heightPx?: number | null
  altText?: string | null
  caption?: string | null
  attribution?: string | null
  assetType?: 'image' | 'vector' | 'video' | 'document' | 'other'
  siteSlug?: string | null
  siteId?: string | null
  contentRequestId?: string | null
  draftId?: string | null
  metadata?: Record<string, unknown> | null
}

export type CreateAssetFromStorageResult =
  | { ok: true; asset: AssetRowRecord }
  | { ok: false; error: string }

interface SiteContext {
  id: string
  slug: string
}

interface SiteLookupRow {
  id: string
  slug: string
  name: string | null
}

export type AssetLibraryMimeFilter = 'all' | 'images'
export type AssetLibrarySort = 'newest' | 'oldest' | 'file_name'
export type AssetLibraryUsageFilter = 'all' | 'used' | 'unused'

export interface FetchAssetLibraryOptions {
  search?: string | null
  site?: string | null
  mime?: string | null
  sort?: string | null
  usage?: string | null
  limit?: number | null
}

export interface AssetLibraryQueryState {
  search: string
  site: string
  mime: AssetLibraryMimeFilter
  sort: AssetLibrarySort
  usage: AssetLibraryUsageFilter
  limit: number
}

export interface AssetLibrarySiteOption {
  id: string
  slug: string
  label: string
}

export interface AssetLibraryItem {
  id: string
  fileName: string
  assetType: string
  assetStatus: string
  mimeType: string | null
  altText: string | null
  caption: string | null
  attribution: string | null
  storageBucket: string
  storagePath: string
  fileSizeBytes: number | null
  widthPx: number | null
  heightPx: number | null
  createdAt: string
  updatedAt: string
  siteId: string | null
  siteLabel: string | null
  siteSlug: string | null
  publicUrl: string | null
  isUsed: boolean | null
}

export type FetchAssetLibraryResult =
  | {
    ok: true
    assets: AssetLibraryItem[]
    appliedQuery: AssetLibraryQueryState
    siteOptions: AssetLibrarySiteOption[]
  }
  | { ok: false; error: string }

export interface AssetDetailItem {
  id: string
  fileName: string
  assetType: string
  assetStatus: string
  mimeType: string | null
  altText: string | null
  caption: string | null
  attribution: string | null
  storageBucket: string
  storagePath: string
  fileSizeBytes: number | null
  widthPx: number | null
  heightPx: number | null
  createdAt: string
  updatedAt: string
  siteId: string | null
  siteSlug: string | null
  siteLabel: string | null
  publicUrl: string | null
}

export interface BatchEditableAssetItem {
  id: string
  fileName: string
  altText: string | null
  caption: string | null
  siteId: string | null
  siteSlug: string | null
  siteLabel: string | null
  publicUrl: string | null
}

export type FetchAssetsForBatchEditResult =
  | { ok: true; assets: BatchEditableAssetItem[]; missingAssetIds: string[] }
  | { ok: false; error: string }

export type FetchAssetDetailResult =
  | { ok: true; asset: AssetDetailItem }
  | { ok: false; error: string; reason: 'not-found' | 'db' | 'config' }

export interface UpdateAssetMetadataInput {
  assetId: string
  fileName: string | null
  altText: string | null
  caption: string | null
  siteId: string | null
}

export type UpdateAssetMetadataResult =
  | { ok: true; asset: AssetDetailItem }
  | { ok: false; error: string; reason: 'validation' | 'not-found' | 'db' | 'config' }

export interface UpdateAssetStatusInput {
  assetId: string
  assetStatus: string
}

export type UpdateAssetStatusResult =
  | { ok: true; asset: AssetDetailItem }
  | { ok: false; error: string; reason: 'validation' | 'not-found' | 'db' | 'config' }

export interface DeleteAssetRecordInput {
  assetId: string
}

export type DeleteAssetRecordResult =
  | { ok: true; assetId: string }
  | { ok: false; error: string; reason: 'validation' | 'not-found' | 'db' | 'storage' | 'config' }

export interface AssetUsageItem {
  versionId: string
  versionNumber: number
  versionStatus: string
  draftStatus: string | null
  contentRequestId: string
  contentRequestTitle: string
  contentRequestStatus: string
  siteLabel: string | null
  siteTargetStatus: string | null
  layoutId: string | null
  layoutName: string | null
  layoutKey: string | null
  slotKey: string
  slotName: string | null
  assignedAt: string
}

export type FetchAssetUsageResult =
  | { ok: true; usage: AssetUsageItem[] }
  | { ok: false; error: string; reason: 'validation' | 'db' | 'config' }

function asPositiveInt(value: number | null | undefined): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null
  const next = Math.round(value)
  return next > 0 ? next : null
}

function asNonNegativeInt(value: number | null | undefined): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null
  const next = Math.round(value)
  return next >= 0 ? next : null
}

function asObject(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  return value as Record<string, unknown>
}

function siteSlugFromMetadata(metadata: unknown): string | null {
  const obj = asObject(metadata)
  if (!obj) return null
  const slug = typeof obj.site_slug === 'string' ? obj.site_slug.trim() : ''
  return slug || null
}

function siteIdFromMetadata(metadata: unknown): string | null {
  const obj = asObject(metadata)
  if (!obj) return null
  const id = typeof obj.site_id === 'string' ? obj.site_id.trim() : ''
  return id || null
}

function toSiteMaps(siteRows: SiteLookupRow[]): {
  byId: Map<string, SiteLookupRow>
  bySlug: Map<string, SiteLookupRow>
} {
  const byId = new Map<string, SiteLookupRow>()
  const bySlug = new Map<string, SiteLookupRow>()
  for (const row of siteRows) {
    byId.set(row.id, row)
    bySlug.set(row.slug, row)
  }
  return { byId, bySlug }
}

function mapAssetDetailRow(params: {
  row: Record<string, unknown>
  sitesById: Map<string, SiteLookupRow>
  sitesBySlug: Map<string, SiteLookupRow>
  supabase: NonNullable<ReturnType<typeof makeClient>>
}): AssetDetailItem {
  const { row, sitesById, sitesBySlug, supabase } = params
  const metadata = (row.metadata as Record<string, unknown> | null) ?? null

  const metadataSiteId = siteIdFromMetadata(metadata)
  const metadataSiteSlug = siteSlugFromMetadata(metadata)
  const siteById = metadataSiteId ? sitesById.get(metadataSiteId) ?? null : null
  const siteBySlug = metadataSiteSlug ? sitesBySlug.get(metadataSiteSlug) ?? null : null
  const site = siteById ?? siteBySlug

  const publicUrl =
    row.storage_bucket && row.storage_path
      ? (supabase.storage.from(row.storage_bucket as string).getPublicUrl(row.storage_path as string).data.publicUrl ?? null)
      : null

  return {
    id: row.id as string,
    fileName: row.file_name as string,
    assetType: row.asset_type as string,
    assetStatus: row.asset_status as string,
    mimeType: row.mime_type as string | null,
    altText: row.alt_text as string | null,
    caption: row.caption as string | null,
    attribution: row.attribution as string | null,
    storageBucket: row.storage_bucket as string,
    storagePath: row.storage_path as string,
    fileSizeBytes: row.file_size_bytes as number | null,
    widthPx: row.width_px as number | null,
    heightPx: row.height_px as number | null,
    createdAt: row.created_at as string,
    updatedAt: row.updated_at as string,
    siteId: site?.id ?? metadataSiteId,
    siteSlug: site?.slug ?? metadataSiteSlug,
    siteLabel: site?.name ?? site?.slug ?? metadataSiteSlug ?? metadataSiteId,
    publicUrl,
  }
}

function cleanOptionalText(value: string | null): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  return trimmed.length > 0 ? trimmed : null
}

function normalizeBlockRoot(bodyStructured: unknown): unknown[] {
  if (Array.isArray(bodyStructured)) return bodyStructured
  const root = asObject(bodyStructured)
  if (!root) return []
  if (Array.isArray(root.blocks)) return root.blocks
  if (Array.isArray(root.sections)) return root.sections
  return []
}

function extractAssignedAssetIds(bodyStructured: unknown): string[] {
  const blocks = normalizeBlockRoot(bodyStructured)
  const ids = new Set<string>()

  for (const raw of blocks) {
    const block = asObject(raw)
    if (!block || block.type !== 'image') continue

    const data = asObject(block.data)
    if (!data) continue

    const assignedAssetId = typeof data.asset_id === 'string' ? data.asset_id.trim() : ''
    if (assignedAssetId) ids.add(assignedAssetId)
  }

  return Array.from(ids)
}

function normalizeAssetLibrarySort(value: string | null | undefined): AssetLibrarySort {
  if (value === 'oldest') return 'oldest'
  if (value === 'file_name') return 'file_name'
  return 'newest'
}

function normalizeAssetLibraryMime(value: string | null | undefined): AssetLibraryMimeFilter {
  if (value === 'images') return 'images'
  return 'all'
}

function normalizeAssetLibraryUsage(value: string | null | undefined): AssetLibraryUsageFilter {
  if (value === 'used') return 'used'
  if (value === 'unused') return 'unused'
  return 'all'
}

function normalizeAssetLibraryLimit(value: number | null | undefined): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 500
  const rounded = Math.round(value)
  if (rounded < 50) return 50
  if (rounded > 1000) return 1000
  return rounded
}

function buildAssetLibraryQueryState(options?: FetchAssetLibraryOptions): AssetLibraryQueryState {
  const search = typeof options?.search === 'string' ? options.search.trim() : ''
  const site = typeof options?.site === 'string' ? options.site.trim() : ''

  return {
    search,
    site,
    mime: normalizeAssetLibraryMime(options?.mime),
    sort: normalizeAssetLibrarySort(options?.sort),
    usage: normalizeAssetLibraryUsage(options?.usage),
    limit: normalizeAssetLibraryLimit(options?.limit ?? null),
  }
}

async function collectUsedAssetIds(params: {
  supabase: NonNullable<ReturnType<typeof makeClient>>
  candidateAssetIds: string[]
}): Promise<Set<string>> {
  const candidateSet = new Set<string>(params.candidateAssetIds)
  if (candidateSet.size === 0) return new Set<string>()

  // Current usage contract: parse image blocks in article_versions.body_structured.
  const { data, error } = await params.supabase
    .from('article_versions')
    .select('body_structured')
    .order('created_at', { ascending: false })
    .limit(1000)

  if (error) {
    return new Set<string>()
  }

  const used = new Set<string>()
  for (const row of data ?? []) {
    for (const assetId of extractAssignedAssetIds((row as { body_structured: unknown }).body_structured)) {
      if (!candidateSet.has(assetId)) continue
      used.add(assetId)
    }

    if (used.size === candidateSet.size) break
  }

  return used
}

function extractAssetUsageSlotKeys(bodyStructured: unknown, assetId: string): string[] {
  const blocks = normalizeBlockRoot(bodyStructured)
  const slotKeys = new Set<string>()

  for (const raw of blocks) {
    const block = asObject(raw)
    if (!block) continue
    if (block.type !== 'image') continue

    const data = asObject(block.data)
    if (!data) continue

    const assignedAssetId = typeof data.asset_id === 'string' ? data.asset_id.trim() : ''
    if (!assignedAssetId || assignedAssetId !== assetId) continue

    const slotKey = typeof block.slot === 'string' ? block.slot.trim() : ''
    if (!slotKey) continue

    slotKeys.add(slotKey)
  }

  return Array.from(slotKeys)
}

function makeClient() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!supabaseUrl || !serviceKey) return null

  return createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  })
}

async function resolveSiteContext(
  supabase: ReturnType<typeof makeClient>,
  input: CreateAssetFromStorageInput,
): Promise<SiteContext | null> {
  if (!supabase) return null

  if (input.siteId) {
    const { data } = await supabase
      .from('sites')
      .select('id, slug')
      .eq('id', input.siteId)
      .single()

    if (data) {
      return { id: data.id as string, slug: data.slug as string }
    }
  }

  if (input.siteSlug) {
    const { data } = await supabase
      .from('sites')
      .select('id, slug')
      .eq('slug', input.siteSlug)
      .single()

    if (data) {
      return { id: data.id as string, slug: data.slug as string }
    }
  }

  const { data } = await supabase
    .from('sites')
    .select('id, slug')
    .eq('domain', siteConfig.domain)
    .single()

  if (!data) return null
  return { id: data.id as string, slug: data.slug as string }
}

/**
 * Converts an uploaded storage object reference into an assets-table payload.
 * The later upload UI should call createAssetFromStorageRecord after upload.
 */
export function mapStorageObjectToAssetInsert(params: {
  input: CreateAssetFromStorageInput
  actorId: string
  site: SiteContext
}): Record<string, unknown> {
  const { input, actorId, site } = params

  const metadata: Record<string, unknown> = {
    site_id: site.id,
    site_slug: site.slug,
    ...(input.contentRequestId ? { content_request_id: input.contentRequestId } : {}),
    ...(input.draftId ? { draft_id: input.draftId } : {}),
    ...(input.metadata ?? {}),
  }

  return {
    asset_type: input.assetType ?? 'image',
    storage_bucket: input.storageBucket ?? EDITORIAL_IMAGE_BUCKET,
    storage_path: input.storagePath,
    file_name: input.fileName,
    mime_type: input.mimeType ?? null,
    file_size_bytes: asNonNegativeInt(input.fileSizeBytes),
    width_px: asPositiveInt(input.widthPx),
    height_px: asPositiveInt(input.heightPx),
    alt_text: input.altText ?? null,
    caption: input.caption ?? null,
    attribution: input.attribution ?? null,
    asset_status: 'active',
    metadata,
    uploaded_by: actorId,
    updated_at: new Date().toISOString(),
  }
}

/**
 * Durable insert/update path for uploaded assets.
 * Uses (storage_bucket, storage_path) conflict to avoid duplicate rows.
 */
export async function createAssetFromStorageRecord(params: {
  actorId: string
  input: CreateAssetFromStorageInput
}): Promise<CreateAssetFromStorageResult> {
  const storagePath = params.input.storagePath?.trim()
  const fileName = params.input.fileName?.trim()

  if (!storagePath) return { ok: false, error: 'Missing storage path.' }
  if (!fileName) return { ok: false, error: 'Missing file name.' }

  const supabase = makeClient()
  if (!supabase) {
    return { ok: false, error: 'Missing server environment variables.' }
  }

  const site = await resolveSiteContext(supabase, params.input)
  if (!site) {
    return { ok: false, error: 'Unable to resolve site ownership for uploaded asset.' }
  }

  const mapped = mapStorageObjectToAssetInsert({
    input: { ...params.input, storagePath, fileName },
    actorId: params.actorId,
    site,
  })

  const { data, error } = await supabase
    .from('assets')
    .upsert(mapped, { onConflict: 'storage_bucket,storage_path' })
    .select(`
      id,
      asset_type,
      storage_bucket,
      storage_path,
      file_name,
      mime_type,
      file_size_bytes,
      width_px,
      height_px,
      alt_text,
      caption,
      attribution,
      asset_status,
      metadata,
      uploaded_by,
      created_at,
      updated_at
    `)
    .single()

  if (error || !data) {
    return {
      ok: false,
      error: `Failed to persist uploaded asset metadata: ${error?.message ?? 'Unknown error.'}`,
    }
  }

  return {
    ok: true,
    asset: {
      id: data.id as string,
      asset_type: data.asset_type as string,
      storage_bucket: data.storage_bucket as string,
      storage_path: data.storage_path as string,
      file_name: data.file_name as string,
      mime_type: data.mime_type as string | null,
      file_size_bytes: data.file_size_bytes as number | null,
      width_px: data.width_px as number | null,
      height_px: data.height_px as number | null,
      alt_text: data.alt_text as string | null,
      caption: data.caption as string | null,
      attribution: data.attribution as string | null,
      asset_status: data.asset_status as string,
      metadata: (data.metadata as Record<string, unknown> | null) ?? {},
      uploaded_by: data.uploaded_by as string | null,
      created_at: data.created_at as string,
      updated_at: data.updated_at as string,
    },
  }
}

/**
 * Read-side helper for the central admin asset library page.
 * Queries the assets table once, then enriches rows with site labels and public URLs.
 */
export async function fetchAssetLibrary(options?: FetchAssetLibraryOptions): Promise<FetchAssetLibraryResult> {
  const supabase = makeClient()
  if (!supabase) {
    return { ok: false, error: 'Missing server environment variables.' }
  }

  const queryState = buildAssetLibraryQueryState(options)

  // Search/filter query logic for /admin/assets lives in this fetch helper.
  // Searchable contract in Phase 7: file_name, alt_text, caption.
  let assetsQuery = supabase
    .from('assets')
    .select(`
      id,
      asset_type,
      asset_status,
      file_name,
      mime_type,
      alt_text,
      caption,
      attribution,
      storage_bucket,
      storage_path,
      file_size_bytes,
      width_px,
      height_px,
      metadata,
      created_at,
      updated_at
    `)

  if (queryState.search) {
    const searchValue = `%${queryState.search}%`
    assetsQuery = assetsQuery.or(
      [
        `file_name.ilike.${searchValue}`,
        `alt_text.ilike.${searchValue}`,
        `caption.ilike.${searchValue}`,
      ].join(','),
    )
  }

  if (queryState.mime === 'images') {
    assetsQuery = assetsQuery.or('mime_type.ilike.image/%,asset_type.eq.image')
  }

  if (queryState.sort === 'oldest') {
    assetsQuery = assetsQuery.order('created_at', { ascending: true })
  } else if (queryState.sort === 'file_name') {
    assetsQuery = assetsQuery
      .order('file_name', { ascending: true })
      .order('created_at', { ascending: false })
  } else {
    assetsQuery = assetsQuery.order('created_at', { ascending: false })
  }

  const { data: assetRows, error: assetError } = await assetsQuery.limit(queryState.limit)

  if (assetError) {
    return { ok: false, error: `Failed to load assets: ${assetError.message}` }
  }

  const { data: siteRows, error: sitesError } = await supabase
    .from('sites')
    .select('id, slug, name')
    .order('name', { ascending: true })

  if (sitesError) {
    return { ok: false, error: `Failed to load site metadata: ${sitesError.message}` }
  }

  const sitesById = new Map<string, SiteLookupRow>()
  const sitesBySlug = new Map<string, SiteLookupRow>()
  const siteOptions: AssetLibrarySiteOption[] = []
  for (const row of (siteRows ?? []) as SiteLookupRow[]) {
    sitesById.set(row.id, row)
    sitesBySlug.set(row.slug, row)
    siteOptions.push({
      id: row.id,
      slug: row.slug,
      label: row.name ?? row.slug,
    })
  }

  const allAssets: AssetLibraryItem[] = (assetRows ?? []).map((row) => {
    const metadata = row.metadata as Record<string, unknown> | null
    const siteId = siteIdFromMetadata(metadata)
    const siteSlug = siteSlugFromMetadata(metadata)

    const siteById = siteId ? sitesById.get(siteId) ?? null : null
    const siteBySlug = siteSlug ? sitesBySlug.get(siteSlug) ?? null : null
    const site = siteById ?? siteBySlug

    const siteLabel = site?.name ?? site?.slug ?? siteSlug ?? siteId ?? null

    const publicUrl =
      row.storage_bucket && row.storage_path
        ? (supabase.storage.from(row.storage_bucket as string).getPublicUrl(row.storage_path as string).data.publicUrl ?? null)
        : null

    return {
      id: row.id as string,
      fileName: row.file_name as string,
      assetType: row.asset_type as string,
      assetStatus: row.asset_status as string,
      mimeType: row.mime_type as string | null,
      altText: row.alt_text as string | null,
      caption: row.caption as string | null,
      attribution: row.attribution as string | null,
      storageBucket: row.storage_bucket as string,
      storagePath: row.storage_path as string,
      fileSizeBytes: row.file_size_bytes as number | null,
      widthPx: row.width_px as number | null,
      heightPx: row.height_px as number | null,
      createdAt: row.created_at as string,
      updatedAt: row.updated_at as string,
      siteId: site?.id ?? siteId,
      siteLabel,
      siteSlug: site?.slug ?? siteSlug,
      publicUrl,
      isUsed: null,
    }
  })

  const siteFilter = queryState.site
  let assets = allAssets
  if (siteFilter) {
    assets = allAssets.filter((asset) => {
      if (!asset.siteSlug && !asset.siteId) return false
      return siteFilter === asset.siteSlug || siteFilter === asset.siteId
    })
  }

  if (queryState.usage !== 'all' && assets.length > 0) {
    const usedAssetIds = await collectUsedAssetIds({
      supabase,
      candidateAssetIds: assets.map((asset) => asset.id),
    })

    assets = assets
      .map((asset) => ({
        ...asset,
        isUsed: usedAssetIds.has(asset.id),
      }))
      .filter((asset) => (queryState.usage === 'used' ? asset.isUsed : !asset.isUsed))
  }

  return {
    ok: true,
    assets,
    appliedQuery: queryState,
    siteOptions,
  }
}

/**
 * Read-side helper for /admin/assets/[id].
 * Loads one assets row plus site lookup context for an editable detail view.
 */
export async function fetchAssetDetail(assetId: string): Promise<FetchAssetDetailResult> {
  const normalizedId = assetId.trim()
  if (!normalizedId) return { ok: false, error: 'Missing asset ID.', reason: 'not-found' }

  const supabase = makeClient()
  if (!supabase) {
    return { ok: false, error: 'Missing server environment variables.', reason: 'config' }
  }

  const [{ data: assetRow, error: assetError }, { data: siteRows, error: sitesError }] = await Promise.all([
    supabase
      .from('assets')
      .select(`
        id,
        asset_type,
        asset_status,
        file_name,
        mime_type,
        alt_text,
        caption,
        attribution,
        storage_bucket,
        storage_path,
        file_size_bytes,
        width_px,
        height_px,
        metadata,
        created_at,
        updated_at
      `)
      .eq('id', normalizedId)
      .single(),
    supabase.from('sites').select('id, slug, name'),
  ])

  if (assetError) {
    const isMissing = assetError.code === 'PGRST116'
    return {
      ok: false,
      error: isMissing ? 'Asset not found.' : `Failed to load asset: ${assetError.message}`,
      reason: isMissing ? 'not-found' : 'db',
    }
  }

  if (!assetRow) {
    return { ok: false, error: 'Asset not found.', reason: 'not-found' }
  }

  if (sitesError) {
    return { ok: false, error: `Failed to load site metadata: ${sitesError.message}`, reason: 'db' }
  }

  const { byId, bySlug } = toSiteMaps((siteRows ?? []) as SiteLookupRow[])

  return {
    ok: true,
    asset: mapAssetDetailRow({
      row: assetRow as Record<string, unknown>,
      sitesById: byId,
      sitesBySlug: bySlug,
      supabase,
    }),
  }
}

/**
 * Read-side helper for /admin/assets/batch-edit.
 * Loads multiple editable asset rows by ID while preserving request order.
 */
export async function fetchAssetsForBatchEdit(assetIds: string[]): Promise<FetchAssetsForBatchEditResult> {
  const normalizedIds = Array.from(
    new Set(assetIds.map((value) => value.trim()).filter((value) => value.length > 0)),
  )

  if (normalizedIds.length === 0) {
    return { ok: true, assets: [], missingAssetIds: [] }
  }

  const supabase = makeClient()
  if (!supabase) {
    return { ok: false, error: 'Missing server environment variables.' }
  }

  const [{ data: assetRows, error: assetError }, { data: siteRows, error: sitesError }] = await Promise.all([
    supabase
      .from('assets')
      .select(`
        id,
        asset_type,
        asset_status,
        file_name,
        mime_type,
        alt_text,
        caption,
        attribution,
        storage_bucket,
        storage_path,
        file_size_bytes,
        width_px,
        height_px,
        metadata,
        created_at,
        updated_at
      `)
      .in('id', normalizedIds),
    supabase.from('sites').select('id, slug, name'),
  ])

  if (assetError) {
    return { ok: false, error: `Failed to load selected assets: ${assetError.message}` }
  }

  if (sitesError) {
    return { ok: false, error: `Failed to load site metadata: ${sitesError.message}` }
  }

  const { byId, bySlug } = toSiteMaps((siteRows ?? []) as SiteLookupRow[])

  const mappedById = new Map<string, BatchEditableAssetItem>()
  for (const row of assetRows ?? []) {
    const asset = mapAssetDetailRow({
      row: row as Record<string, unknown>,
      sitesById: byId,
      sitesBySlug: bySlug,
      supabase,
    })

    mappedById.set(asset.id, {
      id: asset.id,
      fileName: asset.fileName,
      altText: asset.altText,
      caption: asset.caption,
      siteId: asset.siteId,
      siteSlug: asset.siteSlug,
      siteLabel: asset.siteLabel,
      publicUrl: asset.publicUrl,
    })
  }

  const assets = normalizedIds
    .map((assetId) => mappedById.get(assetId) ?? null)
    .filter((asset): asset is BatchEditableAssetItem => asset !== null)

  const missingAssetIds = normalizedIds.filter((assetId) => !mappedById.has(assetId))

  return { ok: true, assets, missingAssetIds }
}

/**
 * Writes editable MVP metadata fields on an existing assets row.
 */
export async function updateAssetMetadata(input: UpdateAssetMetadataInput): Promise<UpdateAssetMetadataResult> {
  const normalizedAssetId = input.assetId.trim()
  if (!normalizedAssetId) {
    return { ok: false, error: 'Missing asset ID.', reason: 'validation' }
  }

  const supabase = makeClient()
  if (!supabase) {
    return { ok: false, error: 'Missing server environment variables.', reason: 'config' }
  }

  const [{ data: existingRow, error: existingError }, { data: siteRows, error: sitesError }] = await Promise.all([
    supabase
      .from('assets')
      .select(`
        id,
        asset_type,
        asset_status,
        file_name,
        mime_type,
        alt_text,
        caption,
        attribution,
        storage_bucket,
        storage_path,
        file_size_bytes,
        width_px,
        height_px,
        metadata,
        created_at,
        updated_at
      `)
      .eq('id', normalizedAssetId)
      .single(),
    supabase.from('sites').select('id, slug, name'),
  ])

  if (existingError) {
    const isMissing = existingError.code === 'PGRST116'
    return {
      ok: false,
      error: isMissing ? 'Asset not found.' : `Failed to load asset for update: ${existingError.message}`,
      reason: isMissing ? 'not-found' : 'db',
    }
  }

  if (!existingRow) {
    return { ok: false, error: 'Asset not found.', reason: 'not-found' }
  }

  if (sitesError) {
    return { ok: false, error: `Failed to load site metadata: ${sitesError.message}`, reason: 'db' }
  }

  const sites = (siteRows ?? []) as SiteLookupRow[]
  const { byId, bySlug } = toSiteMaps(sites)

  const nextSiteId = cleanOptionalText(input.siteId)
  const selectedSite = nextSiteId ? byId.get(nextSiteId) ?? null : null
  if (nextSiteId && !selectedSite) {
    return { ok: false, error: 'Selected site association is invalid.', reason: 'validation' }
  }

  const metadata = {
    ...(asObject(existingRow.metadata) ?? {}),
  }
  if (selectedSite) {
    metadata.site_id = selectedSite.id
    metadata.site_slug = selectedSite.slug
  } else {
    delete metadata.site_id
    delete metadata.site_slug
  }

  // Persist editable metadata fields in the canonical assets row.
  const { data: updatedRow, error: updateError } = await supabase
    .from('assets')
    .update({
      file_name: cleanOptionalText(input.fileName) ?? (existingRow.file_name as string),
      alt_text: cleanOptionalText(input.altText),
      caption: cleanOptionalText(input.caption),
      metadata,
      updated_at: new Date().toISOString(),
    })
    .eq('id', normalizedAssetId)
    .select(`
      id,
      asset_type,
      asset_status,
      file_name,
      mime_type,
      alt_text,
      caption,
      attribution,
      storage_bucket,
      storage_path,
      file_size_bytes,
      width_px,
      height_px,
      metadata,
      created_at,
      updated_at
    `)
    .single()

  if (updateError || !updatedRow) {
    return {
      ok: false,
      error: `Failed to save asset metadata: ${updateError?.message ?? 'Unknown error.'}`,
      reason: 'db',
    }
  }

  return {
    ok: true,
    asset: mapAssetDetailRow({
      row: updatedRow as Record<string, unknown>,
      sitesById: byId,
      sitesBySlug: bySlug,
      supabase,
    }),
  }
}

/**
 * Updates the status for an existing asset row (for archive and future restore workflows).
 */
export async function updateAssetStatus(input: UpdateAssetStatusInput): Promise<UpdateAssetStatusResult> {
  const normalizedAssetId = input.assetId.trim()
  if (!normalizedAssetId) {
    return { ok: false, error: 'Missing asset ID.', reason: 'validation' }
  }

  const nextStatus = input.assetStatus.trim()
  if (!nextStatus) {
    return { ok: false, error: 'Missing target asset status.', reason: 'validation' }
  }

  const supabase = makeClient()
  if (!supabase) {
    return { ok: false, error: 'Missing server environment variables.', reason: 'config' }
  }

  const { data: updatedIdRow, error: updateError } = await supabase
    .from('assets')
    .update({
      asset_status: nextStatus,
      updated_at: new Date().toISOString(),
    })
    .eq('id', normalizedAssetId)
    .select('id')
    .single()

  if (updateError) {
    const isMissing = updateError.code === 'PGRST116'
    return {
      ok: false,
      error: isMissing ? 'Asset not found.' : `Failed to update asset status: ${updateError.message}`,
      reason: isMissing ? 'not-found' : 'db',
    }
  }

  if (!updatedIdRow?.id) {
    return { ok: false, error: 'Asset not found.', reason: 'not-found' }
  }

  return fetchAssetDetail(normalizedAssetId)
}

/**
 * Removes an unused asset by deleting its storage object first, then deleting the assets row.
 */
export async function deleteAssetRecord(input: DeleteAssetRecordInput): Promise<DeleteAssetRecordResult> {
  const normalizedAssetId = input.assetId.trim()
  if (!normalizedAssetId) {
    return { ok: false, error: 'Missing asset ID.', reason: 'validation' }
  }

  const supabase = makeClient()
  if (!supabase) {
    return { ok: false, error: 'Missing server environment variables.', reason: 'config' }
  }

  const { data: assetRow, error: fetchError } = await supabase
    .from('assets')
    .select('id, storage_bucket, storage_path')
    .eq('id', normalizedAssetId)
    .single()

  if (fetchError) {
    const isMissing = fetchError.code === 'PGRST116'
    return {
      ok: false,
      error: isMissing ? 'Asset not found.' : `Failed to load asset for delete: ${fetchError.message}`,
      reason: isMissing ? 'not-found' : 'db',
    }
  }

  if (!assetRow) {
    return { ok: false, error: 'Asset not found.', reason: 'not-found' }
  }

  const storageBucket = (assetRow.storage_bucket as string | null) ?? ''
  const storagePath = (assetRow.storage_path as string | null) ?? ''
  if (!storageBucket || !storagePath) {
    return { ok: false, error: 'Asset storage path is missing.', reason: 'validation' }
  }

  const { error: storageError } = await supabase.storage.from(storageBucket).remove([storagePath])
  if (storageError) {
    return {
      ok: false,
      error: `Failed to remove storage object: ${storageError.message}`,
      reason: 'storage',
    }
  }

  const { data: deletedRow, error: deleteError } = await supabase
    .from('assets')
    .delete()
    .eq('id', normalizedAssetId)
    .select('id')
    .single()

  if (deleteError) {
    const isMissing = deleteError.code === 'PGRST116'
    return {
      ok: false,
      error: isMissing ? 'Asset not found.' : `Failed to delete asset row: ${deleteError.message}`,
      reason: isMissing ? 'not-found' : 'db',
    }
  }

  if (!deletedRow?.id) {
    return { ok: false, error: 'Asset not found.', reason: 'not-found' }
  }

  return { ok: true, assetId: deletedRow.id as string }
}

/**
 * Read-side helper for /admin/assets/[id] usage visibility.
 * Source of truth: asset assignments are read from article_versions.body_structured
 * image blocks where block.data.asset_id references the asset ID.
 */
export async function fetchAssetUsage(assetId: string): Promise<FetchAssetUsageResult> {
  const normalizedAssetId = assetId.trim()
  if (!normalizedAssetId) {
    return { ok: false, error: 'Missing asset ID.', reason: 'validation' }
  }

  const supabase = makeClient()
  if (!supabase) {
    return { ok: false, error: 'Missing server environment variables.', reason: 'config' }
  }

  // Usage query starts here: load versions with body_structured for slot-asset parsing.
  const { data: versionRows, error: versionError } = await supabase
    .from('article_versions')
    .select(`
      id,
      article_draft_id,
      version_number,
      version_status,
      title,
      body_structured,
      layout_id,
      layout_key_snap,
      created_at
    `)
    .order('created_at', { ascending: false })
    .limit(1000)

  if (versionError) {
    return { ok: false, error: `Failed to load version usage data: ${versionError.message}`, reason: 'db' }
  }

  const usageCandidates = (versionRows ?? [])
    .map((row) => ({
      versionId: row.id as string,
      draftId: row.article_draft_id as string,
      versionNumber: row.version_number as number,
      versionStatus: row.version_status as string,
      layoutId: row.layout_id as string | null,
      layoutKeySnap: row.layout_key_snap as string | null,
      assignedAt: row.created_at as string,
      slotKeys: extractAssetUsageSlotKeys(row.body_structured, normalizedAssetId),
    }))
    .filter((row) => row.slotKeys.length > 0)

  if (usageCandidates.length === 0) {
    return { ok: true, usage: [] }
  }

  const draftIds = Array.from(new Set(usageCandidates.map((row) => row.draftId)))
  const layoutIds = Array.from(new Set(usageCandidates.map((row) => row.layoutId).filter((id): id is string => Boolean(id))))

  const [{ data: draftRows, error: draftError }, { data: layoutRows, error: layoutError }] = await Promise.all([
    supabase
      .from('article_drafts')
      .select('id, content_request_id, draft_status')
      .in('id', draftIds),
    layoutIds.length > 0
      ? supabase.from('layouts').select('id, name, layout_key').in('id', layoutIds)
      : Promise.resolve({ data: [], error: null }),
  ])

  if (draftError) {
    return { ok: false, error: `Failed to load draft usage context: ${draftError.message}`, reason: 'db' }
  }

  if (layoutError) {
    return { ok: false, error: `Failed to load layout usage context: ${layoutError.message}`, reason: 'db' }
  }

  const draftsById = new Map<string, { contentRequestId: string; draftStatus: string | null }>()
  const contentRequestIds = new Set<string>()
  for (const row of draftRows ?? []) {
    const contentRequestId = row.content_request_id as string
    draftsById.set(row.id as string, {
      contentRequestId,
      draftStatus: row.draft_status as string | null,
    })
    contentRequestIds.add(contentRequestId)
  }

  const contentRequestIdList = Array.from(contentRequestIds)

  const [requestsResult, targetsResult, slotsResult] = await Promise.all([
    supabase
      .from('content_requests')
      .select('id, title, status')
      .in('id', contentRequestIdList),
    supabase
      .from('content_request_targets')
      .select('content_request_id, target_status, sites ( name, slug )')
      .in('content_request_id', contentRequestIdList),
    layoutIds.length > 0
      ? supabase
        .from('layout_slots')
        .select('layout_id, slot_key, slot_name')
        .in('layout_id', layoutIds)
      : Promise.resolve({ data: [], error: null }),
  ])

  if (requestsResult.error) {
    return { ok: false, error: `Failed to load request usage context: ${requestsResult.error.message}`, reason: 'db' }
  }

  if (targetsResult.error) {
    return { ok: false, error: `Failed to load request target context: ${targetsResult.error.message}`, reason: 'db' }
  }

  if (slotsResult.error) {
    return { ok: false, error: `Failed to load slot usage context: ${slotsResult.error.message}`, reason: 'db' }
  }

  const requestsById = new Map<string, { title: string; status: string }>()
  for (const row of requestsResult.data ?? []) {
    requestsById.set(row.id as string, {
      title: row.title as string,
      status: row.status as string,
    })
  }

  const siteByContentRequestId = new Map<string, { siteLabel: string | null; targetStatus: string | null }>()
  for (const row of targetsResult.data ?? []) {
    const contentRequestId = row.content_request_id as string
    if (siteByContentRequestId.has(contentRequestId)) continue

    const site = asObject(row.sites)
    const siteLabel =
      (typeof site?.name === 'string' && site.name.trim()) ||
      (typeof site?.slug === 'string' && site.slug.trim()) ||
      null

    siteByContentRequestId.set(contentRequestId, {
      siteLabel,
      targetStatus: (row.target_status as string | null) ?? null,
    })
  }

  const layoutsById = new Map<string, { name: string | null; layoutKey: string | null }>()
  for (const row of layoutRows ?? []) {
    layoutsById.set(row.id as string, {
      name: row.name as string | null,
      layoutKey: row.layout_key as string | null,
    })
  }

  const slotNameByLayoutSlot = new Map<string, string>()
  for (const row of slotsResult.data ?? []) {
    const layoutId = row.layout_id as string
    const slotKey = row.slot_key as string
    const slotName = row.slot_name as string
    slotNameByLayoutSlot.set(`${layoutId}::${slotKey}`, slotName)
  }

  const usage: AssetUsageItem[] = []

  for (const candidate of usageCandidates) {
    const draft = draftsById.get(candidate.draftId)
    if (!draft) continue

    const request = requestsById.get(draft.contentRequestId)
    if (!request) continue

    const site = siteByContentRequestId.get(draft.contentRequestId) ?? null
    const layout = candidate.layoutId ? layoutsById.get(candidate.layoutId) ?? null : null

    for (const slotKey of candidate.slotKeys) {
      const slotName =
        candidate.layoutId
          ? slotNameByLayoutSlot.get(`${candidate.layoutId}::${slotKey}`) ?? null
          : null

      usage.push({
        versionId: candidate.versionId,
        versionNumber: candidate.versionNumber,
        versionStatus: candidate.versionStatus,
        draftStatus: draft.draftStatus,
        contentRequestId: draft.contentRequestId,
        contentRequestTitle: request.title,
        contentRequestStatus: request.status,
        siteLabel: site?.siteLabel ?? null,
        siteTargetStatus: site?.targetStatus ?? null,
        layoutId: candidate.layoutId,
        layoutName: layout?.name ?? null,
        layoutKey: layout?.layoutKey ?? candidate.layoutKeySnap,
        slotKey,
        slotName,
        assignedAt: candidate.assignedAt,
      })
    }
  }

  usage.sort((a, b) => {
    if (a.assignedAt !== b.assignedAt) return a.assignedAt < b.assignedAt ? 1 : -1
    if (a.contentRequestTitle !== b.contentRequestTitle) return a.contentRequestTitle.localeCompare(b.contentRequestTitle)
    return a.slotKey.localeCompare(b.slotKey)
  })

  return { ok: true, usage }
}
