import { describe, expect, it, vi } from 'vitest'

import { FALLBACK_FAMILIES } from '@dazbee/fonts'
import { loadFontFiles } from '@dazbee/fonts/node'
import { resourceCache } from '@dazbee/renderer'
import { loadCanvasKit } from '@dazbee/renderer/node'
import type { BoardNote } from '@dazbee/schema'

import type { StageFieldDeps } from '../gestures/stage-field.ts'
import { boardNoteField, NOTE_MOST, type NoteKey } from './board-note-field.ts'
import { boardText } from './board-text.ts'

const ck = await loadCanvasKit()
const fonts = resourceCache(ck).resources({
  fonts: loadFontFiles(),
  fallbackFamilies: [...FALLBACK_FAMILIES],
  images: {},
})
const text = boardText(ck, () => fonts)
const LONG = 'Bright outdoors daylight with the can on a picnic blanket, warm and not orange, by the lake at noon'

type FieldDeps = Pick<StageFieldDeps, 'input' | 'editing' | 'onTextSelection' | 'caret'>

function noteFieldOver(start: Partial<BoardNote> = {}) {
  const notes: Record<string, BoardNote> = {
    n1: { x: 100, y: 50, width: 220, height: 220, order: 'a0', text: 'Hello world', ...start },
  }
  let field: FieldDeps | null = null
  let composing = false
  const ended = vi.fn()
  let pending: (() => void) | null = null
  const schedulePause = vi.fn((_ms: number, run: () => void) => {
    pending = run
    return () => (pending = null)
  })
  const typing = boardNoteField({
    ck,
    layout: text.layout,
    note: (id) => notes[id],
    openField: (deps) => {
      field = deps
      return { composing: () => composing, keyTaken: () => {}, place: () => {} }
    },
    clientOf: (world) => ({ x: world.x * 2 + 10, y: world.y * 2 + 20 }),
    zoom: () => 2,
    changed: () => {},
    ended,
    after: schedulePause,
  })
  if (!field) throw new Error('no field opened')
  return {
    typing,
    field: field as FieldDeps,
    notes,
    ended,
    schedulePause,
    pauseRunsOut: () => pending?.(),
    setComposing: (on: boolean) => (composing = on),
  }
}

const key = (name: string, shiftKey = false): NoteKey => ({
  key: name,
  shiftKey,
  altKey: false,
  ctrlKey: false,
  metaKey: false,
})

