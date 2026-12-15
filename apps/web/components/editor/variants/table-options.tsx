'use client'
import * as Popover from '@radix-ui/react-popover'
import Link from 'next/link'
import { useState } from 'react'

import type { Editor } from '@dazbee/editor'

import { ICON_BUTTON } from '@/components/editor/styles.ts'
import { useViewOnly } from '@/components/editor/view-only.tsx'
import { DotsThreeIcon } from '@/components/ui/icons.tsx'
import { POPOVER } from '@/components/ui/looks.ts'
import { brandPath } from '@/lib/brand-routes.ts'
import { cn } from '@/lib/cn.ts'
import { useMessages } from '@/lib/i18n/client.tsx'

import { setActiveVariantId, setSheetFrameId, setVariantViewMode } from './variants-store.ts'

export function TableOptions({
  editor,
  workspaceId,
  brandId,
  hasFeed,
  upload,
}: {
  editor: Editor
  workspaceId: string
  brandId: string
  hasFeed: boolean
  upload: () => void
}) {
  const v = useMessages().editor.variantsUi
  const viewOnly = useViewOnly()
  const [menuOpen, setMenuOpen] = useState(false)
  return (
    <Popover.Root open={menuOpen} onOpenChange={setMenuOpen}>
      <Popover.Trigger asChild>
        <button
          type="button"
          aria-label={v.options}
          className={cn(ICON_BUTTON, 'size-8 border border-line bg-field active:scale-[0.97]')}
        >
          <DotsThreeIcon size={14} aria-hidden />
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align="end"
          sideOffset={6}
          className={cn(POPOVER, 'z-50 flex w-48 flex-col gap-0.5 p-1 text-label text-text')}
        >
          <Link
            href={brandPath(workspaceId, brandId, 'feeds')}
            onClick={() => setMenuOpen(false)}
            className="flex h-8 w-full items-center rounded-md px-2 text-start hover:bg-hover"
          >
            {v.manageBrandFeeds}
          </Link>
          {!viewOnly && (
            <>
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false)
                  upload()
                }}
                className="flex h-8 w-full cursor-pointer items-center rounded-md px-2 text-start hover:bg-hover"
              >
                {v.uploadCsvEllipsis}
              </button>
              {hasFeed && (
                <button
                  type="button"
                  className="flex h-8 w-full cursor-pointer items-center rounded-md px-2 text-start hover:bg-hover"
                  onClick={() => {
                    editor.session.run('variants.detachFeed', {})
                    setSheetFrameId(null)
                    setActiveVariantId(null)
                    setMenuOpen(false)
                  }}
                >
                  {v.detach}
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  if (!window.confirm(v.clearPrompt)) return
                  editor.session.run('variants.detachFeed', { clearAll: true })
                  setActiveVariantId(null)
                  setVariantViewMode('frames')
                  setMenuOpen(false)
                }}
                className="flex h-8 w-full cursor-pointer items-center rounded-md px-2 text-start text-danger hover:bg-danger/10"
              >
                {v.clearTable}
              </button>
            </>
          )}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}
