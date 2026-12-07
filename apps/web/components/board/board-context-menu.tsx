'use client'

// The Board's right-click menu (`mocks/04-board/mood-menu`): on an item, Copy, Paste, Duplicate,
// Copy as PNG on a picture, Bring to front, Send to back, Lock, Move to page ▸ and Delete, each with
// its key from the Board's shortcut tables; on empty board, Paste alone. A right-click on an item not
// picked picks it first. A tab with view access is offered only Copy and Copy as PNG. Every row runs
// the same command as its key.
import { cloneElement, type MouseEvent, type ReactElement, type ReactNode, type RefObject, useState } from 'react'

import { type BoardAction, type BoardEngine, boardKeyOf, hitTestBoard, itemsOnPage } from '@dazbee/editor/board'
import { type BoardContent, type BoardPageId, orderedBoardPages, type Point } from '@dazbee/schema'

import {
  ArrowDownIcon,
  ArrowRightIcon,
  ArrowUpIcon,
  ClipboardIcon,
  CopyIcon,
  FilesIcon,
  ImageIcon,
  LockSimpleIcon,
  LockSimpleOpenIcon,
  TrashIcon,
} from '@/components/ui/icons.tsx'
import { MENU_KEY } from '@/components/ui/looks.ts'
import { MenuDivider, MenuItem, MenuSub, RightClickMenu } from '@/components/ui/menu.tsx'
import { useMessages } from '@/lib/i18n/client.tsx'
import { keyLabel } from '@/lib/shortcut-keys.ts'

import type { BoardCommands } from './board-commands.ts'

/** The menu open at a right-click: where it went down on the board, and whether on picked items or empty board. */
interface BoardMenuOpen {
  at: Point
  on: 'items' | 'board'
}

/** The parts a right-click picks and the menu acts on: pictures, notes, sections and connectors. */
const PICKABLE = new Set(['picture', 'note', 'section', 'connector'])

/** An action's key as it reads on this computer, from the Board's tables. */
const keyFor = (action: BoardAction) => {
  const key = boardKeyOf(action)
  return key ? keyLabel(key) : undefined
}

/** The right-click menu over the Board's canvas (`children`), which picks what the right-click is on. */
export function BoardContextMenu({
  engineRef,
  commands,
  content,
  pageId,
  canEdit,
  onMoveToPage,
  children,
}: {
  engineRef: RefObject<BoardEngine | null>
  commands: RefObject<BoardCommands | null>
  content: BoardContent
  pageId: BoardPageId
  canEdit: boolean
  onMoveToPage: (pageId: BoardPageId) => void
  children: ReactElement<{ onContextMenu?: (event: MouseEvent<HTMLElement>) => void }>
}) {
  const t = useMessages()
  const [menu, setMenu] = useState<BoardMenuOpen | null>(null)

  const onContextMenu = (event: MouseEvent<HTMLElement>) => {
    const engine = engineRef.current
    if (!engine) return event.preventDefault()
    const { camera } = engine.snapshot()
    const at = engine.worldFromClient(event.clientX, event.clientY)
    const box = event.currentTarget.getBoundingClientRect()
    const screen = { x: event.clientX - box.left, y: event.clientY - box.top }
    const hit = hitTestBoard(itemsOnPage(content, pageId), at, screen, camera)
    if (hit && PICKABLE.has(hit.kind)) {
      if (!engine.snapshot().selectedIds.includes(hit.id)) engine.setSelected([hit.id])
      setMenu({ at, on: 'items' })
      return
    }
    if (!hit && canEdit) {
      engine.setSelected([])
      setMenu({ at, on: 'board' })
      return
    }
    // Nothing to offer here: neither this menu nor the browser's.
    event.preventDefault()
  }

  return (
    <RightClickMenu
      area={cloneElement(children, { onContextMenu })}
      open={menu !== null}
      onOpenChange={(open) => {
        if (!open) setMenu(null)
      }}
      label={t.board.menu.label}
      testId="board-menu"
      className="min-w-56"
    >
      {menu && (
        <BoardMenuRows
          menu={menu}
          commands={commands}
          content={content}
          pageId={pageId}
          canEdit={canEdit}
          selectedIds={engineRef.current?.snapshot().selectedIds ?? []}
          onMoveToPage={onMoveToPage}
        />
      )}
    </RightClickMenu>
  )
}

