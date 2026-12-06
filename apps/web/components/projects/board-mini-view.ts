// The project page's mini view of its board: the board's first page as boxes in world units, measured
// from the page's top-left corner, so the page can draw it at any scale. Sections are their padded
// boxes with their titles, takes and reference pictures their pictures, and sticky notes plain boxes.
import { boardWorldBounds, itemsOnPage, sectionBoxes } from '@dazbee/editor/board-layout'
import { type BoardContent, defaultBoardPageId } from '@dazbee/schema'

export interface MiniBox {
  id: string
  x: number
  y: number
  width: number
  height: number
}

export interface MiniSection extends MiniBox {
  title: string
}

/** A take or a reference picture; a take still being drawn has no picture yet. */
export interface MiniPicture extends MiniBox {
  assetId: string | null
}

export interface BoardMiniView {
  width: number
  height: number
  sections: MiniSection[]
  pictures: MiniPicture[]
  notes: MiniBox[]
}

/** The most pictures the mini view draws, so a big board stays a light page. */
export const MINI_VIEW_MOST_PICTURES = 48
/** The most sticky notes the mini view draws. */
export const MINI_VIEW_MOST_NOTES = 24
/** The largest scale the mini view draws a board at, so a board of one section stays a small map, as the mock draws it. */
export const MINI_VIEW_MOST_SCALE = 0.065

/** The mini view of `content`'s first page, or null when that page holds nothing to draw. */
export function boardMiniView(content: BoardContent): BoardMiniView | null {
  const page = itemsOnPage(content, defaultBoardPageId(content))
  if (page.sections.length + page.takes.length + page.refs.length + page.notes.length === 0) return null
  const boxes = sectionBoxes(page)
  const bounds = boardWorldBounds(page, boxes)
  const at = (id: string, rect: { x: number; y: number; width: number; height: number }): MiniBox => ({
    id,
    x: rect.x - bounds.x,
    y: rect.y - bounds.y,
    width: rect.width,
    height: rect.height,
  })
  const pictures: MiniPicture[] = [
    ...page.takes.map(([id, take]) => ({ ...at(id, take), assetId: take.assetId ?? null })),
    ...page.refs.map(([id, ref]) => ({ ...at(id, ref), assetId: ref.assetId })),
  ].slice(0, MINI_VIEW_MOST_PICTURES)
  return {
    width: bounds.width,
    height: bounds.height,
    sections: boxes.map((box) => ({ ...at(box.id, box.rect), title: box.section.title })),
    pictures,
    notes: page.notes.slice(0, MINI_VIEW_MOST_NOTES).map(([id, note]) => at(id, note)),
  }
}

/**
 * The scale that fits `view` into a box `width` by `height` px, `inset` px in from each edge and
 * `top` px more at the top for the first section's title, never past MINI_VIEW_MOST_SCALE.
 */
export function miniViewScale(
  view: Pick<BoardMiniView, 'width' | 'height'>,
  width: number,
  height: number,
  inset: number,
  top: number,
): number {
  const room = Math.min((width - inset * 2) / view.width, (height - inset * 2 - top) / view.height)
  return Math.max(0, Math.min(MINI_VIEW_MOST_SCALE, room))
}
