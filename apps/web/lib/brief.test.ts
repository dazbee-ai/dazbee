// The brand home's brief: the blank design a size starts, the brief its form sends, its design's name, and why a
// round didn't start.
import { describe, expect, it } from 'vitest'

import { isAiSize, parseDesign } from '@dazbee/schema'

import { en } from '@/lib/i18n/en.ts'

import {
  briefDesign,
  briefFromForm,
  customAiSize,
  designName,
  refusalKey,
  refusedWords,
  STUDIO_FORMATS,
  studioFormatOf,
} from './brief.ts'

const WHITE = [{ type: 'solid', color: '#FFFFFFFF' }]
const named = (id: string) => `Name of ${id}`

describe('briefDesign', () => {
  it('makes one empty, white frame per picked size on one page, in the presets’ order, in a row 200 px apart', () => {
    const design = briefDesign('Spring sale', ['link-image', 'story', 'feed-square'], named)
    expect(design).toEqual({
      meta: { designId: 'replaced-by-the-api', name: 'Spring sale' },
      pages: { p1: { name: 'Page 1', order: 'a0' } },
      frames: {
        f1: {
          pageId: 'p1',
          name: 'Name of feed-square',
          width: 1080,
          height: 1080,
          x: 0,
          y: 0,
          fills: WHITE,
          order: 'a0',
        },
        f2: {
          pageId: 'p1',
          name: 'Name of story',
          width: 1080,
          height: 1920,
          x: 1280,
          y: 0,
          fills: WHITE,
          order: 'a1',
        },
        f3: {
          pageId: 'p1',
          name: 'Name of link-image',
          width: 1200,
          height: 628,
          x: 2560,
          y: 0,
          fills: WHITE,
          order: 'a2',
        },
      },
      nodes: {},
    })
    expect(parseDesign(design).success).toBe(true)
  })

  it('makes one Feed square frame when no size it knows was picked', () => {
    const design = briefDesign('Plain', ['banner'], named)
    expect(design.frames).toEqual({
      f1: {
        pageId: 'p1',
        name: 'Name of feed-square',
        width: 1080,
        height: 1080,
        x: 0,
        y: 0,
        fills: WHITE,
        order: 'a0',
      },
    })
  })
})

describe('briefFromForm', () => {
  const form = (fields: [string, string][]) => {
    const data = new FormData()
    for (const [name, value] of fields) data.append(name, value)
    return data
  }

  it('reads the words, pictures, reference design, one size and the speed', () => {
    const brief = briefFromForm(
      form([
        ['brief', '  Diwali serum sale\n'],
        ['image', 'a1'],
        ['image', 'a2'],
        ['reference', 'd9'],
        ['size', 'story'],
        ['mode', 'precise'],
      ]),
    )
    expect(brief).toEqual({
      words: 'Diwali serum sale',
      pictures: ['a1', 'a2'],
      size: { width: 1080, height: 1920 },
      mode: 'precise',
      reference: { designId: 'd9' },
      kit: null,
    })
  })

  it('reads the kit’s colours and fonts it picked, and whether it uses the logo and the voice, while its kit is on', () => {
    const fields: [string, string][] = [
      ['brief', 'Sale'],
      ['kit', 'on'],
      ['kitColor', 'primary'],
      ['kitColor', 'accent'],
      ['kitFont', 'heading'],
      ['kitLogo', 'logo-asset'],
    ]
    expect(briefFromForm(form(fields)).kit).toEqual({
      colors: ['primary', 'accent'],
      fonts: ['heading'],
      logo: true,
      voice: false,
    })
    expect(
      briefFromForm(
        form([
          ['brief', 'Sale'],
          ['kit', 'on'],
          ['kitVoice', 'on'],
        ]),
      ).kit,
    ).toEqual({
      colors: [],
      fonts: [],
      logo: false,
      voice: true,
    })
  })

  it('makes a Fast square with no reference and no kit when the form names neither size, speed nor kit', () => {
    expect(briefFromForm(form([['brief', 'Sale']]))).toEqual({
      words: 'Sale',
      pictures: [],
      size: { width: 1080, height: 1080 },
      mode: 'fast',
      kit: null,
    })
  })
})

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
