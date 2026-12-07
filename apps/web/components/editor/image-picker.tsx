'use client'

// Picking an image in the Design Editor (Replace Image, Image Fill): delegates to the unified
// AssetPickerButton and reads the active AssetScopeProvider so the picker automatically shows
// Project | Brand (or This draft | Brand), search, upload, and Stock photos.
import type { ReactNode } from 'react'

import { AssetPickerButton } from '@/components/assets/asset-picker-button.tsx'
import { useAssetScope } from '@/components/assets/asset-scope-context.tsx'
import type { Placeable } from '@/lib/editor/place-asset.ts'

/** A button in a card that opens the unified picker beside it; the image picked goes to `onPick` and the picker closes. */
export function ImagePickerButton({
  workspaceId,
  brandId,
  title,
  testId,
  className,
  children,
  onPick,
}: {
  workspaceId: string
  brandId: string
  /** The picker's heading, and the button's name. */
  title: string
  testId: string
  className: string
  children: ReactNode
  onPick: (asset: Placeable) => void
}) {
  const inherited = useAssetScope()
  const context =
    inherited && inherited.workspaceId === workspaceId && inherited.brandId === brandId
      ? inherited
      : { workspaceId, brandId }

  return (
    <AssetPickerButton
      context={context}
      title={title}
      testId={testId}
      className={className}
      rasterOnly
      showStock
      onPick={onPick}
    >
      {children}
    </AssetPickerButton>
  )
}
