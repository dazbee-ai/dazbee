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

/** A note field over one note, with a stand-in for the page's hidden field. */
function noteFieldOver(start: Partial<BoardNote> = {}) {
  const notes: Record<string, BoardNote> = {
    n1: { x: 100, y: 50, width: 220, height: 220, order: 'a0', text: 'Hello world', ...start },
  }
  let field: FieldDeps | null = null
  let composing = false
  const ended = vi.fn()
  let pending: (() => void) | null = null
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
    after: (_ms, run) => {
      pending = run
      return () => {
        pending = null
      }
    },
  })
  if (!field) throw new Error('no field opened')
  const opened: FieldDeps = field
  return {
    typing,
    field: opened,
    notes,
    ended,
    /** The pause after the last change to the words runs out. */
    pauseRunsOut: () => pending?.(),
    setComposing: (on: boolean) => {
      composing = on
    },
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
  it('starts typing with the caret after the words, and gives the field the words and caret', () => {
    const { typing, field } = noteFieldOver()
    expect(field.editing()).toBeNull()
    typing.start('n1')
    expect(field.editing()).toEqual({ id: 'n1', frameId: 'n1' })
    expect(field.input.fieldText()).toEqual({ value: 'Hello world', start: 11, end: 11 })
    expect(typing.typing()).toMatchObject({ noteId: 'n1', text: 'Hello world', start: 11, end: 11 })
  })

  it('starts nothing in a note not on the board', () => {
    const { typing } = noteFieldOver()
    typing.start('gone')
    expect(typing.typing()).toBeNull()
  })

  it('tells the field when the selection moves, so it gives up the focus once typing ends', () => {
    const { typing, field } = noteFieldOver()
    const told = vi.fn()
    field.onTextSelection(told)
    typing.start('n1')
    typing.stop()
    expect(told).toHaveBeenCalledTimes(2)
    expect(field.editing()).toBeNull()
  })

  it('writes the words typed once, as the session ends, and nothing when they did not change', () => {
    const { typing, field, ended } = noteFieldOver()
    typing.start('n1')
    field.input.fieldChanged({ value: 'Hello world!', start: 12, end: 12 }, null)
    field.input.fieldChanged({ value: 'Hello world!!', start: 13, end: 13 }, null)
    expect(ended).not.toHaveBeenCalled()
    typing.stop()
    expect(ended).toHaveBeenCalledOnce()
    expect(ended).toHaveBeenCalledWith('n1', 'Hello world!!', true)

    typing.start('n1')
    typing.stop()
    expect(ended).toHaveBeenCalledOnce()
  })

  it('writes each burst of typing on a pause, and keeps typing', () => {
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
  })

  it('tells a text item left with no words, so it leaves the board, but not a note or a pause', () => {
    const { typing, field, ended, pauseRunsOut } = noteFieldOver({ kind: 'text', text: '' })
    typing.start('n1')
    typing.stop()
    expect(ended).toHaveBeenCalledWith('n1', '', true)

    const note = noteFieldOver({ text: '' })
    note.typing.start('n1')
    note.typing.stop()
    expect(note.ended).not.toHaveBeenCalled()

    ended.mockClear()
    typing.start('n1')
    field.input.fieldChanged({ value: 'A', start: 1, end: 1 }, null)
    field.input.fieldChanged({ value: '', start: 0, end: 0 }, null)
    pauseRunsOut()
    expect(ended).not.toHaveBeenCalled()
  })

  it('writes nothing when the note was deleted while it was typed in', () => {
    const { typing, field, notes, ended } = noteFieldOver()
    typing.start('n1')
    field.input.fieldChanged({ value: 'Hello', start: 5, end: 5 }, null)
    delete notes.n1
    typing.stop()
    expect(ended).not.toHaveBeenCalled()
  })

  it('underlines what an input method composes before the caret, until it commits', () => {
    const { typing, field } = noteFieldOver({ text: '' })
    typing.start('n1')
    field.input.fieldChanged({ value: 'にほ', start: 2, end: 2 }, 'にほ')
    expect(typing.typing()).toMatchObject({ text: 'にほ', composing: { start: 0, end: 2 } })
    field.input.fieldChanged({ value: '日本', start: 2, end: 2 }, null)
    expect(typing.typing()).toMatchObject({ text: '日本', composing: null })
  })

  it('keeps a selection the field ran backward, its caret at its start', () => {
    const { typing, field } = noteFieldOver()
    typing.start('n1')
    field.input.fieldChanged({ value: 'Hello world', start: 6, end: 11, backward: true }, null)
    expect(typing.typing()).toMatchObject({ start: 6, end: 11, backward: true })
    expect(field.input.fieldText()).toEqual({ value: 'Hello world', start: 6, end: 11, backward: true })
  })

  it('refuses words longer than a note holds', () => {
    const { typing, field } = noteFieldOver()
    typing.start('n1')
    field.input.fieldChanged({ value: 'x'.repeat(NOTE_MOST + 1), start: 1, end: 1 }, null)
    expect(typing.typing()?.text).toBe('Hello world')
  })

  it('deletes back a whole grapheme, or the selected range', () => {
    const { typing, field } = noteFieldOver({ text: 'Hi 👨‍👩‍👧' })
    typing.start('n1')
    expect(field.input.deleteBackward()).toBe(true)
    expect(typing.typing()).toMatchObject({ text: 'Hi ', start: 3, end: 3 })
    field.input.fieldChanged({ value: 'Hi ', start: 0, end: 2 }, null)
    field.input.deleteBackward()
    expect(typing.typing()).toMatchObject({ text: ' ', start: 0, end: 0 })
    expect(field.input.deleteBackward()).toBe(false)
  })

  it('puts the caret where a press lands, and a Shift press or a drag selects to there', () => {
    const { typing } = noteFieldOver()
    typing.start('n1')
    // The words start at the note's inset, 12 world units in.
    typing.press({ x: 100 + 12, y: 50 + 18 }, false)
    expect(typing.typing()).toMatchObject({ start: 0, end: 0 })
    typing.press({ x: 100 + 200, y: 50 + 18 }, true)
    expect(typing.typing()).toMatchObject({ start: 0, end: 11, backward: false })
    typing.dragTo({ x: 100 + 12, y: 50 + 18 })
    expect(typing.typing()).toMatchObject({ start: 0, end: 0 })
  })

  it('tells whether a world point is on the note being typed in', () => {
    const { typing } = noteFieldOver()
    expect(typing.holds({ x: 150, y: 100 })).toBe(false)
    typing.start('n1')
    expect(typing.holds({ x: 150, y: 100 })).toBe(true)
    expect(typing.holds({ x: 50, y: 100 })).toBe(false)
  })

  it('selects the word under a double click', () => {
    const { typing } = noteFieldOver()
    typing.start('n1')
    typing.press({ x: 100 + 12, y: 50 + 18 }, false)
    const at = typing.typing()
    expect(at?.start).toBe(0)
    // Past the middle of the words, on "world".
    typing.selectWord({ x: 100 + 12 + 50, y: 50 + 18 })
    expect(typing.typing()).toMatchObject({ start: 6, end: 11 })
  })

  it('moves the caret by the lines drawn with Up and Down, and Shift selects', () => {
    const { typing } = noteFieldOver({ text: LONG })
    typing.start('n1')
    expect(typing.key(key('ArrowUp'))).toBe(true)
    const up = typing.typing()?.start ?? 0
    expect(up).toBeGreaterThan(0)
    expect(up).toBeLessThan(LONG.length)
    for (let i = 0; i < 6; i += 1) typing.key(key('ArrowUp'))
    expect(typing.typing()).toMatchObject({ start: 0, end: 0 })
    typing.key(key('ArrowDown', true))
    const down = typing.typing()
    expect(down?.start).toBe(0)
    expect(down?.end).toBeGreaterThan(0)
    expect(down?.end).toBeLessThan(LONG.length)
    for (let i = 0; i < 6; i += 1) typing.key(key('ArrowDown', true))
    expect(typing.typing()).toMatchObject({ start: 0, end: LONG.length })
  })

  it('leaves other keys and a composition to the field, and ends the session on Escape', () => {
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

  it('stands the field at the caret as drawn, in client pixels', () => {
    const { typing, field } = noteFieldOver()
    expect(field.caret?.()).toBeNull()
    typing.start('n1')
    typing.press({ x: 100 + 12, y: 50 + 18 }, false)
    const caret = field.caret?.()
    // The caret stands at the words' start, 12 in from the note's corner, its world point doubled and moved.
    expect(caret?.x).toBeCloseTo((100 + 12) * 2 + 10, 0)
    expect(caret?.top).toBeCloseTo((50 + 12) * 2 + 20, 0)
    expect(caret?.height).toBeGreaterThan(12.5 * 2 * 0.8)
  })
})
