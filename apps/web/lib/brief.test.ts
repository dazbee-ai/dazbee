// Brand home brief contract: AI size bounds and schema-validated payloads for round jobs, chat seeds, and ideas messages.
import { describe, expect, it } from 'vitest'

import { isAiSize, SeedBoardChatFromHome, SendBoardChatMessage, StartBoardRound } from '@dazbee/schema'

import type { BrandFeedProduct } from '@/lib/brand-products.ts'

import { customAiSize, type HomeBrief, homeChatSeed, homeIdeasMessage, homeRoundJob, STUDIO_FORMATS } from './brief.ts'

const FEED = '018f4f5e-0000-7000-8000-000000000001'
const ROW = '018f4f5e-0000-7000-8000-000000000002'
const PHOTO = '018f4f5e-0000-7000-8000-000000000003'
const PICTURE = '018f4f5e-0000-7000-8000-000000000004'
const SECTION = '018f4f5e-0000-7000-8000-000000000005'
const TAKES = [6, 7, 8, 9].map((n) => `018f4f5e-0000-7000-8000-00000000000${n}`)
const JOB = '018f4f5e-0000-7000-8000-000000000010'

const coldBrew: BrandFeedProduct = {
  feedId: FEED,
  rowId: ROW,
  feedName: 'Products',
  name: 'Classic Cold Brew',
  option: '6-Pack',
  price: 'INR 799',
  photoAssetId: PHOTO,
}

const brief = (over: Partial<HomeBrief> = {}): HomeBrief => ({
  words: 'Summer launch for busy mornings',
  pictures: [PICTURE],
  size: { width: 1080, height: 1350 },
  reference: null,
  product: coldBrew,
  ...over,
})

describe('brief size limits and API payload contracts', () => {
  it('keeps all studio formats within AI size limits and rejects out-of-range or >3:1 custom sizes', () => {
    expect(STUDIO_FORMATS.every((f) => isAiSize({ width: f.width, height: f.height }))).toBe(true)
    expect(customAiSize('1200', ' 900 ')).toEqual({ width: 1200, height: 900 })
    for (const [w, h] of [
      ['10', '10'],
      ['9000', '9000'],
      ['728', '90'],
      ['1080.5', '1080'],
      ['', '1080'],
    ] as const) {
      expect(customAiSize(w, h)).toBeNull()
    }
  })

  it('builds valid StartBoardRound, SeedBoardChatFromHome, and SendBoardChatMessage payloads with and without product/reference', () => {
    const withProd = StartBoardRound.parse(homeRoundJob(brief(), SECTION, TAKES))
    expect(withProd).toMatchObject({ product: { feedId: FEED, rowId: ROW }, pictures: [PICTURE], takeIds: TAKES })

    const withRef = StartBoardRound.parse(
      homeRoundJob(brief({ product: null, reference: { designId: JOB } }), SECTION, TAKES),
    )
    expect(withRef.product).toBeUndefined()
    expect(withRef.reference).toEqual({ designId: JOB })

    const seed = SeedBoardChatFromHome.parse(homeChatSeed(brief(), JOB, SECTION, TAKES))
    expect(seed.product).toMatchObject({ feedId: FEED, rowId: ROW, photoAssetId: PHOTO })

    const ideas = SendBoardChatMessage.parse(homeIdeasMessage(brief()))
    expect(ideas.directAction).toEqual({ kind: 'write_ideas', words: 'Summer launch for busy mornings' })
    expect(ideas.context).toHaveLength(2)

    const bare = SendBoardChatMessage.parse(homeIdeasMessage(brief({ product: null, pictures: [] })))
    expect([bare.product, bare.context]).toEqual([undefined, undefined])
  })
})
