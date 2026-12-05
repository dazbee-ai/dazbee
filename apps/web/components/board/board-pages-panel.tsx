'use client'

// Bottom-end `Pages n/total` pill and floating `BoardPagesPanel` mirroring Editor's `pages-panel.tsx`:
// thumbnails + page numbers, names + section/take counts, live collaborator avatars per page,
// drag-to-reorder, double-click/F2 inline rename, `⋯` Rename/Duplicate/Move up/Move down/Delete
// (disabled on last page), section jump list under active page, and `+ Add page`.
import { Fragment, useState } from 'react'

import type { RemoteBoardPresence } from '@dazbee/doc/board-sync'
import { itemsOnPage } from '@dazbee/editor/board'
import { type BoardContent, type BoardPageId, orderedBoardPages } from '@dazbee/schema'

import { DotsThreeIcon, FilesIcon, PlusIcon, XIcon } from '@/components/ui/icons.tsx'
import { Menu, MenuDivider, MenuItem } from '@/components/ui/menu.tsx'
import { RenameField } from '@/components/ui/rename-field.tsx'
import { brandPath } from '@/lib/brand-routes.ts'
import { cn } from '@/lib/cn.ts'
import { useLocale, useMessages } from '@/lib/i18n/client.tsx'
import { counted, format } from '@/lib/i18n/index.ts'
import { initialsOf } from '@/lib/initials.ts'

import { collaboratorColour } from './board-top-bar.tsx'

