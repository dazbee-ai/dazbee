// The Board's text: a note's words, names and labels, laid out with the renderer's text layout (the
// one designs use) and kept in its paragraph cache, so a redraw lays out only text that changed.
import type { Canvas, CanvasKit, Color } from '@dazbee/canvaskit'
import { paragraphCache, type Resources, type TextLayout } from '@dazbee/renderer'
import { BoardNote, type FontStyle, type NoteSize, TextProps, type TextStyleName } from '@dazbee/schema'

/** Words to lay out in the Board's font. */
export interface BoardWords {
  text: string
  /** Its size, in the units it is drawn in. */
  size: number
  /** `#RRGGBBAA`. */
  colour: string
  weight?: number
  /** Its width: lines wrap at it. Without one, it is one line as wide as its words. */
  width?: number
  /** The most lines it shows; the last one shown ends in "…". */
  lines?: number
  align?: 'start' | 'center' | 'end'
  /** Its family; the Board's own when left out. */
  family?: string
  italic?: boolean
  strike?: boolean
  /** Every paragraph with words gets a bullet. */
  list?: boolean
}

/** A note or text item as its words are laid out. */
export type NoteLook = Pick<
  BoardNote,
  'text' | 'width' | 'size' | 'fontStyle' | 'kind' | 'textStyle' | 'bold' | 'italic' | 'strike' | 'list' | 'align'
>

export type BoardText = ReturnType<typeof boardText>

/** A name laid out and the scale it is drawn at. */
interface LaidName {
  laid: TextLayout
  scale: number
}

/** The family the Board's words are drawn in. */
export const BOARD_FAMILY = 'Instrument Sans'
/** The weights the Board draws its family in. */
export const BOARD_WEIGHTS = [400, 600] as const
/** The family each font style draws a note's words in, from the font catalog. */
export const FONT_STYLE_FAMILIES: Readonly<Record<FontStyle, string>> = {
  simple: BOARD_FAMILY,
  bookish: 'Newsreader',
  technical: 'DM Mono',
  scribbled: 'Caveat',
}
/** How much larger than a medium note's each note size draws its words. */
export const NOTE_SIZE_SCALE: Readonly<Record<NoteSize, number>> = { small: 0.8, medium: 1, large: 1.4 }
/** The shortest a note is, as a share of its width: a new note's shape. */
export const NOTE_MIN_HEIGHT = 124 / 220
/** A text item's words' size in each text style, at `TEXT_DEFAULT_WIDTH`. */
export const TEXT_STYLE_SIZES: Readonly<Record<TextStyleName, number>> = { heading: 36, subheading: 22, body: 14 }
/** A new text item's width at 100%, which its words' size is in step with. */
export const TEXT_DEFAULT_WIDTH = 320
/** A link card's width at 100%, its title's size and inset there, and its site line's size beside its title's. */
export const LINK_DEFAULT_WIDTH = 280
const LINK_TITLE_AT_DEFAULT = 14
const LINK_INSET_AT_DEFAULT = 12
export const LINK_SITE_SIZE = 0.85
/** A link card's page picture's shape, as pages share them: 1.91 times as wide as tall. */
const LINK_PICTURE_RATIO = 1.91
/** A name too wide for its room is cut at a width counted in steps of this many pixels, so zooming seldom lays it out again. */
export const NAME_STEP = 8

/** A note's text and inset at the size `DEFAULT_NOTE_SIZE` shows them, so its words keep their place as it grows. */
const NOTE_TEXT_AT_DEFAULT = 12.5
const NOTE_INSET_AT_DEFAULT = 12
const NOTE_DEFAULT_WIDTH = 220
/** A note's author line, in multiples of its text size. */
const NOTE_AUTHOR_SIZE = 0.8
/** The tallest a note is stored, as the schema allows. */
const NOTE_MOST_HEIGHT = BoardNote.shape.height.maxValue ?? 2048
/** A line's height, in multiples of its text size, as a note's author line is laid out. */
const AUTHOR_LINE = 1.3
/** A text in the Board's font, every other setting as a design text's default. */
const BASE = TextProps.parse({
  x: 0,
  y: 0,
  width: 0,
  height: 0,
  text: '',
  style: { fontFamily: BOARD_FAMILY, fontSize: 12, color: '#000000FF' },
})

