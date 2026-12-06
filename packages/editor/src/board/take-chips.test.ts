import { describe, expect, it } from 'vitest'

import { CHIP_HEIGHT, chipAt, takeChips } from './take-chips.ts'

const BOX = { x: 100, y: 50, width: 240, height: 300 }
const words = () => 60
const editor = { canEdit: true, retrying: false, wordsWidth: words }

describe('takeChips', () => {
  it('puts Try again below the middle of a failed take, centred, for an editor', () => {
    const [chip] = takeChips('t1', { state: 'failed' }, BOX, editor)
    expect(chip?.kind).toBe('tryAgain')
    expect(chip?.rect.y).toBe(50 + 150 + 16)
    expect((chip?.rect.x ?? 0) + (chip?.rect.width ?? 0) / 2).toBe(220)
    expect(chip?.rect.height).toBe(CHIP_HEIGHT)
  })

  it('gives a reviewer no Try again', () => {
    expect(takeChips('t1', { state: 'failed' }, BOX, { ...editor, canEdit: false })).toEqual([])
  })

  it('puts Open design near the bottom of a take that has a design, for anyone', () => {
    const [chip] = takeChips('t1', { state: 'ready', designId: 'd1' }, BOX, { ...editor, canEdit: false })
    expect(chip?.kind).toBe('openDesign')
    expect((chip?.rect.y ?? 0) + CHIP_HEIGHT).toBe(50 + 300 - 8)
  })

  it('shows no chips on a take drawn too small for them', () => {
    expect(takeChips('t1', { state: 'failed', designId: 'd1' }, { ...BOX, width: 80 }, editor)).toEqual([])
  })
})

describe('chipAt', () => {
  it('finds the chip under a press, and none beside it', () => {
    const chips = takeChips('t1', { state: 'failed', designId: 'd1' }, BOX, editor)
    const open = chips.find((c) => c.kind === 'openDesign')
    if (!open) throw new Error('no Open design chip')
    expect(chipAt(chips, { x: open.rect.x + 2, y: open.rect.y + 2 })).toBe(open)
    expect(chipAt(chips, { x: open.rect.x - 2, y: open.rect.y + 2 })).toBeNull()
  })

  it('does not press Try again while the take is being made again', () => {
    const chips = takeChips('t1', { state: 'failed' }, BOX, { ...editor, retrying: true })
    const [chip] = chips
    if (!chip) throw new Error('no Try again chip')
    expect(chip.disabled).toBe(true)
    expect(chipAt(chips, { x: chip.rect.x + 2, y: chip.rect.y + 2 })).toBeNull()
  })
})
