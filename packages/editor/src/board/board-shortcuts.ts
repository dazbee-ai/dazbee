// What the Board can be asked to do by key: the editor's shortcut table's rows the Board shares,
// matched by the editor's rules, and the Board's own rows beside it. The Board reads it to act on
// keys, and its tool rail, menus and shortcuts list to show them; no key is spelled anywhere else.
import {
  matchesKey,
  SHORTCUT_GROUPS,
  type ShortcutAction,
  type ShortcutGroup,
  SHORTCUTS,
  viewAction,
} from '../shortcuts.ts'
import type { BoardTool } from './board-layout.ts'

/** The Board's own rows: its tools and actions the editor has not, keyed as the editor's table is. */
export const BOARD_SHORTCUTS = [
  { action: 'toolNote', keys: ['S'], group: 'tools' },
  { action: 'toolSection', keys: ['Shift+S'], group: 'tools' },
  { action: 'toolConnector', keys: ['X'], group: 'tools' },
  { action: 'toolComment', keys: ['C'], group: 'tools' },
  { action: 'tidyUp', keys: ['Mod+Alt+T'], group: 'align' },
] as const satisfies readonly { action: string; keys: readonly string[]; group: ShortcutGroup }[]

export type BoardOwnAction = (typeof BOARD_SHORTCUTS)[number]['action']

/** The editor table's actions the Board answers, with the editor's keys. */
export const BOARD_SHARED = [
  'undo',
  'redo',
  'copy',
  'copyPng',
  'cut',
  'paste',
  'selectAll',
  'deselect',
  'delete',
  'duplicate',
  'rename',
  'toolSelect',
  'toolHand',
  'toolText',
  'bringToFront',
  'sendToBack',
  'lock',
  'alignLeft',
  'alignCentre',
  'alignRight',
  'alignTop',
  'alignMiddle',
  'alignBottom',
  'distributeHorizontal',
  'distributeVertical',
  'nudgeLeft',
  'nudgeRight',
  'nudgeUp',
  'nudgeDown',
  'nudgeLeftFar',
  'nudgeRightFar',
  'nudgeUpFar',
  'nudgeDownFar',
  'zoomIn',
  'zoomOut',
  'zoomToFit',
  'zoomTo100',
  'assets',
  'shortcuts',
] as const satisfies readonly ShortcutAction[]

export type BoardSharedAction = (typeof BOARD_SHARED)[number]
export type BoardAction = BoardSharedAction | BoardOwnAction

/** A row of either table as the Board reads it. */
export interface BoardRow {
  action: BoardAction
  keys: readonly string[]
  byPlace: boolean
  group: ShortcutGroup
  own: boolean
}

const sharedRows: BoardRow[] = SHORTCUTS.flatMap((row) =>
  (BOARD_SHARED as readonly string[]).includes(row.action)
    ? [
        {
          action: row.action as BoardSharedAction,
          keys: row.keys,
          byPlace: 'byPlace' in row && row.byPlace === true,
          group: row.group,
          own: false,
        },
      ]
    : [],
)
const ownRows: BoardRow[] = BOARD_SHORTCUTS.map((row) => ({ ...row, byPlace: false, own: true }))

/** Every row the Board answers: the shared ones in the editor table's order, then its own. */
export const BOARD_ROWS: readonly BoardRow[] = [...sharedRows, ...ownRows]

/** The tool each tool key picks on the Board; `assets` opens Add picture, as the picture tool. */
export const BOARD_TOOL_ACTIONS: Readonly<Partial<Record<BoardAction, BoardTool>>> = {
  toolSelect: 'select',
  toolHand: 'hand',
  toolNote: 'note',
  toolText: 'text',
  toolSection: 'section',
  toolConnector: 'connector',
  toolComment: 'comment',
  assets: 'picture',
}

/**
 * What the Board's shortcuts list shows: each group in the editor's order, with the rows of either
 * table in it, shared ones first in the editor table's order; a tab with view access lists only the
 * rows it offers (`boardViewAction`).
 */
export function boardShortcutsList({ viewOnly = false }: { viewOnly?: boolean } = {}) {
  return SHORTCUT_GROUPS.map((group) => ({
    group,
    rows: BOARD_ROWS.filter((r) => r.group === group && (!viewOnly || boardViewAction(r.action))),
  })).filter(({ rows }) => rows.length > 0)
}

/**
 * Whether a tab with view access offers a Board action: pan, zoom, pick and copy, never an edit;
 * the Board's own rows each make an item, so none of them, and nor does Add picture (`assets`).
 */
export function boardViewAction(action: BoardAction): boolean {
  const row = BOARD_ROWS.find((r) => r.action === action)
  return row !== undefined && !row.own && action !== 'assets' && viewAction(action as ShortcutAction)
}

type KeyPress = Parameters<typeof matchesKey>[1]

/** The Board action a key press asks for, if any, by the editor table's matching rules. */
export function boardShortcutFor(e: KeyPress): BoardAction | null {
  for (const row of BOARD_ROWS) {
    if (row.keys.some((spec) => matchesKey(spec, e, { byPlace: row.byPlace }))) return row.action
  }
  return null
}

/** The first key of a Board action, as the editor's table spells it, for a tooltip or a menu. */
export function boardKeyOf(action: BoardAction): string | undefined {
  return BOARD_ROWS.find((r) => r.action === action)?.keys[0]
}
