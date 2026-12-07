'use client'

// The Design Editor's Assets flyout: wraps the unified AssetBrowser with Graphics tab, Stock tab,
// active Project/Draft | Brand scope, arm-to-place click behavior, and drag-to-canvas placement.
import { useCallback, useEffect, useMemo, useState } from 'react'

import type { Editor } from '@dazbee/editor'
import { type AssetSummary, imageAssetIds } from '@dazbee/schema'

import { AssetBrowser } from '@/components/assets/asset-browser.tsx'
import { defaultUploadOwner } from '@/components/assets/asset-context.ts'
import { useBrandKit } from '@/components/brand-kit/use-brand-kit.ts'
import { useEditState } from '@/components/editor/edit-store.ts'
import { useEditorDesign } from '@/components/editor/editor-hooks.ts'
import { useViewOnly } from '@/components/editor/view-only.tsx'
import { armsOnClick, placeAsset } from '@/lib/editor/place-asset.ts'

import { GraphicsLibrary } from './graphics-library.tsx'

export function AssetLibrary({
  editor,
  workspaceId,
  brandId,
  projectId = null,
  designId,
  changed = 0,
}: {
  editor: Editor
  workspaceId: string
  brandId: string
  projectId?: string | null | undefined
  designId?: string | undefined
  changed?: number
}) {
  const kit = useBrandKit(workspaceId, brandId)
  const { design } = useEditorDesign(editor)
  const viewOnly = useViewOnly()
  const [addedCount, setAddedCount] = useState(0)
  const [armed, setArmed] = useState<string | null>(null)
  const onAssetAdded = useCallback(() => setAddedCount((n) => n + 1), [])

  useEffect(() => {
    const stop = editor.onTool((tool) => {
      if (tool !== 'image') setArmed(null)
    })
    return () => {
      stop()
    }
  }, [editor])

  const shown = useEditState().flyout === 'assets'
  useEffect(() => {
    if (!shown && editor.imageArmed()) editor.armImage(null)
    return () => {
      if (editor.imageArmed()) editor.armImage(null)
    }
  }, [editor, shown])

  const context = useMemo(
    () => ({ workspaceId, brandId, projectId, designId: designId ?? design.meta.designId }),
    [workspaceId, brandId, projectId, designId, design.meta.designId],
  )
  const defaultOwner = useMemo(() => defaultUploadOwner(context), [context])
  const usedIds = useMemo(() => new Set(imageAssetIds(design)), [design])

  const pick = useCallback(
    (asset: AssetSummary, detail: number, pointerType: string) => {
      if (!armsOnClick(asset, pointerType, detail)) placeAsset(editor, workspaceId, brandId, asset)
      else if (armed === asset.id) editor.armImage(null)
      else {
        editor.armImage(asset)
        setArmed(asset.id)
      }
    },
    [editor, workspaceId, brandId, armed],
  )

  const quickPlace = useCallback(
    (asset: AssetSummary) => placeAsset(editor, workspaceId, brandId, asset),
    [editor, workspaceId, brandId],
  )

  return (
    <div className="flex min-h-0 flex-1 flex-col px-1">
      <AssetBrowser
        mode="panel"
        context={context}
        showStock
        viewOnly={viewOnly}
        changed={changed + addedCount}
        armedId={armed}
        usedIds={usedIds}
        openDesignId={design.meta.designId}
        logoAssetId={kit?.logoAssetId ?? null}
        onPick={pick}
        onQuickPlace={quickPlace}
        graphicsTab={
          <GraphicsLibrary
            editor={editor}
            workspaceId={workspaceId}
            brandId={brandId}
            owner={defaultOwner}
            onAssetAdded={onAssetAdded}
          />
        }
      />
    </div>
  )
}
