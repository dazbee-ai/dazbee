// The Board's sticky notes in world units: the note, its words wrapped inside its inset and its
// author at its foot, all scaling with the camera as one.
import type { BoardNote } from '@dazbee/schema'

import { DEFAULT_NOTE_SIZE } from '../board-layout.ts'
import { hexColour, noteAuthorWords, noteInk, noteWords } from '../board-text.ts'
import type { DrawKit } from './kit.ts'

const NOTE_RADIUS = 8

/**
 * Draws one note, in world units: the canvas is already moved and scaled by the camera. The note
 * being typed in shows no words, since its typing field draws them.
 */
export function drawNote(kit: DrawKit, id: string, note: BoardNote, editingNoteId: string | null, placeholder: string) {
  const { ck, c, fill, stroke, colours, camera, text } = kit
  const ink = hexColour(colours.text)
  const muted = hexColour(colours.muted)
  {
    // The corners scale with the note, as its words do, so a note keeps its shape at every zoom.
    const r = (NOTE_RADIUS * note.width) / DEFAULT_NOTE_SIZE.width
    const box = ck.XYWHRect(note.x, note.y, note.width, note.height)
    const rr = ck.RRectXY(box, r, r)
    fill.setColor(colours.noteFill)
    c.drawRRect(rr, fill)
    stroke.setColor(colours.noteLine)
    stroke.setStrokeWidth(1 / camera.zoom)
    c.drawRRect(rr, stroke)
    if (id === editingNoteId) return

    const { padding } = noteInk(note.width)
    const words = text.layout(noteWords({ ...note, text: note.text || placeholder }, note.text ? ink : muted))
    const author = note.author ? text.layout(noteAuthorWords(note, note.author, muted)) : null
    if (!words && !author) return
    c.save()
    c.clipRect(box, ck.ClipOp.Intersect, true)
    if (words) text.draw(c, words, note.x + padding, note.y + padding)
    if (author) text.draw(c, author, note.x + padding, note.y + note.height - padding - author.height)
    c.restore()
  }
}
