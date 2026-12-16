// Pull colours: a picture's five main colours, from its stored bytes decoded with CanvasKit (never the
// browser's decoder), up to 4096 sampled pixels split by median cut and ordered by how much of the
// picture each covers; and the swatches that show them in a row beside the picture.
import type { CanvasKit } from '@dazbee/canvaskit'
import { boardOrderBetween } from '@dazbee/doc/board-sync'
import type { BoardChange, BoardContent } from '@dazbee/schema'

import { loadCanvasKit } from '../vendor.ts'
import { nextStackOrder } from './board-changes.ts'
import { SWATCH_GAP, SWATCH_SIDE } from './board-layout.ts'

/** How many colours Pull colours finds. */
export const PULLED_COLOURS = 5
/** The side the picture is drawn at to sample it: at most 64 × 64 = 4096 pixels. */
const SAMPLE_SIDE = 64
/** A pixel this see-through or more is left out. */
const MOST_ALPHA_LEFT_OUT = 127

type Rgb = readonly [number, number, number]

/**
 * The main colours of RGBA pixels as `#RRGGBB`, at most `count`, the one covering most first: the
 * opaque pixels split by median cut (each split at the change of value nearest the median), each
 * part's colour the mean of its pixels.
 */
export function mainColours(rgba: Uint8Array, count = PULLED_COLOURS): string[] {
  if (count <= 0) return []
  const pixels: Rgb[] = []
  for (let i = 0; i + 3 < rgba.length; i += 4) {
    if ((rgba[i + 3] ?? 0) <= MOST_ALPHA_LEFT_OUT) continue
    pixels.push([rgba[i] ?? 0, rgba[i + 1] ?? 0, rgba[i + 2] ?? 0])
  }
  if (pixels.length === 0) return []
  const parts: Rgb[][] = [pixels]
  while (parts.length < count) {
    // The part to split: the one whose widest channel is widest, weighted by its pixels.
    let best = -1
    let bestScore = 0
    let bestChannel: 0 | 1 | 2 = 0
    for (const [i, part] of parts.entries()) {
      const { channel, range } = widestChannel(part)
      const score = range * part.length
      if (range > 0 && score > bestScore) [best, bestScore, bestChannel] = [i, score, channel]
    }
    if (best < 0) break
    const part = parts[best] ?? []
    const sorted = [...part].sort((a, b) => a[bestChannel] - b[bestChannel])
    const middle = splitNearMedian(sorted, bestChannel)
    parts.splice(best, 1, sorted.slice(0, middle), sorted.slice(middle))
  }
  return parts
    .filter((part) => part.length > 0)
    .sort((a, b) => b.length - a.length)
    .map((part) => hexOfMean(part))
}

/** The main colours of a picture's stored bytes, decoded with the Board's CanvasKit; none when they are no picture. */
export async function pictureColours(bytes: Uint8Array): Promise<string[]> {
  const pixels = samplePixels(await loadCanvasKit(), bytes)
  return pixels ? mainColours(pixels) : []
}

/** The RGBA pixels of a picture's stored bytes drawn at most `SAMPLE_SIDE` square; null when they are no picture. */
export function samplePixels(ck: CanvasKit, bytes: Uint8Array): Uint8Array | null {
  const image = ck.MakeImageFromEncoded(bytes)
  if (!image) return null
  let surface: ReturnType<CanvasKit['MakeSurface']> = null
  let paint: InstanceType<CanvasKit['Paint']> | null = null
  try {
    const scale = Math.min(1, SAMPLE_SIDE / Math.max(image.width(), image.height()))
    const width = Math.max(1, Math.round(image.width() * scale))
    const height = Math.max(1, Math.round(image.height() * scale))
    surface = ck.MakeSurface(width, height)
    if (!surface) return null
    paint = new ck.Paint()
    const canvas = surface.getCanvas()
    canvas.clear(ck.TRANSPARENT)
    canvas.drawImageRect(
      image,
      ck.XYWHRect(0, 0, image.width(), image.height()),
      ck.XYWHRect(0, 0, width, height),
      paint,
    )
    const snapshot = surface.makeImageSnapshot()
    try {
      const pixels = snapshot.readPixels(0, 0, {
        width,
        height,
        colorType: ck.ColorType.RGBA_8888,
        alphaType: ck.AlphaType.Unpremul,
        colorSpace: ck.ColorSpace.SRGB,
      })
      return pixels instanceof Uint8Array ? pixels : null
    } finally {
      snapshot.delete()
    }
  } finally {
    paint?.delete()
    surface?.dispose()
    image.delete()
  }
}

/**
 * The changes making a swatch for each of `colours` in a row beside picture `pictureId`, at its top,
 * on its page and in its section, the swatches as large as `SWATCH_SIDE`; with the swatches' ids.
 */
export function buildPullColoursChanges(
  content: BoardContent,
  pictureId: string,
  colours: readonly string[],
  nextId: () => string,
): { changes: BoardChange[]; ids: string[] } {
  const picture = content.pictures[pictureId]
  if (!picture || colours.length === 0) return { changes: [], ids: [] }
  let order = nextStackOrder(content)
  const ids: string[] = []
  const changes: BoardChange[] = colours.map((ink, i) => {
    const id = nextId()
    ids.push(id)
    const record = {
      x: Math.round(picture.x + picture.width + SWATCH_GAP * 2 + i * (SWATCH_SIDE + SWATCH_GAP)),
      y: Math.round(picture.y),
      width: SWATCH_SIDE,
      height: SWATCH_SIDE,
      order,
      text: '',
      kind: 'swatch' as const,
      ink,
      ...(picture.pageId ? { pageId: picture.pageId } : {}),
      ...(picture.sectionId ? { sectionId: picture.sectionId } : {}),
    }
    order = boardOrderBetween(order, null)
    return { op: 'create', part: 'note', id, record }
  })
  return { changes, ids }
}

/** The channel whose values spread widest across `part`, and how wide. */
function widestChannel(part: readonly Rgb[]): { channel: 0 | 1 | 2; range: number } {
  let channel: 0 | 1 | 2 = 0
  let range = -1
  for (const c of [0, 1, 2] as const) {
    let low = 255
    let high = 0
    for (const pixel of part) {
      low = Math.min(low, pixel[c])
      high = Math.max(high, pixel[c])
    }
    if (high - low > range) [channel, range] = [c, high - low]
  }
  return { channel, range }
}

/**
 * Where to split pixels sorted by `channel`: at the place nearest their median where the value
 * changes, so pixels of one colour stay together.
 */
function splitNearMedian(sorted: readonly Rgb[], channel: 0 | 1 | 2): number {
  const median = Math.floor(sorted.length / 2)
  let best = -1
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i - 1]?.[channel] === sorted[i]?.[channel]) continue
    if (best < 0 || Math.abs(i - median) < Math.abs(best - median)) best = i
  }
  return best < 0 ? median : best
}

/** The mean colour of `part`, as `#RRGGBB`. */
function hexOfMean(part: readonly Rgb[]): string {
  const sum = [0, 1, 2].map((c) => part.reduce((total, pixel) => total + (pixel[c as 0 | 1 | 2] ?? 0), 0))
  return `#${sum
    .map((total) =>
      Math.round(total / part.length)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`.toUpperCase()
}
