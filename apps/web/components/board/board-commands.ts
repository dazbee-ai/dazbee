'use client'

// What the Board does for each action of its shortcut tables, by key or from its right-click menu,
// and its side of the clipboard: the copy, cut and paste events' Board items, the copy a menu's Copy
// keeps in the tab, and Copy as PNG's picture.
import type { RefObject } from 'react'

import {
  BOARD_TOOL_ACTIONS,
  type BoardAction,
  type BoardAlign,
  boardClipboardOf,
  boardClipboardText,
  type BoardEngine,
  buildAlignChanges,
  buildCopyChanges,
  buildDeleteChanges,
  buildDistributeChanges,
  buildLockChanges,
  buildMoveChanges,
  buildPasteChanges,
  buildStackChanges,
  itemsOnPage,
  materializePagesChanges,
  pictureAsPng,
} from '@dazbee/editor/board'
import { toWorld } from '@dazbee/editor/camera'
import { NUDGES, type ShortcutAction } from '@dazbee/editor/shortcuts'
import {
  BOARD_CLIPBOARD_TYPE,
  type BoardChange,
  BoardClipboard,
  type BoardContent,
  type BoardPageId,
  type Point,
} from '@dazbee/schema'

import type { BoardLink } from '@/lib/board/board-link.ts'
import { brandPath } from '@/lib/brand-routes.ts'

export interface BoardCommandsDeps {
  workspaceId: string
  brandId: string
  boardId: string
  engineRef: RefObject<BoardEngine | null>
  linkRef: RefObject<BoardLink | null>
  pageIdRef: RefObject<BoardPageId>
  setOpenCommentId: (id: string | null) => void
  setPendingCommentAt: (at: Point | null) => void
  setRenamingSectionId: (id: string | null) => void
  openShortcuts: () => void
  /** Pictures pasted as files, placed from `at` on. */
  pasteFiles: (files: FileList, at: Point) => void
  /** Says Copy as PNG put nothing on the clipboard. */
  pngNotCopied: () => void
}

export interface BoardCommands {
  /** Does what an action asks, at a place on the board for a paste (`at`); whether it had something to do. */
  run(action: BoardAction, at?: Point): boolean
  /** Puts the picked items on a copy or a cut event's clipboard, and keeps them; whether there were any. */
  copyTo(data: DataTransfer, cut: boolean): boolean
  /** Pastes what a paste event brings: Board items, or pictures as files; whether it took any. */
  pasteFrom(data: DataTransfer | null): boolean
  /** Whether the menu's Paste has something to paste: the copy this tab keeps. */
  canPaste(): boolean
  /** The picture Copy as PNG copies: the one picked, a picture showing an asset; else null. */
  pngPicture(): string | null
}

/** How far Duplicate puts the copies from what they copy, in board pixels, right and down. */
const DUPLICATE_OFFSET = 24
/** Where each Align action lines the picked items up. */
const ALIGNS: Partial<Record<BoardAction, BoardAlign>> = {
  alignLeft: 'left',
  alignCentre: 'centre',
  alignRight: 'right',
  alignTop: 'top',
  alignMiddle: 'middle',
  alignBottom: 'bottom',
}

/** The last Board items copied in this tab, on any Board: what the menu's Paste pastes. */
let kept: BoardClipboard | null = null

