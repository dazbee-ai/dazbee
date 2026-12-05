'use client'

// Top-end actions in the Editor header: optional "Back to board" pill (when promoted from a Board),
// Snapshot-to-Board camera popover (for editors), and the preserved Share/Export/Template menu.
import type { Editor } from '@dazbee/editor'

import { ShareMenu } from '@/components/editor/menus/share-menu.tsx'

import { FromBoardBanner } from './from-board-banner.tsx'
import { SnapshotPopover } from './snapshot-popover.tsx'

export function EditorHeaderActions({
  editor,
  workspaceId,
  brandId,
  brandName,
  designId,
  designName,
  projectId,
  projectName,
  sourceBoardId,
  everyBrand,
  forEveryBrand,
  viewOnly,
  viewingVersion,
  onSnapshotSent,
}: {
  editor: Editor
  workspaceId: string
  brandId: string
  brandName: string
  designId: string
  designName: string
  projectId: string | null
  projectName: string | null
  sourceBoardId: string | null
  everyBrand: string
  forEveryBrand: boolean
  viewOnly: boolean
  viewingVersion: boolean
  onSnapshotSent: (boardId: string) => void
}) {
  return (
    <>
      {sourceBoardId && <FromBoardBanner workspaceId={workspaceId} brandId={brandId} boardId={sourceBoardId} compact />}
      {!viewOnly && !viewingVersion && (
        <SnapshotPopover
          editor={editor}
          workspaceId={workspaceId}
          brandId={brandId}
          designId={designId}
          initialProjectId={projectId}
          initialProjectName={projectName}
          onSnapshotSent={onSnapshotSent}
        />
      )}
      <ShareMenu
        editor={editor}
        workspaceId={workspaceId}
        brandId={brandId}
        brandName={brandName}
        designName={designName}
        everyBrand={everyBrand}
        forEveryBrand={forEveryBrand}
        viewOnly={viewOnly}
      />
    </>
  )
}