/**
 * A note's text size and inset in world units, in step with its width, a wider note having larger
 * words as on paper: a sticky note's words stepped by its note size, a text item's by its text
 * style, with no inset.
 */
export function noteInk(note: Pick<BoardNote, 'width' | 'size' | 'kind' | 'textStyle'>): {
  fontSize: number
  padding: number
} {
  if (note.kind === 'text')
    return { fontSize: (TEXT_STYLE_SIZES[note.textStyle ?? 'body'] * note.width) / TEXT_DEFAULT_WIDTH, padding: 0 }
  if (note.kind === 'link') {
    const scale = note.width / LINK_DEFAULT_WIDTH
    return { fontSize: LINK_TITLE_AT_DEFAULT * scale, padding: LINK_INSET_AT_DEFAULT * scale }
  }
  const scale = note.width / NOTE_DEFAULT_WIDTH
  return {
    fontSize: NOTE_TEXT_AT_DEFAULT * scale * NOTE_SIZE_SCALE[note.size ?? 'medium'],
    padding: NOTE_INSET_AT_DEFAULT * scale,
  }
}

/**
 * A note's or text item's words in world units: its text at its ink size in its font style, with
 * its marks, wrapped inside its inset.
 */
export function noteWords(note: NoteLook, colour: string): BoardWords {
  const { fontSize, padding } = noteInk(note)
  const words: BoardWords = {
    text: note.text,
    size: fontSize,
    colour,
    width: Math.max(1, note.width - padding * 2),
    family: FONT_STYLE_FAMILIES[note.fontStyle ?? 'simple'],
  }
  if (note.bold) words.weight = 600
  if (note.italic) words.italic = true
  if (note.strike) words.strike = true
  if (note.list) words.list = true
  if (note.align) words.align = note.align
  // A link card's title is bold, on at most two lines.
  if (note.kind === 'link') Object.assign(words, { weight: 600, lines: 2 })
  return words
}

/** A note's author line in world units, on one line cut with "…" inside its inset. */
export function noteAuthorWords(note: Pick<BoardNote, 'width'>, author: string, colour: string): BoardWords {
  const { fontSize, padding } = noteInk({ width: note.width })
  return {
    text: author,
    size: fontSize * NOTE_AUTHOR_SIZE,
    colour,
    width: Math.max(1, note.width - padding * 2),
    lines: 1,
  }
}

/** Whether a note shows its author's name. */
export function noteShowsAuthor(note: Pick<BoardNote, 'author' | 'authorHidden'>): boolean {
  return Boolean(note.author) && note.authorHidden !== true
}

/**
 * The height a note fits its words in: its inset, its words' laid-out height and, shown, its author
 * line below them, never shorter than a new note's shape at its width nor taller than a note may be.
 */
export function noteFitHeight(
  note: Pick<BoardNote, 'width' | 'author' | 'authorHidden' | 'kind' | 'assetId'>,
  wordsHeight: number,
): number {
  if (note.kind === 'swatch') return note.width
  if (note.kind === 'link') {
    const { fontSize, padding } = noteInk(note)
    const site = fontSize * LINK_SITE_SIZE * AUTHOR_LINE
    return Math.min(
      NOTE_MOST_HEIGHT,
      Math.ceil(linkPictureHeight(note) + padding * 2 + wordsHeight + padding / 2 + site),
    )
  }
  if (note.kind === 'text') return Math.min(NOTE_MOST_HEIGHT, Math.max(1, Math.ceil(wordsHeight)))
  const { fontSize, padding } = noteInk({ width: note.width })
  const author = noteShowsAuthor(note) ? fontSize * NOTE_AUTHOR_SIZE * AUTHOR_LINE + padding : 0
  return Math.min(
    NOTE_MOST_HEIGHT,
    Math.ceil(Math.max(note.width * NOTE_MIN_HEIGHT, padding * 2 + wordsHeight + author)),
  )
}

