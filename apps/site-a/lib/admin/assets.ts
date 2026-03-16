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
  siteLabel: string | null
  siteSlug: string | null
  publicUrl: string | null
}

export type FetchAssetLibraryResult =
  | { ok: true; assets: AssetLibraryItem[] }
  | { ok: false; error: string }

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
export async function fetchAssetLibrary(): Promise<FetchAssetLibraryResult> {
  const supabase = makeClient()
  if (!supabase) {
    return { ok: false, error: 'Missing server environment variables.' }
  }

  // Central asset-library query used by /admin/assets.
  const { data: assetRows, error: assetError } = await supabase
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
    .order('created_at', { ascending: false })
    .limit(500)

  if (assetError) {
    return { ok: false, error: `Failed to load assets: ${assetError.message}` }
  }

  const { data: siteRows, error: sitesError } = await supabase
    .from('sites')
    .select('id, slug, name')

  if (sitesError) {
    return { ok: false, error: `Failed to load site metadata: ${sitesError.message}` }
  }

  const sitesById = new Map<string, SiteLookupRow>()
  const sitesBySlug = new Map<string, SiteLookupRow>()
  for (const row of (siteRows ?? []) as SiteLookupRow[]) {
    sitesById.set(row.id, row)
    sitesBySlug.set(row.slug, row)
  }

  const assets: AssetLibraryItem[] = (assetRows ?? []).map((row) => {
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
      siteLabel,
      siteSlug: site?.slug ?? siteSlug,
      publicUrl,
    }
  })

  return { ok: true, assets }
}
