'use server'

import { revalidatePath } from 'next/cache'
import { AdminAuthError, requireAdminSession } from '@/lib/admin/require-admin-session'
import { deleteAssetRecord, fetchAssetUsage, updateAssetStatus } from '@/lib/admin/assets'

export interface CleanupAssetInput {
  assetId: string
  intent: 'archive' | 'delete'
}

export type CleanupAssetActionResult =
  | {
    ok: true
    action: 'archive' | 'delete'
    assetId: string
    usageCount: number
    message: string
  }
  | {
    ok: false
    error: string
    phase: 'auth' | 'validation' | 'usage' | 'blocked' | 'storage' | 'db' | 'not-found'
    usageCount?: number
  }

export async function cleanupAsset(input: CleanupAssetInput): Promise<CleanupAssetActionResult> {
  try {
    await requireAdminSession()
  } catch (error) {
    const message = error instanceof AdminAuthError ? error.message : 'Authentication failed.'
    return { ok: false, error: message, phase: 'auth' }
  }

  const assetId = input.assetId?.trim() ?? ''
  if (!assetId) {
    return { ok: false, error: 'Missing asset ID.', phase: 'validation' }
  }

  if (input.intent !== 'archive' && input.intent !== 'delete') {
    return { ok: false, error: 'Unknown cleanup intent.', phase: 'validation' }
  }

  // Usage checks happen here and are the safety source of truth for archive/delete gating.
  const usageResult = await fetchAssetUsage(assetId)
  if (!usageResult.ok) {
    return {
      ok: false,
      error: `Unable to evaluate asset usage before cleanup: ${usageResult.error}`,
      phase: 'usage',
    }
  }

  const usageCount = usageResult.usage.length

  if (input.intent === 'archive') {
    // Archive is allowed even when in use because it preserves existing references.
    const archiveResult = await updateAssetStatus({ assetId, assetStatus: 'archived' })

    if (!archiveResult.ok) {
      return {
        ok: false,
        error: archiveResult.error,
        phase: archiveResult.reason === 'not-found' ? 'not-found' : 'db',
        usageCount,
      }
    }

    revalidatePath('/admin/assets')
    revalidatePath(`/admin/assets/${assetId}`)

    return {
      ok: true,
      action: 'archive',
      assetId,
      usageCount,
      message:
        usageCount > 0
          ? 'Asset archived. Existing assignments are preserved, but this asset is blocked from future selection.'
          : 'Asset archived successfully.',
    }
  }

  if (usageCount > 0) {
    // Safety enforcement: hard delete is blocked for in-use assets; archive remains the safe fallback.
    return {
      ok: false,
      error: 'This asset is currently assigned in article/layout usage. Delete is blocked. Archive it instead.',
      phase: 'blocked',
      usageCount,
    }
  }

  const deleteResult = await deleteAssetRecord({ assetId })
  if (!deleteResult.ok) {
    return {
      ok: false,
      error: deleteResult.error,
      phase:
        deleteResult.reason === 'storage'
          ? 'storage'
          : deleteResult.reason === 'not-found'
            ? 'not-found'
            : 'db',
      usageCount,
    }
  }

  revalidatePath('/admin/assets')
  revalidatePath(`/admin/assets/${assetId}`)

  return {
    ok: true,
    action: 'delete',
    assetId,
    usageCount,
    message: 'Unused asset deleted from storage and asset library.',
  }
}
