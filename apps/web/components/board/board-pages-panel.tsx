'use client'

// The Board's Pages pill beside the breadcrumb and the card it opens (`mocks/04-board`): the pages,
// numbered, with their section and take counts, the one showing lit; `+` adds a page; each page's
// `⋯` renames, duplicates, moves or deletes it; a page is renamed with a double-click or F2 and
// dragged to reorder; under them, the sections on this page, each jumping to its section.
import { useState } from 'react'

import { itemsOnPage } from '@dazbee/editor/board'
import { type BoardContent, type BoardPageId, orderedBoardPages } from '@dazbee/schema'

import { buttonStyles } from '@/components/ui/button.tsx'
import { DotsThreeIcon, HashIcon, PlusIcon, SquaresFourIcon } from '@/components/ui/icons.tsx'
import { MENU_DIVIDER, MENU_HEADING, MENU_ITEM } from '@/components/ui/looks.ts'
import { Menu, MenuDivider, MenuItem } from '@/components/ui/menu.tsx'
import { Popover } from '@/components/ui/popover.tsx'
import { RenameField } from '@/components/ui/rename-field.tsx'
import { cn } from '@/lib/cn.ts'
import { useLocale, useMessages } from '@/lib/i18n/client.tsx'
import { counted, format } from '@/lib/i18n/index.ts'

/** A page's small square button in the card. */
const ROW_BUTTON = cn(buttonStyles({ variant: 'ghost', size: 'sm' }), 'size-7 px-0')

