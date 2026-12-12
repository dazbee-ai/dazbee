'use client'

// Compact bridge note in the Editor when a Design was promoted from a Board (`mocks/07-make-editable`):
// shows "From N takes" (when known) and a 1-click "Back to board" Studio link, plus the one-shot
// `?layer=1` auto-layering hook triggered after promoting takes from the Board.
import Link from 'next/link'
import { useEffect, useRef } from 'react'

import type { Editor } from '@dazbee/editor'
import { framesOf } from '@dazbee/schema'

import { ArrowLeftIcon, SquaresFourIcon } from '@/components/ui/icons.tsx'
import { boardPath } from '@/lib/brand-routes.ts'
import { useLocale, useMessages } from '@/lib/i18n/client.tsx'
import { counted } from '@/lib/i18n/index.ts'

/** Kicks off layering once when the editor opens with `?layer=1` after Make editable on a Board. */
export function useAutoLayerFromBoard(editor: Editor | null, fitted: boolean, viewOnly: boolean) {
  const ran = useRef(false)
  useEffect(() => {
    if (ran.current || !editor || !fitted || viewOnly) return
    const params = new URLSearchParams(window.location.search)
    if (params.get('layer') !== '1') return
    ran.current = true

    const design = editor.session.design()
    const pageId = editor.shownPage()
    const frameIds = framesOf(design, pageId).map(([id]) => id)

    params.delete('layer')
    const nextSearch = params.toString()
    const nextUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}${window.location.hash}`
    window.history.replaceState(null, '', nextUrl)

    if (frameIds.length === 1 && frameIds[0]) {
      void editor.makeEditable(frameIds[0])
    } else if (frameIds.length > 1) {
      void editor.makeAllEditable(frameIds)
    }
  }, [editor, fitted, viewOnly])
}

export function FromBoardBanner({
  workspaceId,
  brandId,
  boardId,
  takeCount,
  compact = false,
}: {
  workspaceId: string
  brandId: string
  boardId: string
  takeCount?: number | null
  compact?: boolean
}) {
  const t = useMessages()
  const locale = useLocale()
  const b = t.editor.bridge
  const href = boardPath(workspaceId, brandId, boardId)

  if (compact) {
    return (
      <Link
        href={href}
        data-testid="editor-back-to-board"
        className="studio-ghost -order-1 inline-flex h-7.5 shrink-0 items-center gap-1.25 rounded-full border border-line bg-bg/90 px-2.5 text-[0.75rem] font-medium whitespace-nowrap text-text"
      >
        <ArrowLeftIcon size={12} aria-hidden className="rtl:-scale-x-100" />
        <span>{b.backToBoard}</span>
      </Link>
    )
  }

  return (
    <div
      data-testid="from-board-banner"
      className="mx-2 mb-2 flex items-center justify-between gap-2 rounded-[0.625rem] border border-line bg-surface/75 px-2.5 py-2 text-[0.75rem]"
    >
      <span className="flex min-w-0 items-center gap-1.5 text-muted">
        <SquaresFourIcon size={14} aria-hidden className="shrink-0 text-accent-text" />
        <span className="truncate font-medium text-text">
          {takeCount && takeCount > 0 ? counted(locale, b.fromTakes, takeCount) : b.fromBoard}
        </span>
      </span>
      <Link href={href} className="shrink-0 font-semibold text-accent-text transition-colors hover:underline">
        {b.backToBoard}
      </Link>
    </div>
  )
}
