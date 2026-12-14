'use client'

// Bottom-end `Pages n/total` pill and floating `BoardPagesPanel` mirroring Editor's `pages-panel.tsx`:
// thumbnails + page numbers, names + section/take counts, live collaborator avatars per page,
// drag-to-reorder, double-click/F2 inline rename, `⋯` Rename/Duplicate/Move up/Move down/Delete
// (disabled on last page), section jump list under active page, and `+ Add page`.
import { Fragment, useState } from 'react'

import type { RemoteBoardPresence } from '@dazbee/doc/board-sync'
import { itemsOnPage } from '@dazbee/editor/board'
import { zoomPercent } from '@dazbee/editor/camera'
import { type BoardContent, type BoardPageId, orderedBoardPages } from '@dazbee/schema'

import { CaretDownIcon, DotsThreeIcon, FilesIcon, PlusIcon, XIcon } from '@/components/ui/icons.tsx'
import { Menu, MenuDivider, MenuItem } from '@/components/ui/menu.tsx'
import { RenameField } from '@/components/ui/rename-field.tsx'
import { brandPath } from '@/lib/brand-routes.ts'
import { cn } from '@/lib/cn.ts'
import { useLocale, useMessages } from '@/lib/i18n/client.tsx'
import { counted, format } from '@/lib/i18n/index.ts'
import { initialsOf } from '@/lib/initials.ts'

