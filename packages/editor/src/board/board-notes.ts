// A new sticky note, text item, colour swatch or link card, a note's settings and words written with the
// height that fits them, and a connector's settings, each as one change set.
import type { BoardChange, BoardConnector, BoardContent, BoardNote, LinkCard, Point } from '@dazbee/schema'

import { MAX_NOTE_SIDE, type NoteKind, noteSizeAt, swatchSizeAt, TEXT_ITEM_SIZE, textSizeAt } from './board-layout.ts'
import { LINK_DEFAULT_WIDTH } from './board-text.ts'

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
  if (!note || note.locked) return []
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
): Pick<BoardNote, 'x' | 'y' | 'width' | 'height' | 'text' | 'kind' | 'author' | 'ink' | 'scale'> {
  const size = kind === 'text' ? textSizeAt(zoom) : kind === 'swatch' ? swatchSizeAt(zoom) : noteSizeAt(zoom)
  const place = {
    x: Math.round(world.x - size.width / 2),
    y: Math.round(world.y - size.height / 2),
    width: size.width,
    height: size.height,
    text: '',
  }
  if (kind === 'note') return { ...place, author }
  if (kind === 'swatch') return { ...place, kind, ink: NEW_SWATCH_INK }
  const scale = Math.round((1 / Math.max(zoom, TEXT_ITEM_SIZE.width / MAX_NOTE_SIDE)) * 1000) / 1000
  return { ...place, kind, scale }
}

/**
 * A new link card for `card`, its top-left at `at`, `LINK_DEFAULT_WIDTH` wide on screen at `zoom`, without its
 * order, page or section; `fit` gives its height, or a start until its fonts are here.
 */
export function newLinkRecord(
  card: LinkCard,
  at: Point,
  zoom: number,
  fit: (note: BoardNote) => number | null,
): Pick<BoardNote, 'x' | 'y' | 'width' | 'height' | 'text' | 'kind' | 'url' | 'site' | 'assetId'> {
  const width = Math.round(LINK_DEFAULT_WIDTH / Math.max(zoom, LINK_DEFAULT_WIDTH / MAX_NOTE_SIDE))
  const record = {
    x: Math.round(at.x),
    y: Math.round(at.y),
    width,
    height: width,
    text: card.title,
    kind: 'link' as const,
    url: card.url,
    site: card.site,
    ...(card.assetId ? { assetId: card.assetId } : {}),
  }
  const height = fit({ ...record, order: 'a0' })
  return { ...record, height: height ?? Math.round(width * 0.75) }
}

/** What a connector's bar changes. */
export type ConnectorPatch = Partial<Pick<BoardConnector, 'colour' | 'startArrow' | 'endArrow' | 'label'>>

/**
 * Builds the changes giving connector `connectorId` the values in `patch` (a value left `undefined` clears
 * the field); none for a locked or missing connector, or when nothing changes.
 */
export function buildConnectorChanges(
  content: BoardContent,
  connectorId: string,
  patch: ConnectorPatch,
): BoardChange[] {
  const connector = content.connectors[connectorId]
  if (!connector || connector.locked) return []
  return (Object.keys(patch) as (keyof ConnectorPatch)[])
    .filter((key) => patch[key] !== connector[key])
    .map((key) => ({ op: 'set', value: { part: 'connector', id: connectorId, key }, to: patch[key] }))
}
