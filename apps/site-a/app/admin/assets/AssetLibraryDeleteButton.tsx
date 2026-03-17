'use client'

import { useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { cleanupAsset } from '@/app/admin/actions/cleanup-asset'

interface AssetLibraryDeleteButtonProps {
  assetId: string
  disabled?: boolean
}

export function AssetLibraryDeleteButton({ assetId, disabled = false }: AssetLibraryDeleteButtonProps) {
  const router = useRouter()
  const [isPending, startTransition] = useTransition()

  function onDelete() {
    const confirmed = window.confirm(
      'Delete this asset from storage and library? This only succeeds when the asset is unused.',
    )
    if (!confirmed) return

    startTransition(async () => {
      const result = await cleanupAsset({ assetId, intent: 'delete' })
      if (!result.ok) {
        window.alert(`Delete failed (${result.phase}): ${result.error}`)
        return
      }

      window.alert('Asset deleted successfully.')
      router.refresh()
    })
  }

  return (
    <button
      type="button"
      className="asset-card__delete-btn"
      onClick={onDelete}
      disabled={isPending || disabled}
      title={disabled ? 'Delete is only available for assets with confirmed zero usage.' : undefined}
    >
      {isPending ? 'Deleting...' : 'Delete'}
    </button>
  )
}
