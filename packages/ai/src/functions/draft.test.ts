import { describe, expect, it } from 'vitest'

import type { RoundPlanAnswer } from '@dazbee/schema'

import { PICTURES_SENTENCE } from '../prompts/ads/draft.ts'
import { type DraftBrief, draftCall } from './draft.ts'

const brief = (over: Partial<DraftBrief> = {}): DraftBrief => ({
  words: 'Winter sale',
  pictures: [],
  logoKey: 'logo',
  productPhotoKey: 'product',
  size: { width: 1024, height: 1024 },
  ...over,
})

const ad = (shows_product: boolean) => ({
  kind: 'offer',
  shows_product,
  idea: 'idea',
  arrangement: 'arrangement',
  picture: 'picture',
  prompt: 'A finished, professional square ad.',
})

const plan = { ads: [ad(true), ad(false)] } as unknown as RoundPlanAnswer

const picturesOf = (call: ReturnType<typeof draftCall>) => ('pictures' in call ? call.pictures : [])
const promptOf = (call: ReturnType<typeof draftCall>) => ('prompt' in call ? call.prompt : '')

describe('draftCall', () => {
  it('sends the product photo and the logo to a draft that shows the product', () => {
    const call = draftCall(brief(), plan, 0, 'gpt-image-2.5-sunburst', '')
    expect(picturesOf(call)).toEqual(['product', 'logo'])
    expect(promptOf(call)).toContain(PICTURES_SENTENCE)
  })

  it('never sends the logo on its own: a draft without the product and without brief pictures sends none', () => {
    const call = draftCall(brief(), plan, 1, 'gpt-image-2.5-sunburst', '')
    expect(picturesOf(call)).toEqual([])
    expect(promptOf(call)).not.toContain(PICTURES_SENTENCE)
  })

  it('keeps the logo beside the brief’s own pictures when the draft does not show the product', () => {
    const call = draftCall(brief({ pictures: ['reference'] }), plan, 1, 'gpt-image-2.5-sunburst', '')
    expect(picturesOf(call)).toEqual(['reference', 'logo'])
  })
})