import { collaboratorColour } from './board-top-bar.tsx'
import { type BoardCameraStore, useBoardCamera } from './use-board-camera.ts'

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
  cameraStore,
  onZoomIn,
  onZoomOut,
  onZoomFit,
  onZoomHundred,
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
  cameraStore: BoardCameraStore
  onZoomIn: () => void
  onZoomOut: () => void
  onZoomFit: () => void
  onZoomHundred: () => void
}) {
  const t = useMessages()
  const locale = useLocale()
  const b = t.board
  const g = b.pages

  const [open, setOpen] = useState(false)
  const [zoomMenuOpen, setZoomMenuOpen] = useState(false)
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
    <div className="pointer-events-none absolute inset-e-5 bottom-4 z-30 flex flex-col items-end gap-2">
      {open && (
        <section
          aria-label={g.title}
          data-testid="board-pages-panel"
          className="pop-in pointer-events-auto flex max-h-[min(32rem,calc(100dvh-7rem))] w-[19.5rem] flex-col overflow-hidden rounded-[0.75rem] border border-line bg-side shadow-panel"
        >
          <div className="flex items-center justify-between border-b border-line px-3.5 py-2.5">
            <div className="flex items-center gap-2">
              <FilesIcon size={14} aria-hidden className="text-muted" />
              <h2 className="text-caption font-semibold text-text">{g.title}</h2>
            </div>
            <button
              type="button"
              aria-label={t.board.items.close}
              onClick={() => setOpen(false)}
              className="grid size-6.5 cursor-pointer place-items-center rounded-md text-muted transition-colors duration-[var(--chrome-fast)] hover:bg-hover hover:text-text active:bg-pressed"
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
              const thumbs = items.pictures
                .flatMap(([, picture]) => (picture.assetId ? [picture.assetId] : []))
                .slice(0, 4)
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
                      'group relative flex items-center gap-2.5 rounded-md px-2 py-1.5 transition-colors',
                      active ? 'bg-accent-soft' : 'hover:bg-hover',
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
                      className="relative grid size-10 shrink-0 cursor-pointer grid-cols-2 grid-rows-2 gap-0.5 overflow-hidden rounded-[0.4375rem] border border-line bg-surface p-0.5"
                    >
                      {thumbs.map((assetId, idx) => (
                        <img
                          key={`${assetId}-${idx}`}
                          src={brandPath(workspaceId, brandId, 'assets', assetId, 'thumbnail')}
                          alt=""
                          draggable={false}
                          className="size-full rounded-[0.125rem] object-cover"
                        />
                      ))}
                      <span
                        aria-hidden
                        className={cn(
                          'pointer-events-none grid place-items-center font-mono text-micro font-semibold',
                          thumbs.length > 0
                            ? 'absolute inset-s-0.5 bottom-0.5 rounded-[0.25rem] bg-bg/90 px-1 leading-4 text-text shadow-sm'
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
                          className="h-6 w-full rounded-md border border-accent bg-surface px-1.5 text-small font-medium text-text focus:outline-none"
                        />
                        <span className="block truncate font-mono text-micro text-muted tabular-nums">
                          {format(g.counts, {
                            sections: counted(locale, g.sectionCount, items.sections.length),
                            pictures: counted(locale, g.pictureCount, items.pictures.length),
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
                        className="min-w-0 flex-1 cursor-pointer rounded-[0.375rem] text-start focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                      >
                        <span className="block truncate text-small font-semibold text-text">{page.name}</span>
                        <span className="block truncate font-mono text-micro text-muted tabular-nums">
                          {format(g.counts, {
                            sections: counted(locale, g.sectionCount, items.sections.length),
                            pictures: counted(locale, g.pictureCount, items.pictures.length),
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
                            className="grid size-5 place-items-center rounded-row border border-side font-mono text-micro font-semibold text-white"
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
                              'grid size-7 shrink-0 cursor-pointer place-items-center rounded-md text-muted transition-opacity hover:bg-hover hover:text-text',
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
                              className="flex w-full cursor-pointer items-center gap-1.5 rounded-[0.4375rem] px-2 py-1 text-start font-mono text-caption text-muted transition-colors hover:bg-hover hover:text-text"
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
                className="flex h-8 w-full cursor-pointer items-center justify-center gap-1.5 rounded-md border border-dashed border-line-strong text-caption font-medium text-muted transition-colors duration-[var(--chrome-fast)] hover:border-accent hover:bg-hover hover:text-text"
              >
                <PlusIcon size={14} aria-hidden />
                <span>{g.add}</span>
              </button>
            </div>
          )}
        </section>
      )}

      {/* Bottom-end unified floating `Pages n/total` + Zoom pill */}
      <div className="pointer-events-auto flex h-8 items-center overflow-hidden rounded-lg border border-line bg-side shadow-panel">
        <button
          type="button"
          data-testid="board-pages-pill"
          aria-label={format(g.buttonLabel, counts)}
          aria-expanded={open}
          onClick={() => setOpen((prev) => !prev)}
          className={cn(
            'inline-flex h-full cursor-pointer items-center gap-1.5 px-2.5 text-caption font-semibold tabular-nums transition-colors duration-[var(--chrome-fast)] focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-accent',
            open ? 'bg-accent-soft text-accent-text' : 'text-text hover:bg-hover active:bg-pressed',
          )}
        >
          <FilesIcon size={14} aria-hidden className={open ? 'text-accent-text' : 'text-muted'} />
          <span>{format(g.button, counts)}</span>
        </button>

        <span aria-hidden className="h-full w-px shrink-0 bg-line" />

        <Menu
          open={zoomMenuOpen}
          onOpenChange={setZoomMenuOpen}
          label={b.zoom.label}
          place={{ side: 'top', align: 'end', sideOffset: 6 }}
          trigger={
            <button
              type="button"
              data-testid="board-zoom-pill"
              className="inline-flex h-full cursor-pointer items-center justify-center gap-1 ps-2.5 pe-2 font-mono text-caption text-text tabular-nums transition-colors duration-[var(--chrome-fast)] hover:bg-hover active:bg-pressed focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-accent"
            >
              <ZoomPercent cameraStore={cameraStore} />
              <CaretDownIcon size={12} aria-hidden className="text-muted" />
            </button>
          }
        >
          <MenuItem label={b.zoom.in} onSelect={onZoomIn} />
          <MenuItem label={b.zoom.out} onSelect={onZoomOut} />
          <MenuDivider />
          <MenuItem label={b.zoom.fit} onSelect={onZoomFit} />
          <MenuItem label={b.zoom.hundred} onSelect={onZoomHundred} />
        </Menu>
      </div>
    </div>
  )
}

/** The zoom in percent, alone re-rendered as the camera moves, so the menu round it is not. */
function ZoomPercent({ cameraStore }: { cameraStore: BoardCameraStore }) {
  const text = `${zoomPercent(useBoardCamera(cameraStore).zoom)}%`
  return <span>{text}</span>
}
