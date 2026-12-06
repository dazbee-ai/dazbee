import { describe, expect, it } from 'vitest'

import { matchesKey, shortcutFor, SHORTCUTS } from '../shortcuts.ts'
import { BOARD_ROWS, BOARD_SHARED, BOARD_SHORTCUTS, boardShortcutFor, boardViewAction } from './board-shortcuts.ts'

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

  it('picks its tools by S, Shift+S, X, C, V, H and I', () => {
    expect(['S', 'Shift+S', 'X', 'C', 'V', 'H', 'I'].map((spec) => boardShortcutFor(press(spec)))).toEqual([
      'toolNote',
      'toolSection',
      'toolConnector',
      'toolComment',
      'toolSelect',
      'toolHand',
      'assets',
    ])
  })

  it('offers a tab with view access only panning, zooming and picking', () => {
    const offered = BOARD_ROWS.filter((row) => boardViewAction(row.action)).map((row) => row.action)
    expect(offered).toEqual([
      'selectAll',
      'deselect',
      'toolSelect',
      'toolHand',
      'zoomIn',
      'zoomOut',
      'zoomToFit',
      'zoomTo100',
    ])
  })
})
