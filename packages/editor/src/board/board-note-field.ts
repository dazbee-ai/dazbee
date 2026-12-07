// Typing in a board note on the canvas: the editor's hidden field (`gestures/stage-field`) adapted
// to a note, which holds the note's words and their selection while it is typed in, so keys, an
// input method's composition, dictation and paste all reach it, and the canvas draws the words, the
// caret, the selected range and what is composed. A press, a drag and a double click in the note
// move the caret, select a range and select a word; Up and Down move it by the lines drawn. A typing
// session ends with Escape or a press outside the note, and its words are written once, at its end.
import type { CanvasKit } from '@dazbee/canvaskit'
import { caretAt, caretPosition, type TextLayout } from '@dazbee/renderer'
import { BoardNote, type Point } from '@dazbee/schema'

import type { FieldCaret, StageField, StageFieldDeps } from '../gestures/stage-field.ts'
import { centreOf, turn } from '../layers/transform.ts'
import type { FieldState } from '../text/field-change.ts'
import { TYPING_PAUSE_MS } from '../text/typing.ts'
import { boardItemBox } from './board-layout.ts'
import { type BoardWords, noteFitHeight, noteInk, noteWords } from './board-text.ts'

/** The note being typed in: its words as typed so far, their selection, and what an input method composes. */
export interface NoteTyping {
  noteId: string
  text: string
  /** The selection's ends, which meet at the caret. */
  start: number
  end: number
  /** Whether the selection runs back from its end, its caret at its start. */
  backward: boolean
  /** The range an input method is composing, drawn underlined; null when none is. */
  composing: { start: number; end: number } | null
}

/** A key as the note's typing reads it. */
export interface NoteKey {
  key: string
  shiftKey: boolean
  altKey: boolean
  ctrlKey: boolean
  metaKey: boolean
}

export interface BoardNoteFieldDeps {
  ck: CanvasKit
  /** Lays words out in the Board's font, or null while its fonts load. */
  layout: (words: BoardWords) => TextLayout | null
  /** A note on the board now, by its id. */
  note: (id: string) => BoardNote | undefined
  /**
   * Opens the hidden field the typing reaches the note through: the editor's stage field on the
   * page, given these, the canvas and the field's name.
   */
  openField: (deps: Pick<StageFieldDeps, 'input' | 'editing' | 'onTextSelection' | 'caret'>) => StageField
  /** A world point in client pixels. */
  clientOf: (world: Point) => Point
  zoom: () => number
  /** What is typed, or its selection, changed: the board draws again. */
  changed: () => void
  /**
   * A typing session, or a burst of it, ended in a note that is still on the board, with words other
   * than it began with: the person left the note, paused for `TYPING_PAUSE_MS` or hid the tab. `left`
   * says the person left it; a text item left with no words is told then, whatever it began with.
   */
  ended: (noteId: string, text: string, left: boolean) => void
  /** Runs `run` after `ms`, and gives what cancels it: the pause that ends a burst of typing; a timer by default. */
  after?: (ms: number, run: () => void) => () => void
}

export type BoardNoteField = ReturnType<typeof boardNoteField>

/** The longest words a note holds, as the schema keeps them. */
export const NOTE_MOST = BoardNote.shape.text.maxLength ?? 4000

/** The colour the typing lays words out in to find places in them: any one, as colour moves no letter. */
const PLACES_COLOUR = '#000000FF'

/** Runs `run` after `ms` on a timer, and gives what cancels it. */
function afterTimer(ms: number, run: () => void) {
  const timer = setTimeout(run, ms)
  return () => clearTimeout(timer)
}

const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' })
const words = new Intl.Segmenter(undefined, { granularity: 'word' })

