// A new sticky note, text item or colour swatch, and a note's settings and words written with the height
// that fits them, as one change set.
import type { BoardChange, BoardContent, BoardNote, Point } from '@dazbee/schema'

import { type NoteKind, noteSizeAt, swatchSizeAt, textSizeAt } from './board-layout.ts'

/** What a note's settings bar and typing change. */
export type NotePatch = Partial<
  Pick<
    BoardNote,
    | 'text'
    | 'colour'
    | 'size'
    | 'fontStyle'
    | 'authorHidden'
    | 'width'
    | 'textStyle'
    | 'ink'
    | 'bold'
    | 'italic'
    | 'strike'
    | 'list'
    | 'align'
  >
>

/**
 * Builds the changes giving note `noteId` the values in `patch` (a value left `undefined` clears the
 * field), and the height `fit` gives the note as it will be; the height stays when `fit` can't tell yet.
 */
export function buildNoteChanges(
  content: BoardContent,
  noteId: string,
  patch: NotePatch,
  fit: (note: BoardNote) => number | null,
): BoardChange[] {
  const note = content.notes[noteId]
  if (!note) return []
  const keys = Object.keys(patch) as (keyof NotePatch)[]
  const changed = keys.filter((key) => patch[key] !== note[key])
  if (changed.length === 0) return []
  const changes: BoardChange[] = changed.map((key) => ({
    op: 'set',
    value: { part: 'note', id: noteId, key },
    to: patch[key],
  }))
  const height = fit({ ...note, ...patch })
  if (height !== null && height !== note.height)
    changes.push({ op: 'set', value: { part: 'note', id: noteId, key: 'height' }, to: height })
  return changes
}

/** A new colour swatch's colour, until its picker sets another. */
export const NEW_SWATCH_INK = '#F2B33D'

/**
 * A new note of `kind` centred on `world`, sized for `zoom`, without its order, page or section: a
 * sticky note by `author`, an empty text item, or a swatch in `NEW_SWATCH_INK`.
 */
export function newNoteRecord(
  kind: NoteKind,
  world: Point,
  zoom: number,
  author: string,
): Pick<BoardNote, 'x' | 'y' | 'width' | 'height' | 'text' | 'kind' | 'author' | 'ink'> {
  const size = kind === 'text' ? textSizeAt(zoom) : kind === 'swatch' ? swatchSizeAt(zoom) : noteSizeAt(zoom)
  const place = {
    x: Math.round(world.x - size.width / 2),
    y: Math.round(world.y - size.height / 2),
    width: size.width,
    height: size.height,
    text: '',
  }
  if (kind === 'note') return { ...place, author }
  return kind === 'swatch' ? { ...place, kind, ink: NEW_SWATCH_INK } : { ...place, kind }
}
