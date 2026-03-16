'use server'

import { revalidatePath } from 'next/cache'
import { AdminAuthError, requireAdminSession } from '@/lib/admin/require-admin-session'
import { updateAssetMetadata } from '@/lib/admin/assets'

export interface BatchUpdateAssetMetadataInput {
  assetId: string
  fileName: string
  altText: string
  caption: string
  siteId: string
}

export type BatchUpdateAssetMetadataItemResult =
  | {
    ok: true
    assetId: string
    fileName: string
    altText: string | null
    caption: string | null
    siteId: string | null
    siteLabel: string | null
    updatedAt: string
  }
  | {
    ok: false
    assetId: string
    error: string
    phase: 'validation' | 'db' | 'not-found'
  }

export type BatchUpdateAssetMetadataResult =
  | {
    ok: true
    total: number
    successCount: number
    failedCount: number
    results: BatchUpdateAssetMetadataItemResult[]
  }
  | { ok: false; error: string; phase: 'auth' | 'validation' }

function normalizeRows(rows: BatchUpdateAssetMetadataInput[]): BatchUpdateAssetMetadataInput[] {
  return rows
    .map((row) => ({
      assetId: row.assetId?.trim() ?? '',
      fileName: row.fileName ?? '',
      altText: row.altText ?? '',
      caption: row.caption ?? '',
      siteId: row.siteId ?? '',
    }))
    .filter((row) => row.assetId.length > 0)
}

export async function saveBatchAssetMetadata(input: {
  assets: BatchUpdateAssetMetadataInput[]
}): Promise<BatchUpdateAssetMetadataResult> {
  try {
    await requireAdminSession()
  } catch (error) {
    const message = error instanceof AdminAuthError ? error.message : 'Authentication failed.'
    return { ok: false, error: message, phase: 'auth' }
  }

  const rows = normalizeRows(input.assets)
  if (rows.length === 0) {
    return { ok: false, error: 'No assets selected for batch metadata update.', phase: 'validation' }
  }

  const results: BatchUpdateAssetMetadataItemResult[] = []

  for (const row of rows) {
    // Reuse the existing single-asset metadata persistence flow for each selected asset.
    const updateResult = await updateAssetMetadata({
      assetId: row.assetId,
      fileName: row.fileName,
      altText: row.altText,
      caption: row.caption,
      siteId: row.siteId,
    })

    if (!updateResult.ok) {
      results.push({
        ok: false,
        assetId: row.assetId,
        error: updateResult.error,
        phase: updateResult.reason === 'not-found' ? 'not-found' : updateResult.reason === 'validation' ? 'validation' : 'db',
      })
      continue
    }

    results.push({
      ok: true,
      assetId: updateResult.asset.id,
      fileName: updateResult.asset.fileName,
      altText: updateResult.asset.altText,
      caption: updateResult.asset.caption,
      siteId: updateResult.asset.siteId,
      siteLabel: updateResult.asset.siteLabel,
      updatedAt: updateResult.asset.updatedAt,
    })
  }

  const successIds = results.filter((row) => row.ok).map((row) => row.assetId)
  const successCount = successIds.length

  revalidatePath('/admin/assets')
  for (const assetId of successIds) {
    revalidatePath(`/admin/assets/${assetId}`)
  }

  return {
    ok: true,
    total: results.length,
    successCount,
    failedCount: results.length - successCount,
    results,
  }
}