export function boardNoteField(deps: BoardNoteFieldDeps) {
  const { ck } = deps
  /** The session: the note's words as typed, the selection's fixed end and its moving end, and what it began with. */
  let session: {
    noteId: string
    text: string
    anchor: number
    focus: number
    composing: { start: number; end: number } | null
    began: string
  } | null = null
  const selectionListeners = new Set<() => void>()
  let cancelPause: (() => void) | null = null

  const field = deps.openField({
    input: {
      fieldText: () => (session ? held(session) : null),
      fieldChanged,
      deleteBackward,
    },
    editing: () => (session ? { id: session.noteId, frameId: session.noteId } : null),
    onTextSelection: (listener) => {
      selectionListeners.add(listener)
      return () => selectionListeners.delete(listener)
    },
    caret: fieldCaret,
  })

  /** The note being typed in, and what is typed; null when none is. */
  function typing(): NoteTyping | null {
    if (!session) return null
    const { noteId, text, anchor, focus, composing } = session
    return {
      noteId,
      text,
      start: Math.min(anchor, focus),
      end: Math.max(anchor, focus),
      backward: focus < anchor,
      composing,
    }
  }

  /**
   * Starts typing in a note, with the caret at a world point in it or else after its words; a
   * session in another note ends first. A note not on the board starts nothing.
   */
  function start(noteId: string, at?: Point) {
    if (session?.noteId === noteId) return
    stop()
    const note = deps.note(noteId)
    if (!note) return
    session = {
      noteId,
      text: note.text,
      anchor: note.text.length,
      focus: note.text.length,
      composing: null,
      began: note.text,
    }
    if (at) {
      const offset = offsetAt(at)
      if (offset !== null) session.anchor = session.focus = offset
    }
    moved()
  }

  /** Ends the typing session, writing its words once when they changed. */
  function stop() {
    const ended = session
    if (!ended) return
    cancelPause?.()
    cancelPause = null
    session = null
    moved()
    const note = deps.note(ended.noteId)
    const emptyText = note?.kind === 'text' && ended.text.trim() === ''
    if (note && (ended.text !== ended.began || emptyText)) deps.ended(ended.noteId, ended.text, true)
  }

  /** Writes the words typed so far when they changed, and keeps typing: the next burst is written on its own. */
  function pause() {
    cancelPause?.()
    cancelPause = null
    if (!session || session.text === session.began || !deps.note(session.noteId)) return
    session.began = session.text
    deps.ended(session.noteId, session.text, false)
  }

  /** Starts the pause again after each change to the words. */
  function typed() {
    cancelPause?.()
    cancelPause = (deps.after ?? afterTimer)(TYPING_PAUSE_MS, pause)
  }

  /** Whether a world point is on the note being typed in (respecting rotation and live grown height). */
  function holds(world: Point): boolean {
    const note = session && deps.note(session.noteId)
    if (!note) return false
    const at = laidOut()
    const height = at ? Math.max(note.height, noteFitHeight(note, at.laid.height)) : note.height
    const local = note.rotation ? turn(world, centreOf(boardItemBox(note)), -note.rotation) : world
    return local.x >= note.x && local.x <= note.x + note.width && local.y >= note.y && local.y <= note.y + height
  }

  /** A press in the note: the caret goes there, or with `extend` the selection reaches there. */
  function press(world: Point, extend: boolean) {
    const offset = offsetAt(world)
    if (!session || offset === null) return
    session.focus = offset
    if (!extend) session.anchor = offset
    moved()
  }

  /** A drag from a press in the note: the selection reaches the point. */
  function dragTo(world: Point) {
    const offset = offsetAt(world)
    if (!session || offset === null || offset === session.focus) return
    session.focus = offset
    moved()
  }

  /** Selects the word at a world point in the note, or the space between words there. */
  function selectWord(world: Point) {
    const offset = offsetAt(world)
    if (!session || offset === null) return
    const text = session.text
    for (const segment of words.segment(text)) {
      const end = segment.index + segment.segment.length
      if (offset < end || end === text.length) {
        session.anchor = segment.index
        session.focus = end
        break
      }
    }
    moved()
  }

  /**
   * A key while typing, outside a composition: Escape ends the session, Up and Down move the caret
   * by a line as drawn, with Shift moving the selection's end. Returns whether it took the key; any
   * other key goes on to the field.
   */
  function key(e: NoteKey): boolean {
    if (!session || field.composing()) return false
    if (e.key === 'Escape') {
      stop()
      return true
    }
    if ((e.key !== 'ArrowUp' && e.key !== 'ArrowDown') || e.altKey || e.ctrlKey || e.metaKey) return false
    const at = laidOut()
    if (!at) return false
    const caret = caretPosition(ck, at.laid, session.focus)
    const y = e.key === 'ArrowUp' ? caret.y - caret.height / 2 : caret.y + caret.height * 1.5
    const offset = y < 0 ? 0 : y > at.laid.height ? session.text.length : caretAt(ck, at.laid, caret.x, y)
    session.focus = offset
    if (!e.shiftKey) session.anchor = offset
    moved()
    return true
  }

  return {
    typing,
    start,
    stop,
    pause,
    holds,
    press,
    dragTo,
    selectWord,
    key,
    /** Moves the field to the caret as last drawn: called after each draw while typing. */
    place: () => field.place(),
  }

  /** What the field holds: the note's words, and their selection. */
  function held(s: NonNullable<typeof session>): FieldState {
    const state = { value: s.text, start: Math.min(s.anchor, s.focus), end: Math.max(s.anchor, s.focus) }
    return s.focus < s.anchor ? { ...state, backward: true } : state
  }

  /**
   * What the field holds changed: the words and their selection are the field's, what an input
   * method composes underlined before the caret. Words longer than a note holds are refused, and the
   * field is given the note's again.
   */
  function fieldChanged(state: FieldState, composing: string | null): boolean {
    if (!session) return false
    if (state.value.length > NOTE_MOST) {
      moved()
      return true
    }
    const textChanged = state.value !== session.text
    session.text = state.value
    session.anchor = state.backward ? state.end : state.start
    session.focus = state.backward ? state.start : state.end
    session.composing =
      composing === null || composing === ''
        ? null
        : { start: Math.max(0, state.end - composing.length), end: state.end }
    deps.changed()
    if (textChanged) typed()
    return true
  }

  /** Deletes the selected range, or the grapheme before the caret, as Backspace does. */
  function deleteBackward(): boolean {
    if (!session) return false
    const { text } = session
    let from = Math.min(session.anchor, session.focus)
    const to = Math.max(session.anchor, session.focus)
    if (from === to) {
      if (from === 0) return false
      let before = 0
      for (const segment of graphemes.segment(text.slice(0, from))) before = segment.index
      from = before
    }
    session.text = text.slice(0, from) + text.slice(to)
    session.anchor = session.focus = from
    moved()
    typed()
    return true
  }

  /** The selection moved, or the session started or ended: the field follows it, and the board draws again. */
  function moved() {
    for (const listener of selectionListeners) listener()
    deps.changed()
  }

  /** The words as typed, laid out in the note, with where their layout's origin is in the world. */
  function laidOut(): { laid: TextLayout; x: number; y: number } | null {
    const note = session && deps.note(session.noteId)
    if (!session || !note) return null
    const laid = deps.layout(noteWords({ ...note, text: session.text }, PLACES_COLOUR))
    if (!laid) return null
    const { padding } = noteInk(note)
    return { laid, x: note.x + padding, y: note.y + padding + laid.dy }
  }

  /** The offset in the words a world point lands on (un-rotating into note space); null while none can be found. */
  function offsetAt(world: Point): number | null {
    const note = session && deps.note(session.noteId)
    const at = laidOut()
    if (!note || !at) return null
    const local = note.rotation ? turn(world, centreOf(boardItemBox(note)), -note.rotation) : world
    return caretAt(ck, at.laid, local.x - at.x, local.y - at.y)
  }

  /** Where the caret is drawn, in client pixels, for the field to stand at. */
  function fieldCaret(): FieldCaret | null {
    const note = session && deps.note(session.noteId)
    const at = laidOut()
    if (!session || !note || !at) return null
    const line = caretPosition(ck, at.laid, session.focus)
    const pt = { x: at.x + line.x, y: at.y + line.y }
    const world = note.rotation ? turn(pt, centreOf(boardItemBox(note)), note.rotation) : pt
    const client = deps.clientOf(world)
    return { x: client.x, top: client.y, height: line.height * deps.zoom() }
  }
}
