// Where a take's clickable chips sit on screen: Try again on a failed take, for an editor, and Open
// design on a take that has a design; the painter draws them there and a press there runs them.
import type { PictureAi, Point, Rect } from '@dazbee/schema'

export type TakeChipKind = 'tryAgain' | 'openDesign'

export interface TakeChip {
  kind: TakeChipKind
  takeId: string
  rect: Rect
  /** Drawn faded and not pressable, as Try again while the take is being made again. */
  disabled: boolean
}

/** A chip's height and its words' size, in screen pixels. */
export const CHIP_HEIGHT = 26
export const CHIP_TEXT_SIZE = 12
/** The room an icon takes beside a chip's words. */
export const CHIP_ICON = 14
/** The room either side of a chip's words and icon. */
const CHIP_PAD = 10
/** The smallest a take may be drawn on screen and still carry its states, badges and chips inside it. */
const TAKE_CHROME_MIN = { width: 120, height: 96 }
/** How far below a failed take's middle its Try again chip sits, and how far above the bottom Open design sits. */
const TRY_AGAIN_BELOW_MIDDLE = 16
const OPEN_DESIGN_ABOVE_BOTTOM = 8

/** Whether a take drawn at this box on screen is large enough for its states, badges and chips. */
export function takeRoomy(screen: Rect): boolean {
  return screen.width >= TAKE_CHROME_MIN.width && screen.height >= TAKE_CHROME_MIN.height
}

/**
 * The chips a take shows at its box on screen, each as wide as its words (`wordsWidth`) with an icon
 * and room either side, centred across the take; none on a take drawn too small for them.
 */
export function takeChips(
  takeId: string,
  take: Pick<PictureAi, 'state' | 'designId'>,
  screen: Rect,
  options: { canEdit: boolean; retrying: boolean; wordsWidth: (kind: TakeChipKind) => number },
): TakeChip[] {
  if (!takeRoomy(screen)) return []
  const chips: TakeChip[] = []
  const middle = screen.x + screen.width / 2
  const chip = (kind: TakeChipKind, y: number, disabled: boolean) => {
    const width = Math.min(screen.width - 8, options.wordsWidth(kind) + CHIP_ICON + CHIP_PAD * 2)
    chips.push({ kind, takeId, rect: { x: middle - width / 2, y, width, height: CHIP_HEIGHT }, disabled })
  }
  if (take.state === 'failed' && options.canEdit)
    chip('tryAgain', screen.y + screen.height / 2 + TRY_AGAIN_BELOW_MIDDLE, options.retrying)
  if (take.designId) chip('openDesign', screen.y + screen.height - OPEN_DESIGN_ABOVE_BOTTOM - CHIP_HEIGHT, false)
  return chips
}

/** The pressable chip under a point on screen, the last drawn first; null when none. */
export function chipAt(chips: readonly TakeChip[], point: Point): TakeChip | null {
  for (let i = chips.length - 1; i >= 0; i -= 1) {
    const chip = chips[i]
    if (!chip || chip.disabled) continue
    const { x, y, width, height } = chip.rect
    if (point.x >= x && point.x <= x + width && point.y >= y && point.y <= y + height) return chip
  }
  return null
}
