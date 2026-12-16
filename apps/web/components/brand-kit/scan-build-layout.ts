// Where each post and ad a running scan found sits on the Brand kit page as the scan plays, at the step it has reached:
// in the order found, the ones set aside greyed; then the kept ones closing up once they are read; then each repeat
// stacked on its design with how many there are; then the designs in rows by the look they went into, each row named.
// Pure, so the page draws it and the tests check it without a browser.
import type { BrandScanProgress, ScanTile } from '@dazbee/schema'

/** A tile's size and the gap between tiles, in pixels. */
export const TILE = { width: 36, height: 45, gap: 5 }
/** The height of a look's name above its row, and the space between rows, in pixels. */
const LABEL = 22
const ROW_GAP = 14
/** How far a repeat sits off its design, so the stack shows. */
const STACK = 3

/** How a tile shows: in the mosaic, greyed as set aside, gone, or stacked under its design. */
export type TileState = 'shown' | 'aside' | 'gone' | 'stacked'

export interface PlacedTile {
  tile: ScanTile
  x: number
  y: number
  state: TileState
  /** How many of it the brand ran, itself and its repeats, once the repeats are folded; 1 before. */
  count: number
}

/** A look's name, where its row starts. */
export interface PlacedLabel {
  name: string
  x: number
  y: number
}

export interface ScanLayout {
  tiles: PlacedTile[]
  labels: PlacedLabel[]
  /** How tall the mosaic is, in pixels. */
  height: number
}

/** How many tiles fit across `width` pixels; at least one. */
export function columnsIn(width: number): number {
  return Math.max(1, Math.floor((width + TILE.gap) / (TILE.width + TILE.gap)))
}

/** Where each tile of `progress` sits in a mosaic `columns` tiles across. */
export function scanLayout(progress: BrandScanProgress, columns: number): ScanLayout {
  const { step, tiles } = progress
  const spot = (place: number, top = 0) => ({
    x: (place % columns) * (TILE.width + TILE.gap),
    y: top + Math.floor(place / columns) * (TILE.height + TILE.gap),
  })
  const rowsTall = (n: number) => (n === 0 ? 0 : Math.ceil(n / columns) * (TILE.height + TILE.gap) - TILE.gap)
  if (step === 'site' || step === 'collecting') return { tiles: [], labels: [], height: 0 }
  if (step === 'screening')
    return {
      tiles: tiles.map((tile, place) => ({ tile, ...spot(place), state: tile.setAside ? 'aside' : 'shown', count: 1 })),
      labels: [],
      height: rowsTall(tiles.length),
    }

  const kept = tiles.filter((tile) => !tile.setAside)
  // Set-aside tiles fade where they were last seen: in the order found.
  const aside = tiles.flatMap((tile, place) =>
    tile.setAside ? [{ tile, ...spot(place), state: 'gone' as const, count: 1 }] : [],
  )
  if (step === 'reading')
    return {
      tiles: [...kept.map((tile, place) => ({ tile, ...spot(place), state: 'shown' as const, count: 1 })), ...aside],
      labels: [],
      height: rowsTall(kept.length),
    }

  // Folded: the designs close up, each repeat stacked under its design.
  const designs = kept.filter((tile) => tile.lead === null)
  const repeats = new Map<string, ScanTile[]>()
  for (const tile of kept) if (tile.lead !== null) repeats.set(tile.lead, [...(repeats.get(tile.lead) ?? []), tile])
  const placeDesign = (design: ScanTile, at: { x: number; y: number }, state: TileState): PlacedTile[] => {
    const under = design.pastAdId ? (repeats.get(design.pastAdId) ?? []) : []
    return [
      { tile: design, ...at, state, count: 1 + under.length },
      ...under.map((tile) => ({
        tile,
        x: at.x + STACK,
        y: at.y - STACK,
        state: state === 'gone' ? ('gone' as const) : ('stacked' as const),
        count: 1,
      })),
    ]
  }
  if (step === 'folding')
    return {
      tiles: [...designs.flatMap((design, place) => placeDesign(design, spot(place), 'shown')), ...aside],
      labels: [],
      height: rowsTall(designs.length),
    }

  // Grouped: a row a look, in the kit's order, under its name; a design in no look fades where it was.
  const labels: PlacedLabel[] = []
  const placed: PlacedTile[] = []
  let top = 0
  progress.looks.forEach((name, look) => {
    const mine = designs.filter((design) => design.look === look)
    if (mine.length === 0) return
    labels.push({ name, x: 0, y: top })
    const rowTop = top + LABEL
    mine.forEach((design, place) => placed.push(...placeDesign(design, spot(place, rowTop), 'shown')))
    top = rowTop + rowsTall(mine.length) + ROW_GAP
  })
  designs.forEach((design, place) => {
    if (design.look === null || !progress.looks[design.look]) placed.push(...placeDesign(design, spot(place), 'gone'))
  })
  return { tiles: [...placed, ...aside], labels, height: Math.max(0, top - ROW_GAP) }
}

/** How long newly found posts and ads take to come in, however many there are. */
export const REVEAL_MS = 1600

/**
 * How many of `total` tiles show `elapsed` ms after `from` of them showed: the rest come in at an even pace over
 * REVEAL_MS, so a batch found at once still comes in one by one while its sources count up.
 */
export function revealed(from: number, total: number, elapsed: number): number {
  if (total <= from) return total
  return Math.min(total, from + Math.ceil(((total - from) * Math.max(0, elapsed)) / REVEAL_MS))
}

/** How many tiles came from each source, in the order the page names the sources. */
export function sourceCounts(tiles: readonly ScanTile[]): Record<ScanTile['source'], number> {
  const counts = { instagram: 0, meta: 0, linkedin: 0 }
  for (const tile of tiles) counts[tile.source] += 1
  return counts
}
