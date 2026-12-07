// A sticky note's or text item's settings and words written with the height that fits them, as one change set.
import type { BoardChange, BoardContent, BoardNote } from '@dazbee/schema'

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
