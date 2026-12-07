// The name a new group, Mask group or box takes, and the name a layer shows by.
import { describe, expect, it } from 'vitest'

import { ar } from '@/lib/i18n/ar.ts'
import { en } from '@/lib/i18n/en.ts'

import { layerName, shownLayerName } from './layer-name.ts'

describe('layerName', () => {
  it("names a new group, Mask group and box in the app's words", () => {
    expect(layerName(en, 'group')).toBe('Group')
    expect(layerName(en, 'maskGroup')).toBe('Mask group')
    expect(layerName(en, 'box')).toBe('Box')
    expect(layerName(ar, 'maskGroup')).toBe('مجموعة قناع')
  })
})

const text = (name: string, words: string) => ({ type: 'text', name, props: { text: words } }) as never

describe('shownLayerName', () => {
  it('shows a text layer never renamed by the first line of its words', () => {
    expect(shownLayerName(text('Text', '\nSummer sale\nUp to 50% off'))).toBe('Summer sale')
  })

  it('cuts long words with an ellipsis', () => {
    const shown = shownLayerName(text('Text', 'A headline that goes on far longer than any layer row could show'))
    expect(shown.length).toBe(40)
    expect(shown.endsWith('…')).toBe(true)
  })

  it('keeps the name of a text layer renamed, of one with no words, and of other layers', () => {
    expect(shownLayerName(text('Headline', 'Summer sale'))).toBe('Headline')
    expect(shownLayerName(text('Text', '  '))).toBe('Text')
    expect(shownLayerName({ type: 'graphic', name: 'Text', props: {} } as never)).toBe('Text')
  })
})
