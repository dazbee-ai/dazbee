import { describe, expect, it } from 'vitest'

import { matchesKey, shortcutFor, SHORTCUTS, shortcutsList } from '../shortcuts.ts'
import {
  BOARD_ROWS,
  BOARD_SHARED,
  BOARD_SHORTCUTS,
  boardShortcutFor,
  boardShortcutsList,
  boardViewAction,
} from './board-shortcuts.ts'

/** A key press as the table spells it: a letter typed, another character as typed, any other key by its code. */
function press(spec: string) {
  const parts = spec.split('+')
  const key = parts.at(-1) ?? ''
  const letter = /^[A-Z]$/.test(key)
  const shift = parts.includes('Shift')
  return {
    key: letter ? (shift ? key : key.toLowerCase()) : key,
    code: letter ? `Key${key}` : key,
    ctrlKey: parts.includes('Mod'),
    metaKey: false,
    shiftKey: shift,
    altKey: parts.includes('Alt'),
  }
}

describe('the Board’s keys', () => {
  it('does for every shared key what the editor does', () => {
    for (const row of SHORTCUTS.filter((r) => (BOARD_SHARED as readonly string[]).includes(r.action))) {
      for (const spec of row.keys) {
        expect([spec, boardShortcutFor(press(spec))]).toEqual([spec, shortcutFor(press(spec))])
      }
    }
  })

  it('gives its own rows keys that no row of the editor’s table has', () => {
    for (const row of BOARD_SHORTCUTS) {
      for (const spec of row.keys) {
        expect([spec, shortcutFor(press(spec))]).toEqual([spec, null])
        expect(SHORTCUTS.some((r) => r.keys.some((other) => matchesKey(other, press(spec))))).toBe(false)
      }
    }
  })

  it('answers no editor key it does not share', () => {
    const shared = new Set<string>(BOARD_SHARED)
    for (const row of SHORTCUTS.filter((r) => !shared.has(r.action))) {
      for (const spec of row.keys) expect([spec, boardShortcutFor(press(spec))]).toEqual([spec, null])
    }
  })

  it('picks its tools by S, T, Shift+S, X, C, V, H and I', () => {
    expect(['S', 'T', 'Shift+S', 'X', 'C', 'V', 'H', 'I'].map((spec) => boardShortcutFor(press(spec)))).toEqual([
      'toolNote',
      'toolText',
      'toolSection',
      'toolConnector',
      'toolComment',
      'toolSelect',
      'toolHand',
      'assets',
    ])
  })

  it('offers a tab with view access only panning, zooming, picking, copying and the shortcuts list', () => {
    const offered = BOARD_ROWS.filter((row) => boardViewAction(row.action)).map((row) => row.action)
    expect(offered).toEqual([
      'copy',
      'copyPng',
      'selectAll',
      'deselect',
      'toolSelect',
      'toolHand',
      'zoomIn',
      'zoomOut',
      'zoomToFit',
      'zoomTo100',
      'shortcuts',
    ])
  })
})

describe('boardShortcutsList', () => {
  it('lists each shared action with the keys the editor’s list shows for it', () => {
    const editor = new Map(shortcutsList().flatMap(({ rows }) => rows.map((row) => [row.action as string, row.keys])))
    for (const { rows } of boardShortcutsList()) {
      for (const row of rows) if (!row.own) expect([row.action, row.keys]).toEqual([row.action, editor.get(row.action)])
    }
  })

  it('lists the Board’s own tools under Tools, and to a tab with view access only what it offers', () => {
    const tools = boardShortcutsList()
      .find(({ group }) => group === 'tools')
      ?.rows.map((row) => row.action)
    expect(tools).toEqual([
      'toolSelect',
      'toolHand',
      'toolText',
      'toolNote',
      'toolSection',
      'toolConnector',
      'toolComment',
    ])
    const viewing = boardShortcutsList({ viewOnly: true }).flatMap(({ rows }) => rows.map((row) => row.action))
    expect(viewing.every((action) => boardViewAction(action))).toBe(true)
    expect(viewing).toContain('shortcuts')
  })

  it('answers Tidy up by its own key, under Align, and not in a tab with view access', () => {
    expect(boardShortcutFor(press('Mod+Alt+T'))).toBe('tidyUp')
    const align = boardShortcutsList().find(({ group }) => group === 'align')
    expect(align?.rows.map((row) => row.action)).toContain('tidyUp')
    expect(boardViewAction('tidyUp')).toBe(false)
  })
})
