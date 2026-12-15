'use client'

// Stage-level Variants host: syncs active variant's 3-tier per-frame variables into CanvasKit,
// and mounts the table, grid and export overlays when active.
import dynamic from 'next/dynamic'
import { useEffect } from 'react'

import type { Editor } from '@dazbee/editor'
import { hasDesignVariants } from '@dazbee/schema'

import { useLiveDesign } from '@/components/editor/use-live-design.ts'

import { VariantWorkspaceHeader } from './variant-switcher-bar.tsx'
import { VariantVariables } from './variant-variables.tsx'
import { initVariantsUi, setVariantExportOpen, setVariantViewMode, useVariantsUi } from './variants-store.ts'

const VariantSheet = dynamic(() => import('./variant-sheet.tsx').then((m) => m.VariantSheet), { ssr: false })
const VariantsGrid = dynamic(() => import('./variants-grid.tsx').then((m) => m.VariantsGrid), { ssr: false })
const VariantsExportView = dynamic(() => import('./variants-export-view.tsx').then((m) => m.VariantsExportView), {
  ssr: false,
})

export function VariantsStage({
  editor,
  workspaceId,
  brandId,
  designId,
  designName,
}: {
  editor: Editor
  workspaceId: string
  brandId: string
  designId: string
  designName: string
}) {
  useEffect(() => {
    initVariantsUi(designId)
  }, [designId])
  const { viewMode, exportOpen } = useVariantsUi()
  const { design } = useLiveDesign(editor, 'held places')
  const connected = hasDesignVariants(design.meta.variants)
  useEffect(() => {
    if (!connected) {
      setVariantViewMode('frames')
      setVariantExportOpen(false)
    }
  }, [connected])
  return (
    <>
      <VariantVariables editor={editor} workspaceId={workspaceId} brandId={brandId} />
      {connected && viewMode !== 'frames' && (
        <section
          className={
            viewMode === 'grid'
              ? 'studio-board-bg pointer-events-auto absolute inset-0 z-35 flex min-w-0 flex-col overflow-hidden text-text'
              : 'pointer-events-auto absolute inset-0 z-35 flex min-w-0 flex-col overflow-hidden bg-bg text-text'
          }
          onKeyDown={(event) => {
            if (
              event.key === 'Escape' &&
              !event.defaultPrevented &&
              !exportOpen &&
              !document.querySelector('[data-radix-popper-content-wrapper]')
            ) {
              event.stopPropagation()
              setVariantViewMode('frames')
            }
          }}
        >
          <VariantWorkspaceHeader />
          {viewMode === 'grid' ? (
            <VariantsGrid editor={editor} workspaceId={workspaceId} brandId={brandId} />
          ) : (
            <VariantSheet editor={editor} workspaceId={workspaceId} brandId={brandId} />
          )}
        </section>
      )}
      {exportOpen && (
        <VariantsExportView editor={editor} workspaceId={workspaceId} brandId={brandId} designName={designName} />
      )}
    </>
  )
}
