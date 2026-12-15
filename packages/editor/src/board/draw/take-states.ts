// What a take shows on its picture, on screen at a fixed size: waiting, arriving with its percent,
// failed with Try again, its version badge, its star and Open design. A take drawn too small shows
// its picture alone.
import type { CanvasKit, Path } from '@dazbee/canvaskit'
import { intersects } from '@dazbee/doc'
import type { BoardPicture, PictureAi, Rect } from '@dazbee/schema'

import type { PageItems } from '../board-layout.ts'
import { hexColour } from '../board-text.ts'
import { CHIP_HEIGHT, CHIP_ICON, CHIP_TEXT_SIZE, type TakeChip, takeChips, takeRoomy } from '../take-chips.ts'
import { type DrawKit, fillRound, screenRect, strokeRound } from './kit.ts'

/** The words a take's states and chips say, in the person's language. */
export interface TakeWords {
  waiting: string
  failed: string
  tryAgain: string
  retrying: string
  openDesign: string
  /** A version badge's words for version `n`. */
  version: (n: number) => string
}

interface TakeStatesInput {
  page: PageItems
  words: TakeWords
  /** Each arriving take's percent, by take id. */
  arrivals: ReadonlyMap<string, number>
  /** Takes whose live job failed even before boards.content wrote their failed state. */
  failedTakeIds?: ReadonlySet<string> | undefined
  retryingTakeId: string | null
  canEdit: boolean
  /** Cached five-pointed star path centred at (0, 0), owned by the painter. */
  star: Path
}

/** A badge's height, its words' size, and the star's radius, in screen pixels. */
const BADGE_HEIGHT = 18
const BADGE_TEXT = 11
const INSET = 8
const STATE_TEXT = 12
const STAR_RADIUS = 7

/** Builds the static five-pointed star path centred at (0, 0) for starred takes. */
export function takeStarPath(ck: CanvasKit): Path {
  const builder = new ck.PathBuilder()
  try {
    for (let i = 0; i < 10; i += 1) {
      const angle = -Math.PI / 2 + (i * Math.PI) / 5
      const reach = i % 2 === 0 ? STAR_RADIUS : STAR_RADIUS * 0.45
      const px = Math.cos(angle) * reach
      const py = Math.sin(angle) * reach
      if (i === 0) builder.moveTo(px, py)
      else builder.lineTo(px, py)
    }
    builder.close()
    return builder.detachAndDelete()
  } catch (err) {
    builder.delete()
    throw err
  }
}

/** Draws every visible take's states, badges and chips on screen, and gives the chips drawn, which a press can run. */
export function drawTakeStates(kit: DrawKit, input: TakeStatesInput): TakeChip[] {
  const chips: TakeChip[] = []
  for (const [id, picture] of input.page.pictures) {
    const take = picture.ai
    if (!take) continue
    if (!intersects(picture, kit.view)) continue
    const entrance = kit.motion?.takeEntranceAlpha(id) ?? 1
    if (entrance <= 0.05) continue
    const rect = screenRect(kit.camera, picture)
    const effectiveTake: PictureAi =
      input.failedTakeIds?.has(id) && !picture.assetId ? { ...take, state: 'failed' } : take
    if (!takeRoomy(rect)) {
      if (rect.width >= 48 && rect.height >= 48) drawCompactState(kit, effectiveTake, rect)
      continue
    }
    drawState(kit, id, effectiveTake, rect, input)
    drawBadges(kit, picture, effectiveTake, rect, input.words, input.star)
    const retrying = input.retryingTakeId === id
    const shown = takeChips(id, effectiveTake, rect, {
      canEdit: input.canEdit,
      retrying,
      wordsWidth: (kind) => chipWordsWidth(kit, chipWords(kind, retrying, input.words)),
    })
    for (const chip of shown) drawChip(kit, chip, chipWords(chip.kind, retrying, input.words))
    chips.push(...shown)
  }
  return chips
}

