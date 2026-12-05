'use client'

// Cobalt-framed Board mini-preview on the Project hub page (`mocks/03-project-page`).
// Displays real sections and take thumbnails from the project's Board on a dotted studio surface,
// with the floating "Open board" pill in the bottom-end corner.
import { useRouter } from 'next/navigation'
import { useMemo, useState } from 'react'

import type { BoardTake, OpenedBoard } from '@dazbee/schema'
import { byCodeUnits } from '@dazbee/schema'

import { CaretRightIcon, SquaresFourIcon } from '@/components/ui/icons.tsx'
import { boardPath, brandPath, projectPath, readJson } from '@/lib/brand-routes.ts'
import { useLocale, useMessages } from '@/lib/i18n/client.tsx'
import { counted, format } from '@/lib/i18n/index.ts'
import { formatRelativeTime } from '@/lib/relative-time.ts'

interface SectionPreview {
  id: string
  title: string
  takes: { id: string; take: BoardTake }[]
}

export function ProjectBoardHero({
  workspaceId,
  brandId,
  projectId,
  board,
  canEdit,
}: {
  workspaceId: string
  brandId: string
  projectId: string
  board: OpenedBoard | null
  canEdit: boolean
}) {
  const t = useMessages()
  const locale = useLocale()
  const p = t.projects
  const h = p.hub
  const router = useRouter()
  const [opening, setOpening] = useState(false)

  const previews = useMemo<SectionPreview[]>(() => {
    if (!board) return []
    const sections = Object.entries(board.content.sections)
      .sort(([idA, a], [idB, b]) => byCodeUnits(a.order, b.order) || byCodeUnits(idA, idB))
      .slice(0, 4)
    const takes = Object.entries(board.content.takes).sort(
      ([idA, a], [idB, b]) => byCodeUnits(a.order, b.order) || byCodeUnits(idA, idB),
    )
    const grouped: SectionPreview[] = sections.map(([id, sec]) => ({
      id,
      title: sec.title,
      takes: takes
        .filter(([, take]) => take.sectionId === id && Boolean(take.assetId))
        .slice(0, 4)
        .map(([tid, take]) => ({ id: tid, take })),
    }))
    const loose = takes
      .filter(([, take]) => !take.sectionId && Boolean(take.assetId))
      .slice(0, 4)
      .map(([tid, take]) => ({ id: tid, take }))
    if (loose.length > 0 && grouped.length < 4) {
      grouped.push({ id: '__loose__', title: h.looseItems, takes: loose })
    }
    return grouped
  }, [board, h.looseItems])

  const eyebrow = !board
    ? p.eyebrow.noBoard
    : format(p.eyebrow.boardSummary, {
        sections: counted(locale, p.sectionCount, board.sectionCount),
        takes: counted(locale, p.takeCount, board.takeCount),
      })

  const handleOpenBoard = async () => {
    if (board) {
      router.push(boardPath(workspaceId, brandId, board.id))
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

  return (
    <div className="flex flex-col gap-2">
      <span className="font-mono text-caption text-accent-text">{eyebrow}</span>
      <div className="canvas-dots relative min-h-[20rem] overflow-hidden rounded-[16px] border border-accent bg-surface p-4">
        {previews.length > 0 ? (
          <div className="grid grid-cols-1 gap-3 pb-12 sm:grid-cols-2">
            {previews.map((section) => (
              <div
                key={section.id}
                className="flex flex-col gap-2 rounded-[12px] border border-line bg-bg/75 p-2.5 backdrop-blur-[2px]"
              >
                <span className="truncate font-mono text-caption text-muted">
                  {format(h.sectionPrefix, { title: section.title })}
                </span>
                {section.takes.length > 0 ? (
                  <div className="grid grid-cols-4 gap-1.5">
                    {section.takes.map(({ id, take }) => (
                      <div
                        key={id}
                        className="aspect-[4/5] overflow-hidden rounded-[6px] bg-raised"
                      >
                        {take.assetId && (
                          <img
                            src={brandPath(workspaceId, brandId, 'assets', take.assetId, 'thumbnail')}
                            alt=""
                            loading="lazy"
                            className="size-full object-cover"
                          />
                        )}
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="h-14 rounded-[6px] border border-dashed border-line" />
                )}
              </div>
            ))}
          </div>
        ) : (
          <div className="grid min-h-[16rem] place-items-center text-center">
            <div className="flex flex-col items-center gap-2 text-muted">
              <SquaresFourIcon size={22} className="text-subtle" aria-hidden />
              <p className="max-w-xs text-small">
                {board ? h.boardPreviewEmpty : p.noBoardLine}
              </p>
            </div>
          </div>
        )}

        {(board || canEdit) && (
          <button
            type="button"
            data-testid="open-board-button"
            disabled={opening}
            onClick={() => void handleOpenBoard()}
            className="absolute inset-e-4 bottom-4 inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-full bg-text px-4 text-small font-semibold text-bg shadow-panel transition-opacity hover:opacity-90 disabled:opacity-60"
          >
            <span>{opening ? h.openingBoard : h.openBoard}</span>
            <CaretRightIcon size={13} weight="bold" aria-hidden className="rtl:-scale-x-100" />
          </button>
        )}
      </div>

      <div className="flex flex-col gap-0.5 pt-0.5">
        <span className="text-label font-semibold text-text">{h.boardLabel}</span>
        <span className="font-mono text-caption text-muted">
          {board
            ? format(h.boardChanged, { when: formatRelativeTime(locale, board.updatedAt) })
            : p.eyebrow.noBoard}
        </span>
      </div>
    </div>
  )
}
