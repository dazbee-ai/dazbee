import { describe, expect, it } from 'vitest'

import type { BrandScanProgress, BrandScanStep, ScanTile } from '@dazbee/schema'

import { columnsIn, REVEAL_MS, revealed, scanLayout, sourceCounts, TILE } from './scan-build-layout.ts'

const tile = (key: string, more: Partial<ScanTile> = {}): ScanTile => ({
  key,
  source: 'meta',
  picture: 0,
  pastAdId: key,
  setAside: false,
  lead: null,
  look: null,
  ...more,
})

// Five found: one set aside, `c` a repeat of `a`; `a` and `b` in the first look, `d` in none.
const TILES = [
  tile('a', { look: 0 }),
  tile('x', { setAside: true, pastAdId: null, source: 'instagram' }),
  tile('b', { look: 0 }),
  tile('c', { lead: 'a', look: 0 }),
  tile('d'),
]
const at = (step: BrandScanStep, tiles = TILES): BrandScanProgress => ({
  step,
  colours: [],
  logo: null,
  looks: ['Studio', 'Text cards'],
  tiles,
})
const STEP_X = TILE.width + TILE.gap
const STEP_Y = TILE.height + TILE.gap
const where = (step: BrandScanStep, columns = 3) =>
  Object.fromEntries(scanLayout(at(step), columns).tiles.map(({ tile, ...place }) => [tile.key, place]))

describe('the scan as it plays', () => {
  it('shows nothing before anything is found', () => {
    expect(scanLayout(at('collecting'), 3)).toEqual({ tiles: [], labels: [], height: 0 })
  })

  it('lays the found ones out in the order found, the set-aside ones greyed in their place', () => {
    const placed = where('screening')
    expect(placed.x).toMatchObject({ x: STEP_X, y: 0, state: 'aside' })
    expect(placed.c).toMatchObject({ x: 0, y: STEP_Y, state: 'shown' })
    expect(scanLayout(at('screening'), 3).height).toBe(2 * STEP_Y - TILE.gap)
  })

  it('closes up the kept ones once they are read, the set-aside ones gone', () => {
    const placed = where('reading')
    expect(placed.b).toMatchObject({ x: STEP_X, y: 0, state: 'shown' })
    expect(placed.x).toMatchObject({ state: 'gone' })
  })

  it('stacks each repeat under its design, counting them, and closes up the designs', () => {
    const placed = where('folding')
    expect(placed.a).toMatchObject({ x: 0, y: 0, state: 'shown', count: 2 })
    expect(placed.c).toMatchObject({ x: 3, y: -3, state: 'stacked' })
    expect(placed.d).toMatchObject({ x: 2 * STEP_X, y: 0, state: 'shown', count: 1 })
  })

  it('puts the designs in a row a look under its name, a design in no look gone', () => {
    const layout = scanLayout(at('grouping'), 3)
    expect(layout.labels).toEqual([{ name: 'Studio', x: 0, y: 0 }])
    const placed = where('grouping')
    expect(placed.a).toMatchObject({ y: 22, state: 'shown', count: 2 })
    expect(placed.b).toMatchObject({ x: STEP_X, y: 22 })
    expect(placed.d).toMatchObject({ state: 'gone' })
    expect(layout.height).toBe(22 + TILE.height)
  })

  it('fits as many tiles across as the width holds, and at least one', () => {
    expect(columnsIn(3 * STEP_X - TILE.gap)).toBe(3)
    expect(columnsIn(10)).toBe(1)
  })

  it('counts the found ones by where they came from', () => {
    expect(sourceCounts(TILES)).toEqual({ instagram: 1, meta: 4, linkedin: 0 })
  })
})

describe('revealed', () => {
  it('brings a batch found at once in one by one over the reveal time, and never takes one back', () => {
    expect(revealed(0, 200, 0)).toBe(0)
    expect(revealed(0, 200, REVEAL_MS / 4)).toBe(50)
    expect(revealed(20, 220, REVEAL_MS / 2)).toBe(120)
    expect(revealed(0, 200, REVEAL_MS * 2)).toBe(200)
    expect(revealed(170, 150, 0)).toBe(150)
  })
})
