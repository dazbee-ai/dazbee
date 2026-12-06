'use client'

// Top-end actions in the Editor header: optional "Back to board" pill (when promoted from a Board),
// Snapshot-to-Board camera popover (for editors), and the preserved Share/Export/Template menu; while the design
// opens, the three greyed out at half strength, as the loading mock draws them.
import type { Editor } from '@dazbee/editor'

import { ShareMenu } from '@/components/editor/menus/share-menu.tsx'
import { Button } from '@/components/ui/button.tsx'
import { CameraIcon, DownloadSimpleIcon, ShareFatIcon } from '@/components/ui/icons.tsx'
import { useMessages } from '@/lib/i18n/client.tsx'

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
  if (viewingVersion) return null
  return (
    <>
      {sourceBoardId && !viewOnly && (
        <FromBoardBanner workspaceId={workspaceId} brandId={brandId} boardId={sourceBoardId} compact />
      )}
      {!viewOnly && (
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

/** Snapshot, Share and Export while the design opens: at half strength, taking no press. */
export function OpeningHeaderActions() {
  const t = useMessages()
  return (
    <div aria-hidden data-testid="opening-actions" className="pointer-events-none flex items-center gap-1.5 opacity-50">
      <span className="grid size-10 shrink-0 place-items-center rounded-full border border-line bg-bg text-text">
        <CameraIcon size={17} />
      </span>
      <Button
        variant="outline"
        tabIndex={-1}
        className="h-10 ps-3.5 pe-4.5 text-[0.8125rem] max-sm:size-[34px] max-sm:px-0"
      >
        <ShareFatIcon size={18} className="rtl:-scale-x-100" />
        <span className="max-sm:sr-only">{t.editor.share.open}</span>
      </Button>
      <Button variant="primary" tabIndex={-1} className="h-10 ps-3.5 pe-4.5 text-[0.8125rem] max-sm:hidden">
        <DownloadSimpleIcon size={18} />
        <span>{t.editor.exports.open}</span>
      </Button>
    </div>
  )
}
