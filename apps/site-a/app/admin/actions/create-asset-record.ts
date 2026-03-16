'use server'

import { AdminAuthError, requireAdminSession } from '@/lib/admin/require-admin-session'
import {
  createAssetFromStorageRecord,
  type CreateAssetFromStorageInput,
} from '@/lib/admin/assets'

export type CreateAssetRecordResult =
  | { ok: true; assetId: string }
  | { ok: false; error: string; phase: 'auth' | 'validation' | 'db' }

/**
 * Server action boundary for the future upload UI:
 * upload file to Storage first, then call this with the object path + metadata.
 */
export async function createAssetRecord(
  input: CreateAssetFromStorageInput,
): Promise<CreateAssetRecordResult> {
  let actorId = ''
  try {
    const session = await requireAdminSession()
    actorId = session.actorId
  } catch (error) {
    const message = error instanceof AdminAuthError ? error.message : 'Authentication failed.'
    return { ok: false, error: message, phase: 'auth' }
  }

  if (!input.storagePath?.trim()) {
    return { ok: false, error: 'Missing storage object path.', phase: 'validation' }
  }
  if (!input.fileName?.trim()) {
    return { ok: false, error: 'Missing uploaded file name.', phase: 'validation' }
  }

  const result = await createAssetFromStorageRecord({ actorId, input })
  if (!result.ok) {
    return { ok: false, error: result.error, phase: 'db' }
  }

  return { ok: true, assetId: result.asset.id }
}