/** The height of a link card's page picture across its top; none without one. */
export function linkPictureHeight(card: Pick<BoardNote, 'width' | 'assetId'>): number {
  return card.assetId ? Math.round(card.width / LINK_PICTURE_RATIO) : 0
}

/** A colour as `#RRGGBBAA`, as a text's style holds it. */
export function hexColour(colour: Color): string {
  const byte = (v: number | undefined) =>
    Math.round(Math.min(1, Math.max(0, v ?? 1)) * 255)
      .toString(16)
      .padStart(2, '0')
  return `#${byte(colour[0])}${byte(colour[1])}${byte(colour[2])}${byte(colour[3])}`.toUpperCase()
}

/**
 * The Board's text layouts, from the paragraph cache: each text is laid out once for what shapes it
 * and drawn from there until it changes. Nothing is laid out before `resources` has fonts.
 */
export function boardText(ck: CanvasKit, resources: () => Resources | null) {
  const cache = paragraphCache()

  /** Words laid out, or null while the fonts load. The cache owns the layout. */
  function layout(words: BoardWords): TextLayout | null {
    const loaded = resources()
    return loaded ? cache.layout(ck, wordsProps(words), loaded) : null
  }

  /**
   * A name to show in `width` on screen at `size`: on one line as wide as its words when they fit,
   * else cut to `lines` lines, the last ending in "…". It is laid out at the whole pixel size and
   * drawn scaled to `size`, its cut width counted in `NAME_STEP`s, so zooming seldom lays it out again.
   */
  function name(words: BoardWords & { width: number; lines: number }): LaidName | null {
    const whole = Math.max(1, Math.round(words.size))
    const scale = words.size / whole
    const room = words.width / scale
    const oneLine: BoardWords = { text: words.text, size: whole, colour: words.colour }
    if (words.weight !== undefined) oneLine.weight = words.weight
    const natural = layout(oneLine)
    if (!natural) return null
    if (natural.width <= room) return { laid: natural, scale }
    const stepped = Math.max(NAME_STEP, Math.floor(room / NAME_STEP) * NAME_STEP)
    const cut = layout({ ...words, size: whole, width: stepped })
    return cut ? { laid: cut, scale } : null
  }

  return { layout, name, draw: drawWords, delete: cache.delete }
}

/** Draws laid-out words with their box's top-left at (x, y), each list paragraph with its bullet. */
export function drawWords(c: Pick<Canvas, 'drawParagraph'>, laid: TextLayout, x: number, y: number) {
  for (const block of laid.blocks) {
    const top = y + laid.dy + block.y
    c.drawParagraph(block.paragraph, x + block.x, top)
    if (block.marker) c.drawParagraph(block.marker, x + block.markerX, top + block.markerY)
  }
}

/** The text props words are laid out with, in the Board's font. */
function wordsProps(words: BoardWords): TextProps {
  const props: TextProps = {
    ...BASE,
    text: words.text,
    width: words.width ?? 0,
    boxMode: words.width === undefined ? 'autoWidth' : 'autoHeight',
    align: words.align ?? 'start',
    style: {
      ...BASE.style,
      fontFamily: words.family ?? BOARD_FAMILY,
      fontSize: words.size,
      color: words.colour,
      fontWeight: words.weight ?? 400,
      fontStyle: words.italic ? 'italic' : 'normal',
      strikethrough: words.strike === true,
    },
  }
  if (words.lines !== undefined) props.maxLines = words.lines
  if (words.list) props.list = 'bullet'
  return props
}
