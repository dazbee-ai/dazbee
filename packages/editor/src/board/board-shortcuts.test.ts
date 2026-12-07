import { describe, expect, it } from 'vitest'

import { matchesKey, shortcutFor, SHORTCUTS, shortcutsList } from '../shortcuts.ts'
import {
  BOARD_SHARED,
  BOARD_SHORTCUTS,
  boardShortcutFor,
  boardShortcutsList,
  boardViewAction,
} from './board-shortcuts.ts'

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

describe('boardShortcutFor', () => {
  it('matches editor keys for shared actions, ignores non-shared editor keys, and keeps own keys collision-free', () => {
    const shared = new Set<string>(BOARD_SHARED)
    for (const row of SHORTCUTS) {
      for (const spec of row.keys) {
        const expected = shared.has(row.action) ? shortcutFor(press(spec)) : null
        expect([spec, boardShortcutFor(press(spec))]).toEqual([spec, expected])
      }
    }
    for (const row of BOARD_SHORTCUTS) {
      for (const spec of row.keys) {
        expect([spec, shortcutFor(press(spec))]).toEqual([spec, null])
        expect(SHORTCUTS.some((r) => r.keys.some((other) => matchesKey(other, press(spec))))).toBe(false)
      }
    }
    expect(boardShortcutFor(press('Mod+Alt+T'))).toBe('tidyUp')
  })
})

describe('boardShortcutsList & boardViewAction', () => {
  it('matches editor shortcut labels for shared actions and restricts view-only tabs to read-only actions', () => {
    const editor = new Map(shortcutsList().flatMap(({ rows }) => rows.map((row) => [row.action as string, row.keys])))
    for (const { rows } of boardShortcutsList()) {
      for (const row of rows) if (!row.own) expect([row.action, row.keys]).toEqual([row.action, editor.get(row.action)])
    }
    const viewing = boardShortcutsList({ viewOnly: true }).flatMap(({ rows }) => rows.map((row) => row.action))
    expect(viewing.every((action) => boardViewAction(action))).toBe(true)
    expect(viewing).toContain('shortcuts')
    expect(boardViewAction('tidyUp')).toBe(false)
    expect(boardViewAction('delete')).toBe(false)
  })
})
