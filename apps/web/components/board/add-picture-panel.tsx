'use client'

// The Board's left Assets panel: replaces the old floating 3-tab modal with the unified flat
// AssetBrowser (Assets | Stock underline tabs, Project/Draft | Brand scope bar, search, upload,
// category chips, and 1-click Save to Brand) docked cleanly beside the Board's tool rail.
import { useMemo } from 'react'

import { AssetBrowser } from '@/components/assets/asset-browser.tsx'
import type { PlacedAsset } from '@/components/board/board-actions.ts'
import { XIcon } from '@/components/ui/icons.tsx'
import { FOCUS_RING } from '@/components/ui/looks.ts'
import { cn } from '@/lib/cn.ts'
import { useMessages } from '@/lib/i18n/client.tsx'

export function AddPicturePanel({
  workspaceId,
  brandId,
  projectId,
  boardId,
  onAdd,
  onClose,
}: {
  workspaceId: string
  brandId: string
  projectId: string | null
  boardId: string
  /** Puts an asset on the board; the panel stays open for placing more. */
  onAdd: (asset: PlacedAsset) => void
  onClose: () => void
}) {
  const p = useMessages().board.addPicture
  const context = useMemo(
    () => ({ workspaceId, brandId, projectId, boardId }),
    [workspaceId, brandId, projectId, boardId],
  )

  return (
    <aside
      role="dialog"
      aria-label={p.title}
      data-testid="add-picture-panel"
      onKeyDown={(event) => {
        if (event.key === 'Escape') onClose()
      }}
      className="pop-in pointer-events-auto absolute inset-s-16 top-16 bottom-4 z-30 flex w-84 max-w-[calc(100%-5rem)] flex-col overflow-hidden rounded-[0.75rem] border border-line! bg-side! px-3.5 pt-2.5 pb-2 text-text shadow-panel! md:inset-s-20"
    >
      <AssetBrowser
        mode="panel"
        context={context}
        rasterOnly
        showStock
        onPick={(asset) => onAdd(asset)}
        onQuickPlace={(asset) => onAdd(asset)}
        headerEnd={
          <button
            type="button"
            aria-label={p.close}
            onClick={onClose}
            className={cn(
              'grid size-7 shrink-0 cursor-pointer place-items-center rounded-md text-muted hover:bg-hover hover:text-text',
              FOCUS_RING,
            )}
          >
            <XIcon size={14} aria-hidden />
          </button>
        }
      />
    </aside>
  )
}
