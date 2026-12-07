import { describe, expect, it } from 'vitest'

import { boardConnectorsShown, itemsOnPage, sectionBoxes } from './board-layout.ts'
import { SEED_COUNTS, seedBoard } from './test-board-seed.ts'

describe('seedBoard', () => {
  it('holds 150 pictures, 40 notes, 40 text items, 30 connectors and 10 sections on one page, the pictures showing the assets given', () => {
    const content = seedBoard(['asset-a', 'asset-b'])
    const page = itemsOnPage(content, 'p1')
    expect(page.pictures).toHaveLength(SEED_COUNTS.pictures)
    expect(page.notes.filter(([, note]) => note.kind !== 'text')).toHaveLength(SEED_COUNTS.notes)
    expect(page.notes.filter(([, note]) => note.kind === 'text')).toHaveLength(SEED_COUNTS.texts)
    expect(sectionBoxes(page)).toHaveLength(SEED_COUNTS.sections)
    expect(boardConnectorsShown(page, { x: 0, y: 0, zoom: 1 })).toHaveLength(SEED_COUNTS.connectors)
    const assets = new Set(page.pictures.map(([, picture]) => picture.assetId))
    expect(assets).toEqual(new Set(['asset-a', 'asset-b']))
  })

  it('lays the sections apart, so no two overlap', () => {
    const boxes = sectionBoxes(itemsOnPage(seedBoard(['a']), 'p1')).map((s) => s.rect)
    for (const [i, a] of boxes.entries()) {
      for (const b of boxes.slice(i + 1)) {
        const apart = a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y
        expect(apart).toBe(true)
      }
    }
  })
})