export function BoardPagesPill({
  content,
  activePageId,
  canEdit,
  onSelectPage,
  onAddPage,
  onRenamePage,
  onDuplicatePage,
  onReorderPage,
  onDeletePage,
  onJumpSection,
}: {
  content: BoardContent
  activePageId: BoardPageId
  canEdit: boolean
  onSelectPage: (pageId: BoardPageId) => void
  onAddPage: () => void
  onRenamePage: (pageId: BoardPageId, name: string) => void
  onDuplicatePage: (pageId: BoardPageId) => void
  onReorderPage: (pageId: BoardPageId, beforeId: BoardPageId | null) => void
  onDeletePage: (pageId: BoardPageId) => void
  onJumpSection: (sectionId: string) => void
}) {
  const t = useMessages()
  const locale = useLocale()
  const g = t.board.pages

  const [open, setOpen] = useState(false)
  const [renamingId, setRenamingId] = useState<BoardPageId | null>(null)
  const [menuPageId, setMenuPageId] = useState<BoardPageId | null>(null)
  const [draggingId, setDraggingId] = useState<BoardPageId | null>(null)
  const [landingBefore, setLandingBefore] = useState<BoardPageId | null | undefined>(undefined)

  const pages = orderedBoardPages(content)
  const activeIndex = Math.max(
    0,
    pages.findIndex((p) => p.id === activePageId),
  )
  const counts = { n: activeIndex + 1, total: pages.length }
  const activeSections = itemsOnPage(content, activePageId).sections

  const fromIdx = draggingId ? pages.findIndex((p) => p.id === draggingId) : -1
  const toIdx =
    landingBefore === undefined
      ? -1
      : landingBefore === null
        ? pages.length
        : pages.findIndex((p) => p.id === landingBefore)
  const willMove = draggingId !== null && landingBefore !== undefined && toIdx !== fromIdx && toIdx !== fromIdx + 1

  const endDrag = () => {
    setDraggingId(null)
    setLandingBefore(undefined)
  }

  return (
    <Popover
      open={open}
      onOpenChange={setOpen}
      label={g.title}
      testId="board-pages-panel"
      place={{ side: 'bottom', align: 'start', sideOffset: 8 }}
      className="flex w-75 flex-col gap-0.5 p-2.5 text-body"
      trigger={
        <button
          type="button"
          data-testid="board-pages-pill"
          aria-label={format(g.buttonLabel, counts)}
          className={cn(
            buttonStyles({ variant: 'secondary', size: 'lg' }),
            'gap-2 border-line-strong px-4 text-body',
            open ? 'bg-surface' : 'bg-bg',
          )}
        >
          <SquaresFourIcon size={16} aria-hidden />
          <span>{g.title}</span>
          <span className="font-mono text-ctl-xs text-muted tabular-nums">{format(g.pill, counts)}</span>
        </button>
      }
    >
      <div className="flex items-center justify-between ps-2.5 pe-1 pt-1 pb-2">
        <span className="font-semibold">{g.title}</span>
        {canEdit && (
          <button
            type="button"
            data-testid="board-add-page"
            aria-label={g.add}
            onClick={onAddPage}
            className={ROW_BUTTON}
          >
            <PlusIcon size={14} aria-hidden />
          </button>
        )}
      </div>

      <ol aria-label={g.title} data-testid="board-pages-list" className="flex flex-col gap-0.5">
        {pages.map(({ id, page }, i) => {
          const items = itemsOnPage(content, id)
          const active = id === activePageId
          const editing = canEdit && renamingId === id
          const countsLine = format(g.counts, {
            sections: counted(locale, g.sectionCount, items.sections.length),
            takes: counted(locale, g.takeCount, items.takes.length),
          })
          const numbered = format(g.numbered, { n: i + 1, name: page.name })
          return (
            <li
              key={id}
              data-page={id}
              aria-current={active ? 'page' : undefined}
              draggable={canEdit && !editing}
              onDragStart={(event) => {
                event.dataTransfer.effectAllowed = 'move'
                event.dataTransfer.setData('application/x-dazbee-board-page', id)
                setDraggingId(id)
              }}
              onDragOver={(event) => {
                if (!draggingId) return
                event.preventDefault()
                const box = event.currentTarget.getBoundingClientRect()
                const next = event.clientY < box.top + box.height / 2 ? id : (pages[i + 1]?.id ?? null)
                if (landingBefore !== next) setLandingBefore(next)
              }}
              onDrop={(event) => {
                event.preventDefault()
                if (canEdit && willMove && draggingId && landingBefore !== undefined) {
                  onReorderPage(draggingId, landingBefore)
                }
                endDrag()
              }}
              onDragEnd={endDrag}
              className={cn(
                'group relative flex h-13 items-center gap-2.5 rounded-xl px-2.5 transition-colors duration-[var(--chrome-fast)]',
                active ? 'bg-surface' : 'hover:bg-hover',
                draggingId === id && 'opacity-40',
              )}
            >
              {willMove && landingBefore === id && (
                <span
                  aria-hidden
                  className="pointer-events-none absolute inset-x-2 -top-px h-0.5 rounded-full bg-accent"
                />
              )}
              {willMove && landingBefore === null && i === pages.length - 1 && (
                <span
                  aria-hidden
                  className="pointer-events-none absolute inset-x-2 -bottom-px h-0.5 rounded-full bg-accent"
                />
              )}

              {editing ? (
                <div className="min-w-0 flex-1 leading-[1.3]">
                  <RenameField
                    name={page.name}
                    label={g.rename}
                    inputName="board-page-name"
                    maxLength={120}
                    onDone={(next) => {
                      setRenamingId(null)
                      const trimmed = next?.trim()
                      if (trimmed && trimmed !== page.name) onRenamePage(id, trimmed)
                    }}
                    className="h-6 w-full rounded-md border border-accent bg-bg px-1.5 font-semibold text-text focus:outline-none"
                  />
                  <span className="block truncate text-caption text-muted">{countsLine}</span>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    onSelectPage(id)
                    setOpen(false)
                  }}
                  onDoubleClick={() => {
                    if (canEdit) setRenamingId(id)
                  }}
                  onKeyDown={(event) => {
                    if (event.key === 'F2' && canEdit) {
                      event.preventDefault()
                      setRenamingId(id)
                    }
                  }}
                  className={cn(
                    'min-w-0 flex-1 cursor-pointer rounded-md text-start leading-[1.3] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent',
                    canEdit && 'active:cursor-grabbing',
                  )}
                >
                  <span className={cn('block truncate', active ? 'font-semibold' : 'font-medium')}>{numbered}</span>
                  <span className="block truncate text-caption text-muted">{countsLine}</span>
                </button>
              )}

              {canEdit && (
                <Menu
                  open={menuPageId === id}
                  onOpenChange={(next) => setMenuPageId(next ? id : null)}
                  label={format(g.moreFor, { name: page.name })}
                  place={{ side: 'bottom', align: 'end', sideOffset: 4 }}
                  trigger={
                    <button
                      type="button"
                      aria-label={format(g.moreFor, { name: page.name })}
                      data-testid={`board-page-menu-${id}`}
                      className={cn(
                        ROW_BUTTON,
                        menuPageId === id
                          ? 'opacity-100'
                          : 'opacity-60 group-hover:opacity-100 focus-visible:opacity-100',
                      )}
                    >
                      <DotsThreeIcon size={15} />
                    </button>
                  }
                >
                  <MenuItem label={g.rename} onSelect={() => setRenamingId(id)} />
                  <MenuItem label={g.duplicate} onSelect={() => onDuplicatePage(id)} />
                  <MenuDivider />
                  <MenuItem
                    label={g.moveUp}
                    why={i === 0 ? g.moveUp : null}
                    onSelect={() => {
                      const prev = pages[i - 1]
                      if (prev) onReorderPage(id, prev.id)
                    }}
                  />
                  <MenuItem
                    label={g.moveDown}
                    why={i === pages.length - 1 ? g.moveDown : null}
                    onSelect={() => onReorderPage(id, pages[i + 2]?.id ?? null)}
                  />
                  <MenuDivider />
                  <MenuItem
                    label={g.delete}
                    danger
                    why={pages.length <= 1 ? g.lastPageWhy : null}
                    onSelect={() => onDeletePage(id)}
                  />
                </Menu>
              )}
            </li>
          )
        })}
      </ol>

      <div aria-hidden className={MENU_DIVIDER} />
      <p className={cn(MENU_HEADING, 'text-caption')}>{g.sectionsHeading}</p>
      {activeSections.length === 0 ? (
        <p className="px-2.5 pb-1 text-caption text-muted">{g.noSections}</p>
      ) : (
        <ul aria-label={g.sectionsHeading} className="flex flex-col">
          {activeSections.map(([sectionId, sec]) => (
            <li key={sectionId}>
              <button
                type="button"
                onClick={() => {
                  onJumpSection(sectionId)
                  setOpen(false)
                }}
                className={cn(MENU_ITEM, 'justify-start gap-2')}
              >
                <HashIcon size={14} aria-hidden className="shrink-0 text-muted" />
                <span className="truncate">{sec.title}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </Popover>
  )
}
