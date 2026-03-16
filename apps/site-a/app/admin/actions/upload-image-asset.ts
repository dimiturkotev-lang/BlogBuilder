'use server'

import { Buffer } from 'node:buffer'
import { createClient } from '@supabase/supabase-js'
import { AdminAuthError, requireAdminSession } from '@/lib/admin/require-admin-session'
import { buildEditorialImageStoragePath, EDITORIAL_IMAGE_BUCKET } from '@/lib/admin/asset-storage'
import { createAssetFromStorageRecord } from '@/lib/admin/assets'

const ALLOWED_MIME_PREFIX = 'image/'
const MAX_FILE_BYTES = 10 * 1024 * 1024

export interface UploadImageAssetInput {
  file: File | null
  altText: string
  caption: string
  siteId: string
}

export interface UploadedImageAssetSummary {
  id: string
  fileName: string
  mimeType: string | null
  fileSizeBytes: number | null
  widthPx: number | null
  heightPx: number | null
  altText: string | null
  caption: string | null
  storageBucket: string
  storagePath: string
  assetStatus: string
  createdAt: string
  publicUrl: string | null
}

export type UploadImageAssetResult =
  | { ok: true; asset: UploadedImageAssetSummary }
  | { ok: false; error: string; phase: 'auth' | 'validation' | 'upload' | 'db' }

function makeClient() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!supabaseUrl || !serviceKey) return null

  return createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  })
}

function asString(value: unknown): string {
  if (typeof value !== 'string') return ''
  return value.trim()
}

async function resolveStorageSiteSlug(params: {
  supabase: ReturnType<typeof makeClient>
  siteId: string | null
}): Promise<string> {
  const { supabase, siteId } = params
  if (!supabase) return 'default-site'

  if (siteId) {
    const { data } = await supabase
      .from('sites')
      .select('slug')
      .eq('id', siteId)
      .single()

    const selectedSlug = typeof data?.slug === 'string' ? data.slug.trim() : ''
    if (selectedSlug) return selectedSlug
  }

  return 'default-site'
}

export async function uploadImageAsset(input: UploadImageAssetInput): Promise<UploadImageAssetResult> {
  let actorId = ''
  try {
    const session = await requireAdminSession()
    actorId = session.actorId
  } catch (error) {
    const message = error instanceof AdminAuthError ? error.message : 'Authentication failed.'
    return { ok: false, error: message, phase: 'auth' }
  }

  try {
    const file = input.file
    if (!file) {
      return { ok: false, error: 'Please choose an image file before uploading.', phase: 'validation' }
    }

    const fileName = asString(file.name)
    if (!fileName) {
      return { ok: false, error: 'Uploaded file is missing a valid file name.', phase: 'validation' }
    }

    if (!file.type || !file.type.startsWith(ALLOWED_MIME_PREFIX)) {
      return { ok: false, error: 'Only image files are supported in this MVP upload flow.', phase: 'validation' }
    }

    if (file.size <= 0) {
      return { ok: false, error: 'Uploaded image is empty.', phase: 'validation' }
    }

    if (file.size > MAX_FILE_BYTES) {
      return { ok: false, error: 'Image exceeds the 10MB upload limit.', phase: 'validation' }
    }

    const supabase = makeClient()
    if (!supabase) {
      return { ok: false, error: 'Missing server environment variables.', phase: 'db' }
    }

    const siteId = asString(input.siteId)
    const storageSiteSlug = await resolveStorageSiteSlug({
      supabase,
      siteId: siteId || null,
    })

    const storagePath = buildEditorialImageStoragePath({
      siteSlug: storageSiteSlug,
      fileName,
    })

    const bytes = Buffer.from(await file.arrayBuffer())

    // Upload happens here: persist the editor-selected image file into Supabase Storage.
    const { data: uploadData, error: uploadError } = await supabase.storage
      .from(EDITORIAL_IMAGE_BUCKET)
      .upload(storagePath, bytes, {
        contentType: file.type,
        upsert: false,
      })

    if (uploadError || !uploadData?.path) {
      return {
        ok: false,
        error: `Image upload failed: ${uploadError?.message ?? 'Unknown storage error.'}`,
        phase: 'upload',
      }
    }

    // Assets row creation happens here using the existing durable server-side asset flow.
    const assetResult = await createAssetFromStorageRecord({
      actorId,
      input: {
        storagePath,
        storageBucket: EDITORIAL_IMAGE_BUCKET,
        fileName,
        mimeType: file.type,
        fileSizeBytes: file.size,
        widthPx: null,
        heightPx: null,
        altText: asString(input.altText) || null,
        caption: asString(input.caption) || null,
        siteId: siteId || null,
        assetType: 'image',
      },
    })

    if (!assetResult.ok) {
      return {
        ok: false,
        error: `Asset record creation failed after upload: ${assetResult.error}`,
        phase: 'db',
      }
    }

    const { data: publicUrlData } = supabase.storage
      .from(assetResult.asset.storage_bucket)
      .getPublicUrl(assetResult.asset.storage_path)

    return {
      ok: true,
      asset: {
        id: assetResult.asset.id,
        fileName: assetResult.asset.file_name,
        mimeType: assetResult.asset.mime_type,
        fileSizeBytes: assetResult.asset.file_size_bytes,
        widthPx: assetResult.asset.width_px,
        heightPx: assetResult.asset.height_px,
        altText: assetResult.asset.alt_text,
        caption: assetResult.asset.caption,
        storageBucket: assetResult.asset.storage_bucket,
        storagePath: assetResult.asset.storage_path,
        assetStatus: assetResult.asset.asset_status,
        createdAt: assetResult.asset.created_at,
        publicUrl: publicUrlData.publicUrl ?? null,
      },
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unexpected upload failure.'
    return {
      ok: false,
      error: `Unexpected error while processing upload: ${message}`,
      phase: 'db',
    }
  }
}
