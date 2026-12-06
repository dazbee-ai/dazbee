import { describe, expect, it } from 'vitest'

import { itemsOnPage, sectionBoxes } from './board-layout.ts'
import { SEED_COUNTS, seedBoard } from './test-board-seed.ts'

describe('seedBoard', () => {
  it('holds 150 pictures, 40 notes and 10 sections on one page, the pictures showing the assets given', () => {
    const content = seedBoard(['asset-a', 'asset-b'])
    const page = itemsOnPage(content, 'p1')
    expect(page.takes.length + page.refs.length).toBe(SEED_COUNTS.pictures)
    expect(page.notes).toHaveLength(SEED_COUNTS.notes)
    expect(sectionBoxes(page)).toHaveLength(SEED_COUNTS.sections)
    const assets = new Set([...page.takes, ...page.refs].map(([, picture]) => picture.assetId))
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
