import { describe, expect, it } from 'vitest'

import { designFonts } from './design-fonts.ts'

const text = (words: string, fontFamily: string, fontWeight = 400) => ({
  type: 'text',
  name: words,
  props: { text: words, style: { fontFamily, fontWeight, fontStyle: 'normal', fontSize: 20 }, runs: [] },
})

describe('designFonts', () => {
  it('lists each family the texts are drawn in once, sorted, leaving other layers out', () => {
    const design = {
      frames: {},
      nodes: {
        a: text('Sale', 'Inter', 700),
        b: text('Now on', 'Fraunces'),
        c: text('Today', 'Inter'),
        d: { type: 'graphic', name: 'Shape', props: {} },
      },
    }
    expect(designFonts(design as never)).toEqual(['Fraunces', 'Inter'])
  })
})