describe('boardNoteField', () => {
  it('opens/closes typing lifecycle, skips missing or deleted notes, and commits once on change', () => {
    const { typing, field, notes, ended } = noteFieldOver()
    const told = vi.fn()
    field.onTextSelection(told)
    typing.start('gone')
    expect(typing.typing()).toBeNull()
    expect(field.editing()).toBeNull()

    typing.start('n1')
    expect(field.editing()).toEqual({ id: 'n1', frameId: 'n1' })
    expect(field.input.fieldText()).toEqual({ value: 'Hello world', start: 11, end: 11 })
    field.input.fieldChanged({ value: 'Hello world!', start: 12, end: 12 }, null)
    field.input.fieldChanged({ value: 'Hello world!!', start: 13, end: 13 }, null)
    expect(ended).not.toHaveBeenCalled()
    typing.stop()
    expect(ended).toHaveBeenCalledOnce()
    expect(ended).toHaveBeenCalledWith('n1', 'Hello world!!', true)
    expect(told.mock.calls.length).toBeGreaterThanOrEqual(2)
    expect(field.editing()).toBeNull()

    // No-op when unchanged or deleted mid-session
    typing.start('n1')
    typing.stop()
    typing.start('n1')
    field.input.fieldChanged({ value: 'Hello', start: 5, end: 5 }, null)
    delete notes.n1
    typing.stop()
    expect(ended).toHaveBeenCalledOnce()
  })

  it('commits typing bursts on pause, and reports empty text items only on stop', () => {
    const { typing, field, ended, pauseRunsOut } = noteFieldOver()
    typing.start('n1')
    field.input.fieldChanged({ value: 'Hello world!', start: 12, end: 12 }, null)
    pauseRunsOut()
    expect(ended).toHaveBeenLastCalledWith('n1', 'Hello world!', false)
    expect(typing.typing()).toMatchObject({ noteId: 'n1' })
    field.input.fieldChanged({ value: 'Hello world!?', start: 13, end: 13 }, null)
    typing.pause()
    expect(ended).toHaveBeenLastCalledWith('n1', 'Hello world!?', false)
    typing.stop()
    expect(ended).toHaveBeenCalledTimes(2)

    const textItem = noteFieldOver({ kind: 'text', text: '' })
    textItem.typing.start('n1')
    textItem.typing.stop()
    expect(textItem.ended).toHaveBeenCalledWith('n1', '', true)
    textItem.ended.mockClear()
    textItem.typing.start('n1')
    textItem.field.input.fieldChanged({ value: 'A', start: 1, end: 1 }, null)
    textItem.field.input.fieldChanged({ value: '', start: 0, end: 0 }, null)
    textItem.pauseRunsOut()
    expect(textItem.ended).not.toHaveBeenCalled()

    const emptyNote = noteFieldOver({ text: '' })
    emptyNote.typing.start('n1')
    emptyNote.typing.stop()
    expect(emptyNote.ended).not.toHaveBeenCalled()
  })

  it('tracks IME composition, backward selection, NOTE_MOST cap, and grapheme-aware backspace', () => {
    const { typing, field } = noteFieldOver({ text: '' })
    typing.start('n1')
    field.input.fieldChanged({ value: 'にほ', start: 2, end: 2 }, 'にほ')
    expect(typing.typing()).toMatchObject({ text: 'にほ', composing: { start: 0, end: 2 } })
    field.input.fieldChanged({ value: '日本', start: 2, end: 2 }, null)
    expect(typing.typing()).toMatchObject({ text: '日本', composing: null })

    field.input.fieldChanged({ value: 'Hello world', start: 6, end: 11, backward: true }, null)
    expect(field.input.fieldText()).toEqual({ value: 'Hello world', start: 6, end: 11, backward: true })
    field.input.fieldChanged({ value: 'x'.repeat(NOTE_MOST + 1), start: 1, end: 1 }, null)
    expect(typing.typing()?.text).toBe('Hello world')

    const emoji = noteFieldOver({ text: 'Hi 👨‍👩‍👧' })
    emoji.typing.start('n1')
    expect(emoji.field.input.deleteBackward()).toBe(true)
    expect(emoji.typing.typing()).toMatchObject({ text: 'Hi ', start: 3, end: 3 })
    emoji.field.input.fieldChanged({ value: 'Hi ', start: 0, end: 2 }, null)
    emoji.field.input.deleteBackward()
    expect(emoji.typing.typing()).toMatchObject({ text: ' ', start: 0, end: 0 })
    expect(emoji.field.input.deleteBackward()).toBe(false)
  })

  it('handles pointer press, Shift/drag selection, double-click word selection, holds(), and client caret position', () => {
    const { typing, field } = noteFieldOver()
    expect(typing.holds({ x: 150, y: 100 })).toBe(false)
    expect(field.caret?.()).toBeNull()
    typing.start('n1')
    expect(typing.holds({ x: 150, y: 100 })).toBe(true)
    expect(typing.holds({ x: 50, y: 100 })).toBe(false)

    typing.press({ x: 112, y: 68 }, false)
    expect(typing.typing()).toMatchObject({ start: 0, end: 0 })
    const caret = field.caret?.()
    expect(caret?.x).toBeCloseTo(112 * 2 + 10, 0)
    expect(caret?.top).toBeCloseTo(62 * 2 + 20, 0)
    expect(caret?.height).toBeGreaterThan(12.5 * 2 * 0.8)

    typing.press({ x: 300, y: 68 }, true)
    expect(typing.typing()).toMatchObject({ start: 0, end: 11, backward: false })
    typing.dragTo({ x: 112, y: 68 })
    expect(typing.typing()).toMatchObject({ start: 0, end: 0 })
    typing.selectWord({ x: 162, y: 68 })
    expect(typing.typing()).toMatchObject({ start: 6, end: 11 })
  })

  it('navigates wrapped lines with Up/Down (+ Shift) and handles Escape outside composition', () => {
    const multi = noteFieldOver({ text: LONG })
    multi.typing.start('n1')
    expect(multi.typing.key(key('ArrowUp'))).toBe(true)
    const up = multi.typing.typing()?.start ?? 0
    expect(up).toBeGreaterThan(0)
    expect(up).toBeLessThan(LONG.length)
    for (let i = 0; i < 6; i += 1) multi.typing.key(key('ArrowUp'))
    expect(multi.typing.typing()).toMatchObject({ start: 0, end: 0 })
    multi.typing.key(key('ArrowDown', true))
    expect(multi.typing.typing()?.end).toBeGreaterThan(0)
    for (let i = 0; i < 6; i += 1) multi.typing.key(key('ArrowDown', true))
    expect(multi.typing.typing()).toMatchObject({ start: 0, end: LONG.length })

    const { typing, field, ended, setComposing } = noteFieldOver()
    typing.start('n1')
    expect(typing.key(key('a'))).toBe(false)
    setComposing(true)
    expect(typing.key(key('Escape'))).toBe(false)
    setComposing(false)
    field.input.fieldChanged({ value: 'Hello', start: 5, end: 5 }, null)
    expect(typing.key(key('Escape'))).toBe(true)
    expect(typing.typing()).toBeNull()
    expect(ended).toHaveBeenCalledWith('n1', 'Hello', true)
  })

  it('includes grown height in holds() while typing and does not reset pause timer on selection-only fieldChanged', () => {
    const grown = noteFieldOver({ height: 124, text: 'Hi' })
    grown.typing.start('n1')
    // Below note.y (50) + note.height (124) = 174 before typing grows the note
    expect(grown.typing.holds({ x: 150, y: 210 })).toBe(false)
    const taller = `${LONG}\n${LONG}\n${LONG}`
    grown.field.input.fieldChanged({ value: taller, start: 10, end: 10 }, null)
    expect(grown.typing.holds({ x: 150, y: 210 })).toBe(true)
    expect(grown.schedulePause).toHaveBeenCalledTimes(1)
    // Selection-only change with identical value must not reset the 2s pause timer
    grown.field.input.fieldChanged({ value: taller, start: 2, end: 6 }, null)
    expect(grown.schedulePause).toHaveBeenCalledTimes(1)
  })
})
