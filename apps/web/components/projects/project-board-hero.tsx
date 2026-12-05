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
    <div className="flex flex-col gap-1.5">
      <span className="px-0.5 text-[0.75rem] font-semibold text-accent-text">{eyebrow}</span>
      <div className="studio-board-bg relative min-h-65 overflow-hidden rounded-[0.75rem] border-[1.5px] border-accent p-4 sm:min-h-82.5">
        {previews.length > 0 ? (
          <div className="grid grid-cols-1 gap-4 pb-16 sm:grid-cols-2">
            {previews.map((section) => (
              <div key={section.id} className="flex flex-col gap-1.5">
                <span className="truncate text-[0.6875rem] font-semibold text-text">
                  {format(h.sectionPrefix, { title: section.title })}
                </span>
                <div className="rounded-[0.75rem] border border-line-strong bg-bg p-2.5">
                  {section.takes.length > 0 ? (
                    <div className="grid grid-cols-4 gap-2">
                      {section.takes.map(({ id, take }) => (
                        <div key={id} className="aspect-[4/5] overflow-hidden rounded-[0.375rem] bg-surface">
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
                    <div className="h-19.5 rounded-[0.375rem] border border-dashed border-line" />
                  )}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="grid min-h-57 place-items-center text-center sm:min-h-74">
            <div className="flex flex-col items-center gap-2 text-muted">
              <SquaresFourIcon size={22} className="text-subtle" aria-hidden />
              <p className="max-w-xs text-[0.8125rem]">{board ? h.boardPreviewEmpty : p.noBoardLine}</p>
            </div>
          </div>
        )}

        {(board || canEdit) && (
          <button
            type="button"
            data-testid="open-board-button"
            disabled={opening}
            onClick={() => void handleOpenBoard()}
            className="studio-btn absolute inset-e-3.5 bottom-3.5 inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full bg-text px-3.5 text-[0.8125rem] font-semibold text-bg disabled:opacity-60"
          >
            <span>{opening ? h.openingBoard : h.openBoard}</span>
            <CaretRightIcon size={14} aria-hidden className="rtl:-scale-x-100" />
          </button>
        )}
      </div>

      <div className="flex flex-col px-0.5 leading-[1.3]">
        <span className="text-[0.875rem] font-medium text-text">{h.boardLabel}</span>
        <span className="text-[0.8125rem] text-muted">
          {board ? format(h.boardChanged, { when: formatRelativeTime(locale, board.updatedAt) }) : p.eyebrow.noBoard}
        </span>
      </div>
    </div>
  )
}