function drawState(kit: DrawKit, id: string, take: PictureAi, rect: Rect, input: TakeStatesInput) {
  if (take.state !== 'waiting' && take.state !== 'running' && take.state !== 'failed') return
  const { c, colours, text } = kit
  const middle = { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 }
  const muted = hexColour(colours.muted)
  if (take.state === 'failed') {
    drawWarning(kit, middle.x, middle.y - 26)
    const words = text.layout({
      text: input.words.failed,
      size: STATE_TEXT,
      colour: muted,
      width: Math.max(1, rect.width - 24),
      lines: 2,
      align: 'center',
    })
    if (words) text.draw(c, words, rect.x + 12, middle.y - 12)
    return
  }
  const arrival = input.arrivals.get(id)
  if (arrival !== undefined) {
    c.save()
    c.clipRect(kit.ck.XYWHRect(rect.x, rect.y, rect.width, rect.height), kit.ck.ClipOp.Intersect, true)
    const filled = (rect.height * arrival) / 100
    fillRound(kit, { x: rect.x, y: rect.y, width: rect.width, height: filled }, 0, colours.accent, 0.08)
    fillRound(kit, { x: rect.x, y: rect.y + filled - 1, width: rect.width, height: 1 }, 0, colours.accent, 0.5)
    c.restore()
  }
  drawSpinner(kit, middle.x, middle.y - 12)
  const label = arrival !== undefined ? `${input.words.waiting} · ${arrival}%` : input.words.waiting
  const words = text.layout({ text: label, size: STATE_TEXT, colour: muted })
  if (words) text.draw(c, words, middle.x - words.width / 2, middle.y + 8)
}

/** Minimal centred spinner or warning icon for zoomed-out takes (`48px..119px` wide). */
function drawCompactState(kit: DrawKit, take: PictureAi, rect: Rect) {
  const middle = { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 }
  if (take.state === 'failed') {
    drawWarning(kit, middle.x, middle.y)
    return
  }
  if (take.state === 'waiting' || take.state === 'running') {
    drawSpinner(kit, middle.x, middle.y, 8.5)
  }
}

/** Modern thin animated ring spinner matching pen.dev C2 (static calm ring under reduced motion). */
function drawSpinner(kit: DrawKit, x: number, y: number, r = 10) {
  const { ck, c, stroke, colours, motion } = kit
  stroke.setColor(colours.line)
  stroke.setAlphaf(0.45)
  stroke.setStrokeWidth(1.75)
  c.drawCircle(x, y, r, stroke)
  const angle = motion && !motion.reducedMotion ? ((motion.now % 1050) / 1050) * 360 : -90
  stroke.setColor(colours.accentText)
  stroke.setAlphaf(0.9)
  stroke.setStrokeCap(ck.StrokeCap.Round)
  c.drawArc(ck.XYWHRect(x - r, y - r, r * 2, r * 2), angle, 220, false, stroke)
  stroke.setStrokeCap(ck.StrokeCap.Butt)
  stroke.setAlphaf(1)
}

function drawBadges(kit: DrawKit, picture: BoardPicture, take: PictureAi, rect: Rect, words: TakeWords, star: Path) {
  const versions = take.versions
  if (versions.length > 1 && take.state === 'ready') {
    const index = versions.findIndex((v) => v.assetId === picture.assetId)
    drawPill(
      kit,
      words.version(index >= 0 ? index + 1 : versions.length),
      rect.x + rect.width - INSET,
      rect.y + INSET,
      'end',
    )
  }
  if (picture.starred) drawStar(kit, star, rect.x + INSET + STAR_RADIUS, rect.y + INSET + STAR_RADIUS)
}

/** A dark pill with light words, as a badge: its top-right at (x, y), or its middle there. */
function drawPill(kit: DrawKit, words: string, x: number, y: number, at: 'end' | 'centre') {
  const { colours, text, c } = kit
  const laid = text.layout({ text: words, size: BADGE_TEXT, colour: hexColour(colours.bg), weight: 600 })
  const width = (laid?.width ?? words.length * 6) + 12
  const box =
    at === 'end'
      ? { x: x - width, y, width, height: BADGE_HEIGHT }
      : { x: x - width / 2, y: y - BADGE_HEIGHT / 2, width, height: BADGE_HEIGHT }
  fillRound(kit, box, BADGE_HEIGHT / 2, colours.text, 0.85)
  if (laid) text.draw(c, laid, box.x + 6, box.y + (BADGE_HEIGHT - laid.height) / 2)
}

