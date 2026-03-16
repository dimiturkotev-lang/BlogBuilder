'use server'

import { revalidatePath } from 'next/cache'
import { AdminAuthError, requireAdminSession } from '@/lib/admin/require-admin-session'
import { updateAssetMetadata } from '@/lib/admin/assets'

export interface UpdateAssetMetadataInput {
  assetId: string
  fileName: string
  altText: string
  caption: string
  siteId: string
}

export interface UpdatedAssetMetadataSummary {
  id: string
  fileName: string
  altText: string | null
  caption: string | null
  siteLabel: string | null
  siteId: string | null
  updatedAt: string
}

export type UpdateAssetMetadataActionResult =
  | { ok: true; asset: UpdatedAssetMetadataSummary }
  | { ok: false; error: string; phase: 'auth' | 'validation' | 'db' | 'not-found' }

export async function saveAssetMetadata(input: UpdateAssetMetadataInput): Promise<UpdateAssetMetadataActionResult> {
  try {
    await requireAdminSession()
  } catch (error) {
    const message = error instanceof AdminAuthError ? error.message : 'Authentication failed.'
    return { ok: false, error: message, phase: 'auth' }
  }

  const normalizedId = input.assetId.trim()
  if (!normalizedId) {
    return { ok: false, error: 'Missing asset ID.', phase: 'validation' }
  }

  // Persist editable metadata fields to the canonical assets row for this asset.
  const result = await updateAssetMetadata({
    assetId: normalizedId,
    fileName: input.fileName,
    altText: input.altText,
    caption: input.caption,
    siteId: input.siteId,
  })

  if (!result.ok) {
    if (result.reason === 'not-found') return { ok: false, error: result.error, phase: 'not-found' }
    if (result.reason === 'validation') return { ok: false, error: result.error, phase: 'validation' }
    return { ok: false, error: result.error, phase: 'db' }
  }

  revalidatePath('/admin/assets')
  revalidatePath(`/admin/assets/${normalizedId}`)

  return {
    ok: true,
    asset: {
      id: result.asset.id,
      fileName: result.asset.fileName,
      altText: result.asset.altText,
      caption: result.asset.caption,
      siteLabel: result.asset.siteLabel,
      siteId: result.asset.siteId,
      updatedAt: result.asset.updatedAt,
    },
  }
}