export function BoardPagesPill({
  workspaceId,
  brandId,
  content,
  activePageId,
  presences,
  canEdit,
  onSelectPage,
  onAddPage,
  onRenamePage,
  onDuplicatePage,
  onReorderPage,
  onDeletePage,
  onJumpSection,
}: {
  workspaceId: string
  brandId: string
  content: BoardContent
  activePageId: BoardPageId
  presences: readonly RemoteBoardPresence[]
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

  const fromIdx = draggingId ? pages.findIndex((p) => p.id === draggingId) : -1
  const toIdx =
    landingBefore === undefined
      ? -1
      : landingBefore === null
        ? pages.length
        : pages.findIndex((p) => p.id === landingBefore)
  const willMove = draggingId !== null && landingBefore !== undefined && toIdx !== fromIdx && toIdx !== fromIdx + 1

  const handleDrop = () => {
    if (willMove && draggingId && landingBefore !== undefined) {
      onReorderPage(draggingId, landingBefore)
    }
    setDraggingId(null)
    setLandingBefore(undefined)
  }

  return (
    <div className="pointer-events-none absolute inset-e-4 bottom-4 z-20 flex flex-col items-end gap-2.5">
      {open && (
        <section
          aria-label={g.title}
          data-testid="board-pages-panel"
          className="pop-in pointer-events-auto flex max-h-[min(32rem,calc(100dvh-7rem))] w-[19.5rem] flex-col overflow-hidden rounded-[18px] border border-line-strong bg-bg/96 shadow-popover backdrop-blur-md"
        >
          <div className="flex items-center justify-between border-b border-line px-3.5 py-2.5">
            <div className="flex items-center gap-2">
              <FilesIcon size={15} aria-hidden className="text-muted" />
              <h2 className="text-small font-semibold text-text">{g.title}</h2>
            </div>
            <button
              type="button"
              aria-label={t.board.items.close}
              onClick={() => setOpen(false)}
              className="grid size-7 cursor-pointer place-items-center rounded-full text-muted hover:bg-hover hover:text-text"
            >
              <XIcon size={14} />
            </button>
          </div>

          <ol
            aria-label={g.title}
            data-testid="board-pages-list"
            className="flex flex-1 flex-col gap-1 overflow-y-auto p-2"
          >
            {pages.map(({ id, page }, i) => {
              const items = itemsOnPage(content, id)
              const active = id === activePageId
              const editing = canEdit && renamingId === id
              const thumbs = [
                ...items.takes.flatMap(([, tk]) => (tk.assetId ? [tk.assetId] : [])),
                ...items.refs.map(([, rf]) => rf.assetId),
              ].slice(0, 4)
              const peopleHere = presences.filter((p) => p.presence.pageId === id)
              const pageNum = `${i + 1}`

              return (
                <Fragment key={id}>
                  <li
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
                      if (canEdit) handleDrop()
                    }}
                    onDragEnd={() => {
                      setDraggingId(null)
                      setLandingBefore(undefined)
                    }}
                    className={cn(
                      'group relative flex items-center gap-2.5 rounded-[12px] border px-2 py-2 transition-colors',
                      active ? 'border-accent bg-accent-soft' : 'border-transparent hover:bg-hover',
                      canEdit && !editing && 'cursor-grab active:cursor-grabbing',
                      draggingId === id && 'opacity-40',
                    )}
                  >
                    {willMove && landingBefore === id && (
                      <span
                        aria-hidden
                        className="pointer-events-none absolute inset-x-2 -top-1 h-0.5 rounded-full bg-accent"
                      />
                    )}
                    {willMove && landingBefore === null && i === pages.length - 1 && (
                      <span
                        aria-hidden
                        className="pointer-events-none absolute inset-x-2 -bottom-1 h-0.5 rounded-full bg-accent"
                      />
                    )}

                    {/* Thumbnail with always-visible page number badge (sibling to rename/select button) */}
                    <div
                      onClick={() => onSelectPage(id)}
                      className="relative grid size-10 shrink-0 cursor-pointer grid-cols-2 grid-rows-2 gap-0.5 overflow-hidden rounded-[7px] border border-line bg-surface p-0.5"
                    >
                      {thumbs.map((assetId, idx) => (
                        <img
                          key={`${assetId}-${idx}`}
                          src={brandPath(workspaceId, brandId, 'assets', assetId, 'thumbnail')}
                          alt=""
                          draggable={false}
                          className="size-full rounded-[2px] object-cover"
                        />
                      ))}
                      <span
                        aria-hidden
                        className={cn(
                          'pointer-events-none grid place-items-center font-mono text-[10px] font-semibold',
                          thumbs.length > 0
                            ? 'absolute inset-s-0.5 bottom-0.5 rounded-[4px] bg-bg/90 px-1 leading-4 text-text shadow-sm'
                            : 'col-span-2 row-span-2 text-subtle',
                        )}
                      >
                        {pageNum}
                      </span>
                    </div>

                    {editing ? (
                      <div className="min-w-0 flex-1">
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
                          className="h-6 w-full rounded-[5px] border border-accent bg-bg px-1.5 text-small font-medium text-text focus:outline-none"
                        />
                        <span className="block truncate font-mono text-[11px] text-muted tabular-nums">
                          {format(g.counts, {
                            sections: counted(locale, g.sectionCount, items.sections.length),
                            takes: counted(locale, g.takeCount, items.takes.length),
                          })}
                        </span>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => onSelectPage(id)}
                        onDoubleClick={() => {
                          if (canEdit) setRenamingId(id)
                        }}
                        onKeyDown={(event) => {
                          if (event.key === 'F2' && canEdit) {
                            event.preventDefault()
                            setRenamingId(id)
                          }
                        }}
                        className="min-w-0 flex-1 cursor-pointer rounded-[6px] text-start focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                      >
                        <span className="block truncate text-small font-semibold text-text">{page.name}</span>
                        <span className="block truncate font-mono text-[11px] text-muted tabular-nums">
                          {format(g.counts, {
                            sections: counted(locale, g.sectionCount, items.sections.length),
                            takes: counted(locale, g.takeCount, items.takes.length),
                          })}
                        </span>
                      </button>
                    )}

                    {/* Active collaborator avatars on this page */}
                    {peopleHere.length > 0 && (
                      <span className="flex shrink-0 items-center -space-x-1">
                        {peopleHere.slice(0, 3).map((person) => (
                          <span
                            key={person.tabId}
                            title={person.name}
                            className="grid size-5 place-items-center rounded-full border border-bg font-mono text-[9px] font-semibold text-white"
                            style={{ backgroundColor: collaboratorColour(person.colour) }}
                          >
                            {initialsOf(person.name)}
                          </span>
                        ))}
                      </span>
                    )}

                    {/* Per-page overflow menu */}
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
                              'grid size-7 shrink-0 cursor-pointer place-items-center rounded-full text-muted transition-opacity hover:bg-hover hover:text-text',
                              menuPageId === id
                                ? 'opacity-100'
                                : 'opacity-0 group-hover:opacity-100 focus-visible:opacity-100',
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
                          onSelect={() => {
                            const afterNext = pages[i + 2]?.id ?? null
                            onReorderPage(id, afterNext)
                          }}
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

                  {/* Section jump list under the active page */}
                  {active && items.sections.length > 0 && (
                    <li className="ps-6 pe-1 pb-1">
                      <ul aria-label={g.sectionsHeading} className="flex flex-col gap-0.5 border-s border-line ps-2.5">
                        {items.sections.map(([sectionId, sec]) => (
                          <li key={sectionId}>
                            <button
                              type="button"
                              onClick={() => onJumpSection(sectionId)}
                              className="flex w-full cursor-pointer items-center gap-1.5 rounded-[7px] px-2 py-1 text-start font-mono text-caption text-muted transition-colors hover:bg-hover hover:text-text"
                            >
                              <span className="truncate">
                                {format(t.projects.hub.sectionPrefix, { title: sec.title })}
                              </span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    </li>
                  )}
                </Fragment>
              )
            })}
          </ol>

          {canEdit && (
            <div className="border-t border-line p-2">
              <button
                type="button"
                data-testid="board-add-page"
                onClick={onAddPage}
                className="flex h-9 w-full cursor-pointer items-center justify-center gap-1.5 rounded-[10px] border border-dashed border-line-strong text-small font-medium text-text transition-colors hover:border-accent hover:bg-hover"
              >
                <PlusIcon size={14} aria-hidden />
                <span>{g.add}</span>
              </button>
            </div>
          )}
        </section>
      )}

      {/* Bottom-end floating `Pages n/total` pill */}
      <button
        type="button"
        data-testid="board-pages-pill"
        aria-label={format(g.buttonLabel, counts)}
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
        className={cn(
          'pointer-events-auto inline-flex h-9 cursor-pointer items-center gap-2 rounded-full border px-3.5 text-small font-semibold shadow-panel backdrop-blur-md transition-colors tabular-nums',
          open
            ? 'border-accent bg-accent-soft text-accent-text'
            : 'border-line bg-bg/92 text-text hover:border-line-strong hover:bg-hover',
        )}
      >
        <FilesIcon size={15} aria-hidden />
        <span>{format(g.button, counts)}</span>
      </button>
    </div>
  )
}
