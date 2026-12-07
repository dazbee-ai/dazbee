// The Board's sticky notes in world units: the note, its words wrapped inside its inset and its
// author at its foot, all scaling with the camera as one. The note being typed in shows the words as
// typed, with the selected range, what an input method composes underlined, and the caret.
import { caretPosition, compositionLines, selectionBoxes } from '@dazbee/renderer'
import type { BoardNote } from '@dazbee/schema'

import { DEFAULT_NOTE_SIZE } from '../board-layout.ts'
import type { NoteTyping } from '../board-note-field.ts'
import { hexColour, noteAuthorWords, noteFitHeight, noteInk, noteShowsAuthor, noteWords } from '../board-text.ts'
import type { DrawKit } from './kit.ts'

const NOTE_RADIUS = 8
/** The caret's width and a composition's underline, in screen pixels. */
const CARET_WIDTH = 1.5
/** How strongly the selected range is tinted with the accent colour. */
const SELECTION_ALPHA = 0.28

/**
 * Draws one note, in world units: the canvas is already moved and scaled by the camera. `typing` is
 * the session typing in it, if one is.
 */
export function drawNote(
  kit: DrawKit,
  note: BoardNote,
  typing: NoteTyping | null,
  placeholders: { note: string; text: string },
) {
  const { ck, c, fill, colours, camera, text } = kit
  const isText = note.kind === 'text'
  const ink = isText && note.ink ? `${note.ink}FF` : hexColour(colours.text)
  const muted = hexColour(colours.muted)
  const said = typing ? typing.text : note.text
  const typed = typing ? text.layout(noteWords({ ...note, text: said }, ink)) : null
  // While typed in, the note grows to fit the words typed so far, before its height is written.
  const height = typed ? Math.max(note.height, noteFitHeight(note, typed.height)) : note.height
  // The corners scale with the note, as its words do, so a note keeps its shape at every zoom.
  const r = (NOTE_RADIUS * note.width) / DEFAULT_NOTE_SIZE.width
  const box = ck.XYWHRect(note.x, note.y, note.width, height)
  if (!isText) {
    fill.setColor(colours.board[note.colour ?? 'yellow'])
    c.drawRRect(ck.RRectXY(box, r, r), fill)
  }

  const { padding } = noteInk(note)
  // An empty note shows its placeholder, also while typed in, behind the caret.
  const words =
    said && typed
      ? typed
      : text.layout(
          noteWords({ ...note, text: said || (isText ? placeholders.text : placeholders.note) }, said ? ink : muted),
        )
  const author =
    !isText && note.author && noteShowsAuthor(note) ? text.layout(noteAuthorWords(note, note.author, muted)) : null
  const x = note.x + padding
  const y = note.y + padding
  c.save()
  // While typed in, words past the note's height show until the height is written to fit them.
  if (!typing) c.clipRect(box, ck.ClipOp.Intersect, true)
  if (typing && typed && typing.start < typing.end) {
    fill.setColor(colours.accent)
    fill.setAlphaf(SELECTION_ALPHA)
    for (const s of selectionBoxes(ck, typed, typing.start, typing.end))
      c.drawRect(ck.XYWHRect(x + s.x, y + typed.dy + s.y, s.width, s.height), fill)
    fill.setAlphaf(1)
  }
  if (words) text.draw(c, words, x, y)
  if (author) text.draw(c, author, x, note.y + height - padding - author.height)
  if (typing && typed) {
    const width = CARET_WIDTH / camera.zoom
    fill.setColor(colours.text)
    if (typing.composing) {
      for (const line of compositionLines(ck, typed, typing.composing.start, typing.composing.end))
        c.drawRect(ck.XYWHRect(x + line.x, y + typed.dy + line.y, line.width, width), fill)
    }
    if (typing.start === typing.end) {
      const caret = caretPosition(ck, typed, typing.backward ? typing.start : typing.end)
      fill.setColor(colours.accent)
      c.drawRect(ck.XYWHRect(x + caret.x - width / 2, y + typed.dy + caret.y, width, caret.height), fill)
    }
  }
  c.restore()
}