/** The open menu's rows, for what is picked as it opens. */
function BoardMenuRows({
  menu,
  commands,
  content,
  pageId,
  canEdit,
  selectedIds,
  onMoveToPage,
}: {
  menu: BoardMenuOpen
  commands: RefObject<BoardCommands | null>
  content: BoardContent
  pageId: BoardPageId
  canEdit: boolean
  selectedIds: readonly string[]
  onMoveToPage: (pageId: BoardPageId) => void
}) {
  const t = useMessages()
  const a = t.editor.actions
  const m = t.board.menu
  const run = (action: BoardAction) => () => commands.current?.run(action, menu.at)
  const row = (action: BoardAction, label: string, icon: ReactNode, danger = false) => (
    <MenuItem action={action} label={label} danger={danger} onSelect={run(action)}>
      <RowBody icon={icon} label={label} keys={keyFor(action)} />
    </MenuItem>
  )
  const paste = (
    <MenuItem
      action="paste"
      label={a.paste}
      why={commands.current?.canPaste() ? null : m.nothingToPaste}
      onSelect={run('paste')}
    >
      <RowBody icon={<ClipboardIcon size={15} />} label={a.paste} keys={keyFor('paste')} />
    </MenuItem>
  )
  if (menu.on === 'board') return paste

  const items = selectedIds.filter((id) => content.pictures[id] || content.notes[id] || content.sections[id])
  const png = commands.current?.pngPicture() != null
  const lockable = selectedIds.flatMap((id) => {
    const record = content.pictures[id] ?? content.notes[id] ?? content.sections[id] ?? content.connectors[id]
    return record ? [record] : []
  })
  const allLocked = lockable.length > 0 && lockable.every((record) => record.locked === true)
  const otherPages = orderedBoardPages(content).filter((p) => p.id !== pageId)
  const copyRows = (
    <>
      {items.length > 0 && row('copy', a.copy, <CopyIcon size={15} />)}
      {canEdit && paste}
      {canEdit && items.length > 0 && row('duplicate', a.duplicate, <FilesIcon size={15} />)}
      {png && row('copyPng', a.copyPng, <ImageIcon size={15} />)}
    </>
  )
  if (!canEdit) return copyRows
  return (
    <>
      {copyRows}
      <MenuDivider />
      {items.length > 0 && row('bringToFront', a.bringToFront, <ArrowUpIcon size={15} />)}
      {items.length > 0 && row('sendToBack', a.sendToBack, <ArrowDownIcon size={15} />)}
      {lockable.length > 0 &&
        row(
          'lock',
          allLocked ? m.unlock : m.lock,
          allLocked ? <LockSimpleOpenIcon size={15} /> : <LockSimpleIcon size={15} />,
        )}
      {items.length > 0 && otherPages.length > 0 && (
        <MenuSub label={t.board.selection.moveToPage} testId="board-menu-move" icon={<ArrowRightIcon size={15} />}>
          {otherPages.map((target) => (
            <MenuItem key={target.id} label={target.page.name} onSelect={() => onMoveToPage(target.id)} />
          ))}
        </MenuSub>
      )}
      <MenuDivider />
      {row('delete', a.delete, <TrashIcon size={15} />, true)}
    </>
  )
}

/** A row's icon, words and key, the icon in a column of its own so the words line up. */
function RowBody({ icon, label, keys }: { icon: ReactNode; label: string; keys: string | undefined }) {
  return (
    <>
      <span className="flex min-w-0 flex-1 items-center gap-2.5">
        <span aria-hidden className="grid size-[15px] shrink-0 place-items-center text-muted">
          {icon}
        </span>
        <span className="truncate">{label}</span>
      </span>
      {keys && <kbd className={MENU_KEY}>{keys}</kbd>}
    </>
  )
}