export function createBoardCommands(deps: BoardCommandsDeps): BoardCommands {
  const { engineRef, linkRef, pageIdRef } = deps

  /** The picked items on the clipboard, as copying them puts them; null with nothing to copy. */
  function clipOf(): BoardClipboard | null {
    const engine = engineRef.current
    const content = linkRef.current?.state().content
    if (!engine || !content) return null
    const { brandId, boardId } = deps
    return boardClipboardOf(content, engine.snapshot().selectedIds, { brandId, boardId, pageId: pageIdRef.current })
  }

  /** The middle of the view, in board pixels. */
  function viewMiddle(engine: BoardEngine): Point {
    const { camera, viewport } = engine.snapshot()
    return toWorld(camera, { x: viewport.width / 2, y: viewport.height / 2 })
  }

  /** Pastes Board items, the pasted ones picked; whether any were pasted. */
  function paste(clip: BoardClipboard, at?: Point): boolean {
    const engine = engineRef.current
    const link = linkRef.current
    if (!engine || !link || link.state().access !== 'edit') return false
    const content = link.state().content
    const made = buildPasteChanges(content, clip, {
      brandId: deps.brandId,
      boardId: deps.boardId,
      pageId: pageIdRef.current,
      centre: at ?? viewMiddle(engine),
      nextId: () => crypto.randomUUID(),
    })
    if (made.changes.length === 0) return false
    if (link.edit([...materializePagesChanges(content), ...made.changes]) !== null) engine.setSelected(made.ids)
    return true
  }

  /** Copies the picked picture to the system clipboard as a PNG, while the key or click that asked still lets the page write it. */
  function copyPng(): boolean {
    const pictureId = pngPicture()
    const assetId = pictureId && linkRef.current?.state().content.pictures[pictureId]?.assetId
    if (!assetId) return false
    if (typeof ClipboardItem === 'undefined' || !navigator.clipboard?.write) {
      deps.pngNotCopied()
      return true
    }
    const png = fetch(brandPath(deps.workspaceId, deps.brandId, 'assets', assetId))
      .then((res) => {
        if (!res.ok) throw new Error(`asset ${res.status}`)
        return res.arrayBuffer()
      })
      .then((buffer) => pictureAsPng(new Uint8Array(buffer)))
      .then((bytes) => {
        if (!bytes) throw new Error('not a picture')
        return new Blob([new Uint8Array(bytes)], { type: 'image/png' })
      })
    // The write may be refused before the browser reads the picture: its own failure then reaches no one.
    png.catch(() => undefined)
    try {
      navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]).catch(deps.pngNotCopied)
    } catch {
      deps.pngNotCopied()
    }
    return true
  }

  function pngPicture(): string | null {
    const selected = engineRef.current?.snapshot().selectedIds ?? []
    const id = selected.length === 1 ? selected[0] : undefined
    return id && linkRef.current?.state().content.pictures[id]?.assetId ? id : null
  }

  function run(action: BoardAction, at?: Point): boolean {
    const engine = engineRef.current
    const link = linkRef.current
    if (!engine || !link) return false
    const tool = BOARD_TOOL_ACTIONS[action]
    if (tool) {
      engine.setTool(tool)
      return true
    }
    const content = link.state().content
    const selected = engine.snapshot().selectedIds
    /** Sends changes to the picked items; whether any were picked. */
    const send = (changes: BoardChange[]) => {
      if (changes.length > 0) link.edit(changes)
      return selected.length > 0
    }
    const nudge = NUDGES[action as ShortcutAction]
    if (nudge) return send(selected.length > 0 ? buildMoveChanges(content, selected, nudge[0], nudge[1]) : [])
    const edge = ALIGNS[action]
    if (edge) return send(buildAlignChanges(content, selected, edge))
    switch (action) {
      case 'undo':
        link.undo()
        return true
      case 'redo':
        link.redo()
        return true
      case 'copy': {
        const clip = clipOf()
        if (!clip) return false
        kept = clip
        const text = boardClipboardText(clip)
        if (text) void navigator.clipboard?.writeText(text).catch(() => undefined)
        return true
      }
      case 'cut':
        if (!run('copy')) return false
        return run('delete')
      case 'paste':
        return kept !== null && paste(kept, at)
      case 'copyPng':
        return copyPng()
      case 'deselect':
        deps.setOpenCommentId(null)
        deps.setPendingCommentAt(null)
        engine.setTool('select')
        engine.setSelected([])
        return true
      case 'selectAll': {
        const page = itemsOnPage(content, pageIdRef.current)
        engine.setSelected([...page.sections, ...page.pictures, ...page.notes].map(([id]) => id))
        return true
      }
      case 'delete': {
        if (selected.length === 0) return false
        send(buildDeleteChanges(content, selected))
        engine.setSelected([])
        return true
      }
      case 'duplicate': {
        const made = buildCopyChanges(content, selected, DUPLICATE_OFFSET, DUPLICATE_OFFSET, () => crypto.randomUUID())
        if (made.changes.length === 0) return selected.length > 0
        if (link.edit([...materializePagesChanges(content), ...made.changes]) !== null)
          engine.setSelected(selected.flatMap((id) => made.copies.get(id) ?? []))
        return true
      }
      case 'rename':
        return rename(content, selected)
      case 'bringToFront':
      case 'sendToBack':
        return send(buildStackChanges(content, selected, action === 'bringToFront' ? 'front' : 'back'))
      case 'lock':
        return send(buildLockChanges(content, selected))
      case 'distributeHorizontal':
      case 'distributeVertical':
        return send(
          buildDistributeChanges(content, selected, action === 'distributeHorizontal' ? 'horizontal' : 'vertical'),
        )
      case 'zoomIn':
        engine.zoomIn()
        return true
      case 'zoomOut':
        engine.zoomOut()
        return true
      case 'zoomToFit':
        engine.fitPage()
        return true
      case 'zoomTo100':
        engine.zoomTo(1)
        return true
      case 'shortcuts':
        deps.openShortcuts()
        return true
      default:
        return false
    }
  }

  /** Renames the one picked section, or starts typing in the one picked note; whether one was picked. */
  function rename(content: BoardContent, selected: readonly string[]): boolean {
    const id = selected.length === 1 ? selected[0] : undefined
    if (id && content.sections[id]) deps.setRenamingSectionId(id)
    else if (id && content.notes[id]) engineRef.current?.editNote(id)
    else return false
    return true
  }

  function copyTo(data: DataTransfer, cut: boolean): boolean {
    const clip = clipOf()
    if (!clip) return false
    data.setData(BOARD_CLIPBOARD_TYPE, JSON.stringify(clip))
    data.setData('text/plain', boardClipboardText(clip))
    kept = clip
    if (cut) run('delete')
    return true
  }

  function pasteFrom(data: DataTransfer | null): boolean {
    if (linkRef.current?.state().access !== 'edit') return false
    const own = data?.getData(BOARD_CLIPBOARD_TYPE)
    if (own) {
      const clip = parsed(own)
      return clip !== null && paste(clip)
    }
    const files = data?.files
    const engine = engineRef.current
    if (!files || files.length === 0 || !engine || ![...files].some((f) => f.type.startsWith('image/'))) return false
    deps.pasteFiles(files, viewMiddle(engine))
    return true
  }

  return {
    run,
    copyTo,
    pasteFrom,
    canPaste: () => kept !== null,
    pngPicture,
  }
}

/** Board items as a paste event brings them, or null when they don't read as such. */
function parsed(text: string): BoardClipboard | null {
  try {
    const clip = BoardClipboard.safeParse(JSON.parse(text))
    return clip.success ? clip.data : null
  } catch {
    return null
  }
}
