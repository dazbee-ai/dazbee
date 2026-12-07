import { describe, expect, it } from 'vitest'

import { CHIP_HEIGHT, chipAt, takeChips } from './take-chips.ts'

const BOX = { x: 100, y: 50, width: 240, height: 300 }
const editor = { canEdit: true, retrying: false, wordsWidth: () => 60 }

describe('takeChips & chipAt', () => {
  it('places Try again (editors only) and Open design (anyone), hides on small boxes, and skips disabled chips on hit-test', () => {
    const [retry] = takeChips('t1', { state: 'failed' }, BOX, editor)
    expect(retry?.kind).toBe('tryAgain')
    expect(retry?.rect.y).toBe(50 + 150 + 16)
    expect((retry?.rect.x ?? 0) + (retry?.rect.width ?? 0) / 2).toBe(220)
    expect(retry?.rect.height).toBe(CHIP_HEIGHT)
    expect(takeChips('t1', { state: 'failed' }, BOX, { ...editor, canEdit: false })).toEqual([])

    const [open] = takeChips('t1', { state: 'ready', designId: 'd1' }, BOX, { ...editor, canEdit: false })
    expect(open?.kind).toBe('openDesign')
    expect((open?.rect.y ?? 0) + CHIP_HEIGHT).toBe(50 + 300 - 8)
    expect(takeChips('t1', { state: 'failed', designId: 'd1' }, { ...BOX, width: 80 }, editor)).toEqual([])

    const both = takeChips('t1', { state: 'failed', designId: 'd1' }, BOX, editor)
    const openChip = both.find((c) => c.kind === 'openDesign')
    if (!openChip) throw new Error('no Open design chip')
    expect(chipAt(both, { x: openChip.rect.x + 2, y: openChip.rect.y + 2 })).toBe(openChip)
    expect(chipAt(both, { x: openChip.rect.x - 2, y: openChip.rect.y + 2 })).toBeNull()

    const retrying = takeChips('t1', { state: 'failed' }, BOX, { ...editor, retrying: true })
    expect(retrying[0]?.disabled).toBe(true)
    expect(chipAt(retrying, { x: (retrying[0]?.rect.x ?? 0) + 2, y: (retrying[0]?.rect.y ?? 0) + 2 })).toBeNull()
  })
})