function drawChip(kit: DrawKit, chip: TakeChip, words: string) {
  const { c, colours, text } = kit
  const { rect } = chip
  fillRound(kit, rect, CHIP_HEIGHT / 2, colours.bg, chip.disabled ? 0.5 : 0.94)
  strokeRound(kit, rect, CHIP_HEIGHT / 2, colours.line, 1)
  const laid = text.layout({ text: words, size: CHIP_TEXT_SIZE, colour: hexColour(colours.text), weight: 600 })
  const wordsWidth = laid?.width ?? chipWordsWidth(kit, words)
  const left = rect.x + (rect.width - wordsWidth - CHIP_ICON) / 2
  const iconX = chip.kind === 'tryAgain' ? left + 5 : left + wordsWidth + CHIP_ICON - 5
  const wordsX = chip.kind === 'tryAgain' ? left + CHIP_ICON : left
  if (laid) text.draw(c, laid, wordsX, rect.y + (rect.height - laid.height) / 2)
  if (chip.kind === 'tryAgain') drawRetryIcon(kit, iconX, rect.y + rect.height / 2)
  else drawArrowIcon(kit, iconX, rect.y + rect.height / 2)
}

function chipWords(kind: TakeChip['kind'], retrying: boolean, words: TakeWords) {
  if (kind === 'openDesign') return words.openDesign
  return retrying ? words.retrying : words.tryAgain
}

function chipWordsWidth(kit: DrawKit, words: string) {
  const laid = kit.text.layout({ text: words, size: CHIP_TEXT_SIZE, colour: '#000000FF', weight: 600 })
  return laid?.width ?? words.length * 6.5
}

/** A danger-red warning triangle with "!" inside, centred at (x, y), matching pen.dev C2. */
function drawWarning(kit: DrawKit, x: number, y: number) {
  const { ck, c, stroke, fill, dark } = kit
  const danger = ck.parseColorString(dark ? '#ff6b70' : '#d93848')
  const builder = new ck.PathBuilder()
  try {
    builder.moveTo(x, y - 9)
    builder.lineTo(x + 10, y + 8)
    builder.lineTo(x - 10, y + 8)
    builder.close()
    const tri = builder.detachAndDelete()
    try {
      stroke.setColor(danger)
      stroke.setStrokeWidth(1.6)
      stroke.setStrokeJoin(ck.StrokeJoin.Round)
      c.drawPath(tri, stroke)
      stroke.setStrokeJoin(ck.StrokeJoin.Miter)
    } finally {
      tri.delete()
    }
  } catch (err) {
    builder.delete()
    throw err
  }
  fill.setColor(danger)
  c.drawRect(ck.XYWHRect(x - 0.85, y - 3, 1.7, 5.5), fill)
  c.drawCircle(x, y + 5, 1.05, fill)
}

/** A circling arrow, 10 px across, centred at (x, y). */
function drawRetryIcon(kit: DrawKit, x: number, y: number) {
  const { ck, c, stroke, colours } = kit
  stroke.setColor(colours.text)
  stroke.setStrokeWidth(1.5)
  c.drawArc(ck.XYWHRect(x - 5, y - 5, 10, 10), -60, 300, false, stroke)
  c.drawLine(x + 2.5, y - 4.3, x + 5, y - 4.3, stroke)
  c.drawLine(x + 5, y - 4.3, x + 5, y - 1.8, stroke)
}

/** An arrow up and to the end, 8 px across, centred at (x, y). */
function drawArrowIcon(kit: DrawKit, x: number, y: number) {
  const { c, stroke, colours } = kit
  stroke.setColor(colours.text)
  stroke.setStrokeWidth(1.5)
  c.drawLine(x - 4, y + 4, x + 4, y - 4, stroke)
  c.drawLine(x - 1, y - 4, x + 4, y - 4, stroke)
  c.drawLine(x + 4, y - 4, x + 4, y + 1, stroke)
}

/** A five-pointed star filled in the accent colour, centred at (x, y). */
function drawStar(kit: DrawKit, star: Path, x: number, y: number) {
  const { c, fill, colours } = kit
  c.save()
  c.translate(x, y)
  fill.setColor(colours.accent)
  c.drawPath(star, fill)
  c.restore()
}
