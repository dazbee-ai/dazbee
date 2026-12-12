'use client'

// The project page's board (`mocks/03-projects` project): a cobalt-edged card on the dot grid
// drawing a mini view of the board's first page (each section's title over its card, the takes and
// reference pictures in it, sticky notes in the pale selection blue) with Open board at its end
// corner; a board with nothing on it yet shows the board drawing and Your first ideas land here.
import { useRouter } from 'next/navigation'
import { useLayoutEffect, useRef, useState } from 'react'

import { Button } from '@/components/ui/button.tsx'
import { EmptyState } from '@/components/ui/empty-state.tsx'
import { CaretRightIcon } from '@/components/ui/icons.tsx'
import { boardPath, brandPath, projectPath, readJson } from '@/lib/brand-routes.ts'
import { cn } from '@/lib/cn.ts'
import { useMessages } from '@/lib/i18n/client.tsx'
import { format } from '@/lib/i18n/index.ts'

import { type BoardMiniView, miniViewScale } from './board-mini-view.ts'

/** The room round the mini view, and above it for the first section's title, in px at the app's density. */
const INSET = 24
const TITLE_ROOM = 16

export function ProjectBoardHero({
  workspaceId,
  brandId,
  projectId,
  boardId,
  view,
  canEdit,
}: {
  workspaceId: string
  brandId: string
  projectId: string
  boardId: string | null
  /** The board's first page, or null when the project has no board or it is empty. */
  view: BoardMiniView | null
  canEdit: boolean
}) {
  const t = useMessages()
  const h = t.projects.hub
  const router = useRouter()
  const [opening, setOpening] = useState(false)

  const openBoard = async () => {
    if (boardId) {
      router.push(boardPath(workspaceId, brandId, boardId))
      return
    }
    if (!canEdit || opening) return
    setOpening(true)
    try {
      const response = await fetch(projectPath(workspaceId, brandId, projectId, 'board'))
      const opened = await readJson<{ id: string }>(response)
      router.push(boardPath(workspaceId, brandId, opened.id))
    } catch {
      setOpening(false)
    }
  }

  const canOpen = boardId !== null || canEdit
  const openButton = canOpen && (
    <Button
      variant="primary"
      size="lg"
      data-testid="open-board-button"
      disabled={opening}
      onClick={() => void openBoard()}
      className="pe-4"
    >
      {opening ? h.openingBoard : h.openBoard}
      <CaretRightIcon aria-hidden className="size-3.5 rtl:-scale-x-100" />
    </Button>
  )

  if (!view)
    return (
      <div className="studio-board-bg grid min-h-65 place-items-center rounded-card border border-line-strong">
        <EmptyState
          row
          art="board"
          title={h.firstIdeas.title}
          line={h.firstIdeas.line}
          action={openButton || undefined}
          artClassName="w-60 h-41"
          className="gap-6 py-8"
        />
      </div>
    )

  return (
    <section
      aria-label={h.boardView}
      className="studio-board-bg relative h-105 overflow-hidden rounded-card border border-line-strong"
    >
      <MiniView workspaceId={workspaceId} brandId={brandId} view={view} />
      {openButton && <div className="absolute inset-e-4 bottom-4">{openButton}</div>}
    </section>
  )
}

/** The board's first page drawn to fit its card, measured once and again only when the card resizes. */
function MiniView({ workspaceId, brandId, view }: { workspaceId: string; brandId: string; view: BoardMiniView }) {
  const t = useMessages()
  const box = useRef<HTMLDivElement>(null)
  const [scale, setScale] = useState(0)
  useLayoutEffect(() => {
    const element = box.current
    if (!element) return
    const rem = Number.parseFloat(getComputedStyle(document.documentElement).fontSize) / 16
    const measure = () =>
      setScale(miniViewScale(view, element.clientWidth, element.clientHeight, INSET * rem, TITLE_ROOM * rem))
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [view])

  const at = (item: { x: number; y: number; width: number; height: number }) => ({
    insetInlineStart: item.x * scale,
    top: item.y * scale,
    width: item.width * scale,
    height: item.height * scale,
  })

  return (
    <div ref={box} aria-hidden className="absolute inset-0">
      <div className={cn('absolute inset-s-6 top-10', scale === 0 && 'invisible')}>
        {view.sections.map((section) => (
          <span key={section.id} className="absolute rounded-xl border border-line-strong bg-bg" style={at(section)}>
            <span className="absolute inset-s-0 -top-4 block max-w-full truncate text-micro leading-none font-semibold whitespace-nowrap text-text">
              {format(t.projects.hub.sectionPrefix, { title: section.title })}
            </span>
          </span>
        ))}
        {view.notes.map((note) => (
          <span key={note.id} className="absolute rounded-[0.1875rem] bg-hlc" style={at(note)} />
        ))}
        {view.pictures.map((picture) => (
          <span key={picture.id} className="absolute overflow-hidden rounded-md bg-surface" style={at(picture)}>
            {picture.assetId && (
              <img
                src={brandPath(workspaceId, brandId, 'assets', picture.assetId, 'thumbnail')}
                alt=""
                loading="lazy"
                className="block size-full object-cover"
              />
            )}
          </span>
        ))}
      </div>
    </div>
  )
}
