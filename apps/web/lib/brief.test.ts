// The brand home's brief: the sizes its form sends, its design's name, and why a round didn't start.
import { describe, expect, it } from 'vitest'

import { isAiSize, SeedBoardChatFromHome, SendBoardChatMessage, StartBoardRound } from '@dazbee/schema'

import type { BrandFeedProduct } from '@/lib/brand-products.ts'
import { en } from '@/lib/i18n/en.ts'

import {
  customAiSize,
  designName,
  type HomeBrief,
  homeChatSeed,
  homeIdeasMessage,
  homeRoundJob,
  refusalKey,
  refusedWords,
  STUDIO_FORMATS,
  studioFormatOf,
} from './brief.ts'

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

function brief(over: Partial<HomeBrief> = {}): HomeBrief {
  return {
    words: 'Summer launch for busy mornings',
    pictures: [PICTURE],
    size: { width: 1080, height: 1350 },
    kit: null,
    reference: null,
    product: coldBrew,
    ...over,
  }
}

describe('designName', () => {
  it('is the first line, cut to 60 characters with an ellipsis', () => {
    expect(designName('Diwali sale\nwarm lights')).toBe('Diwali sale')
    expect(designName('x'.repeat(70))).toBe(`${'x'.repeat(59)}…`)
  })
})

describe('refusedWords', () => {
  it('says why a round didn’t start, and nothing for a key it doesn’t know', () => {
    expect(refusedWords('usedUp', en)).toBe(en.editor.brief.usedUp)
    expect(refusedWords('noWords', en)).toBe(en.editor.brief.noWords)
    expect(refusedWords('nope', en)).toBeNull()
    expect(refusedWords(undefined, en)).toBeNull()
  })
})

describe('STUDIO_FORMATS and refusalKey', () => {
  it('keeps all 8 studio home format slots inside AI ratio limits', () => {
    expect(STUDIO_FORMATS).toHaveLength(8)
    for (const fmt of STUDIO_FORMATS) {
      expect(isAiSize({ width: fmt.width, height: fmt.height })).toBe(true)
    }
  })

  it('maps API refusal codes to user-facing brief keys', () => {
    expect(refusalKey('used-up')).toBe('usedUp')
    expect(refusalKey('stopped')).toBe('paused')
    expect(refusalKey('not-allowed')).toBe('notAllowed')
    expect(refusalKey(null)).toBe('notStarted')
  })
})

describe('customAiSize', () => {
  it('takes whole sizes a round can make', () => {
    expect(customAiSize('1200', ' 900 ')).toEqual({ width: 1200, height: 900 })
  })

  it('refuses sizes out of the limits, past 3:1, not whole, or not numbers', () => {
    expect(customAiSize('10', '10')).toBeNull()
    expect(customAiSize('9000', '9000')).toBeNull()
    expect(customAiSize('728', '90')).toBeNull()
    expect(customAiSize('1080.5', '1080')).toBeNull()
    expect(customAiSize('', '1080')).toBeNull()
  })
})

describe('studioFormatOf', () => {
  it('names the Home size a design was made in', () => {
    expect(studioFormatOf(1080, 1350)).toBe('social')
    expect(studioFormatOf(1920, 1080)).toBe('video')
    expect(studioFormatOf(1240, 1754)).toBe('print')
  })

  it('names none for a size Home does not make', () => {
    expect(studioFormatOf(1350, 1080)).toBeNull()
    expect(studioFormatOf(728, 90)).toBeNull()
  })

  it('draws each slot in its size’s shape, at most 116 wide and 100 tall', () => {
    for (const fmt of STUDIO_FORMATS) {
      expect(fmt.previewW).toBeLessThanOrEqual(116)
      expect(fmt.previewH).toBeLessThanOrEqual(100)
      expect(Math.abs(fmt.previewW / fmt.previewH - fmt.width / fmt.height)).toBeLessThan(0.03)
    }
  })
})

describe('homeRoundJob', () => {
  it('starts the round with the picked product’s feed row, so its drafts use the product', () => {
    const job = StartBoardRound.parse(homeRoundJob(brief(), SECTION, TAKES))
    expect(job.product).toEqual({ feedId: FEED, rowId: ROW })
    expect(job.words).toBe('Summer launch for busy mornings')
    expect(job.pictures).toEqual([PICTURE])
    expect(job.size).toEqual({ width: 1080, height: 1350 })
    expect(job.takeIds).toEqual(TAKES)
  })

  it('names no product when none is picked, and keeps the reference ad', () => {
    const job = StartBoardRound.parse(
      homeRoundJob(brief({ product: null, reference: { designId: JOB } }), SECTION, TAKES),
    )
    expect(job.product).toBeUndefined()
    expect(job.reference).toEqual({ designId: JOB })
  })
})

describe('homeChatSeed', () => {
  it('shows the picked product on the brief’s message in the board chat', () => {
    const seed = SeedBoardChatFromHome.parse(homeChatSeed(brief(), JOB, SECTION, TAKES))
    expect(seed.product).toEqual({
      kind: 'product',
      feedId: FEED,
      rowId: ROW,
      label: 'Classic Cold Brew',
      option: '6-Pack',
      photoAssetId: PHOTO,
    })
    expect(seed.pictureAssetIds).toEqual([PICTURE])
  })
})

describe('homeIdeasMessage', () => {
  it('asks the board chat for ideas with the brief’s words, carrying the picked product', () => {
    const message = SendBoardChatMessage.parse(homeIdeasMessage(brief()))
    expect(message.directAction).toEqual({ kind: 'write_ideas', words: 'Summer launch for busy mornings' })
    expect(message.text).toBe('Summer launch for busy mornings')
    expect(message.product).toEqual({ feedId: FEED, rowId: ROW })
    expect(message.context).toEqual([
      { kind: 'asset', assetId: PICTURE, label: 'Picture 1' },
      { kind: 'product', feedId: FEED, rowId: ROW, label: 'Classic Cold Brew', option: '6-Pack', photoAssetId: PHOTO },
    ])
    expect(message.size).toEqual({ width: 1080, height: 1350 })
  })

  it('sends no product and no context for words alone', () => {
    const message = SendBoardChatMessage.parse(homeIdeasMessage(brief({ product: null, pictures: [] })))
    expect(message.product).toBeUndefined()
    expect(message.context).toBeUndefined()
  })
})
