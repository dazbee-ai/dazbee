'use client'

// What the Board does for each action of its shortcut tables.
import type { RefObject } from 'react'

import {
  BOARD_TOOL_ACTIONS,
  type BoardAction,
  type BoardEngine,
  buildCopyChanges,
  buildDeleteChanges,
  buildMoveChanges,
  buildStackChanges,
  itemsOnPage,
  materializePagesChanges,
} from '@dazbee/editor/board'
import { NUDGES, type ShortcutAction } from '@dazbee/editor/shortcuts'
import type { BoardPageId, Point } from '@dazbee/schema'

import type { BoardLink } from '@/lib/board/board-link.ts'

/** How far Duplicate puts the copies from what they copy, in board pixels, right and down. */
const DUPLICATE_OFFSET = 24

/** Does what a key of the Board's tables asks; whether it took the key. */
export function runBoardAction(
  action: BoardAction,
  {
    engineRef,
    linkRef,
    pageIdRef,
    setOpenCommentId,
    setPendingCommentAt,
  }: {
    engineRef: RefObject<BoardEngine | null>
    linkRef: RefObject<BoardLink | null>
    pageIdRef: RefObject<BoardPageId>
    setOpenCommentId: (id: string | null) => void
    setPendingCommentAt: (at: Point | null) => void
  },
): boolean {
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
  const nudge = NUDGES[action as ShortcutAction]
  if (nudge) {
    const changes = selected.length > 0 ? buildMoveChanges(content, selected, nudge[0], nudge[1]) : []
    if (changes.length > 0) link.edit(changes)
    return selected.length > 0
  }
  switch (action) {
    case 'undo':
      link.undo()
      return true
    case 'redo':
      link.redo()
      return true
    case 'deselect':
      setOpenCommentId(null)
      setPendingCommentAt(null)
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
      const changes = buildDeleteChanges(content, selected)
      if (changes.length > 0) link.edit(changes)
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
    case 'bringToFront':
    case 'sendToBack': {
      const changes = buildStackChanges(content, selected, action === 'bringToFront' ? 'front' : 'back')
      if (changes.length > 0) link.edit(changes)
      return selected.length > 0
    }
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
    default:
      return false
  }
}
