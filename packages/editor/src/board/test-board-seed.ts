// A large board to time the Board's drawing on: 150 pictures, 40 notes, 40 text items, 30 connectors
// and 10 sections on one page, laid out as ten sections in two rows, each holding 15 pictures of mixed
// sizes, 4 notes, a row of 4 text items in each text style and 3 connectors in each look, with long
// names that must be cut, so zooming draws every kind of item and name at once.
import { BoardContent, DEFAULT_BOARD_PAGE_ID } from '@dazbee/schema'

/** How many of each item the seed board holds. */
export const SEED_COUNTS = { pictures: 150, notes: 40, texts: 40, connectors: 30, sections: 10 } as const

/** The sections in a row, and the pictures in a row of a section. */
const SECTIONS_ACROSS = 5
const PICTURES_ACROSS = 5
/** The pictures' sizes, in turn: a square, a portrait, a story and a wide one. */
const SIZES = [
  { width: 240, height: 240 },
  { width: 240, height: 300 },
  { width: 180, height: 320 },
  { width: 320, height: 180 },
] as const
const CELL = 340
const NOTE = 220
const GAP = 40
/** A text item's width, and the room its row takes under the pictures. */
const TEXT = 320
const TEXT_ROW = 120
/** The text items' looks, in turn. */
const TEXT_LOOKS = [
  { textStyle: 'heading', bold: true },
  { textStyle: 'subheading', fontStyle: 'bookish' },
  { italic: true },
  { list: true, strike: true },
] as const
/** The connectors' looks, in turn. */
const CONNECTOR_LOOKS = [
  {},
  { colour: 'blue', label: 'same light' },
  { colour: 'pink', startArrow: true, label: 'the can, bottom right, in every size' },
] as const
/** A section's room: its pictures' grid and its notes' column beside it, with a gap round them. */
const SECTION_WIDTH = PICTURES_ACROSS * CELL + NOTE + GAP * 3
const SECTION_HEIGHT = 3 * CELL + TEXT_ROW + GAP * 2

/**
 * The seed board, its pictures showing the given assets in turn: every third picture is a take, an
 * AI picture with a name and a prompt, and the rest are references. Given no assets, every picture
 * is a take still waiting, which draws no image.
 */
export function seedBoard(assetIds: readonly string[] = []): BoardContent {
  const content: BoardContent = {
    pages: { [DEFAULT_BOARD_PAGE_ID]: { name: 'Page 1', order: 'a0' } },
    sections: {},
    pictures: {},
    notes: {},
    connectors: {},
    comments: {},
  }
  let stacked = 0
  const order = () => `a${String((stacked += 1)).padStart(4, '0')}`
  for (let s = 0; s < SEED_COUNTS.sections; s += 1) {
    const sectionId = `s${s}`
    const left = (s % SECTIONS_ACROSS) * (SECTION_WIDTH + GAP * 4)
    const top = Math.floor(s / SECTIONS_ACROSS) * (SECTION_HEIGHT + GAP * 4)
    content.sections[sectionId] = {
      title: `Direction ${s + 1}: sunlit picnic by the lake with the can in hand, warm and not orange`,
      x: left,
      y: top,
      width: SECTION_WIDTH,
      height: SECTION_HEIGHT,
      order: `a${s}`,
      pageId: DEFAULT_BOARD_PAGE_ID,
    }
    const perSection = SEED_COUNTS.pictures / SEED_COUNTS.sections
    for (let p = 0; p < perSection; p += 1) {
      const n = s * perSection + p
      const size = SIZES[n % SIZES.length] ?? SIZES[0]
      const place = {
        x: left + GAP + (p % PICTURES_ACROSS) * CELL,
        y: top + GAP + Math.floor(p / PICTURES_ACROSS) * CELL,
        ...size,
        order: order(),
        pageId: DEFAULT_BOARD_PAGE_ID,
        sectionId,
      }
      const assetId = assetIds.length > 0 ? assetIds[n % assetIds.length] : undefined
      if (n % 3 === 0 || !assetId) {
        content.pictures[`t${n}`] = {
          ...place,
          name: `Take ${n + 1}, golden hour on the blanket`,
          ...(assetId ? { assetId } : {}),
          ai: {
            state: assetId ? 'ready' : 'waiting',
            versions: [],
            prompt: 'A can of lemonade on a picnic blanket by a lake, golden hour',
          },
        }
      } else {
        content.pictures[`r${n}`] = { ...place, name: `Reference ${n + 1}.jpg`, assetId }
      }
    }
    const perNotes = SEED_COUNTS.notes / SEED_COUNTS.sections
    for (let k = 0; k < perNotes; k += 1) {
      content.notes[`n${s * perNotes + k}`] = {
        x: left + GAP * 2 + PICTURES_ACROSS * CELL,
        y: top + GAP + k * (NOTE * 0.75 + GAP / 2),
        width: NOTE,
        height: NOTE * 0.75,
        order: order(),
        text: `Note ${s * perNotes + k + 1}: keep the label facing the light, and the lake soft behind it.`,
        author: 'Seed',
        pageId: DEFAULT_BOARD_PAGE_ID,
        sectionId,
      }
    }
    // Each section's connectors: a note to a picture, a note to a text item, and a text item to the next.
    const firstPicture = Object.keys(content.pictures).at(-perSection) ?? ''
    const ends = [
      [`n${s * perNotes}`, firstPicture],
      [`n${s * perNotes + 1}`, `x${s * 4}`],
      [`x${s * 4}`, `x${s * 4 + 1}`],
    ] as const
    ends.forEach(([from, to], k) => {
      content.connectors[`c${s * ends.length + k}`] = {
        from,
        to,
        order: `a${String(s * ends.length + k).padStart(3, '0')}`,
        pageId: DEFAULT_BOARD_PAGE_ID,
        ...CONNECTOR_LOOKS[k % CONNECTOR_LOOKS.length],
      }
    })
    const perTexts = SEED_COUNTS.texts / SEED_COUNTS.sections
    for (let k = 0; k < perTexts; k += 1) {
      const n = s * perTexts + k
      content.notes[`x${n}`] = {
        x: left + GAP + k * (TEXT + GAP),
        y: top + GAP + 3 * CELL,
        width: TEXT,
        height: 60,
        order: order(),
        text: `Text ${n + 1}: the can bottom right
The headline top left`,
        kind: 'text',
        ...TEXT_LOOKS[k % TEXT_LOOKS.length],
        pageId: DEFAULT_BOARD_PAGE_ID,
        sectionId,
      }
    }
  }
  return BoardContent.parse(content)
}
