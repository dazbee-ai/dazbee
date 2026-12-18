import { describe, expect, it } from 'vitest'

import { type CatalogFace, facesToLoad, missesDrawnFace, WHOLE_FAMILIES } from './face-match.ts'
import { GOOGLE_FONTS_COMMIT } from './google.ts'
import { FALLBACK_FAMILIES, FONT_FACES } from './index.ts'
import { EMOJI_FAMILY, SCRIPT_FONTS, scriptFamilies } from './scripts.ts'
import whole from './whole-families.json' with { type: 'json' }

const upload = (weight: number, style: 'normal' | 'italic' = 'normal'): CatalogFace => ({
  family: 'Test',
  weight,
  style,
  source: 'upload',
})
const google = (weight: number, style: 'normal' | 'italic' = 'normal'): CatalogFace => ({
  family: 'Test',
  weight,
  style,
  source: 'google',
})
const variable = (
  weight: number,
  min: number,
  max: number,
  style: 'normal' | 'italic' = 'normal',
  source: 'google' | 'upload' = 'google',
): CatalogFace => ({ family: 'Test', weight, weights: { min, max }, style, source })
const weightsOf = (faces: readonly CatalogFace[]) => faces.map((face) => `${face.weight} ${face.style}`)

const NINE = [100, 200, 300, 400, 500, 600, 700, 800, 900].flatMap((w) => [upload(w), upload(w, 'italic')])

describe('facesToLoad & WHOLE_FAMILIES', () => {
  it('keeps WHOLE_FAMILIES in sync with GOOGLE_FONTS_COMMIT and loads all faces of a whole family', () => {
    expect(whole.commit).toBe(GOOGLE_FONTS_COMMIT)
    const family = [...WHOLE_FAMILIES][0] ?? ''
    const faces = [400, 700].map((weight) => ({ family, weight, style: 'normal' as const, source: 'google' as const }))
    expect(facesToLoad(faces, [{ weight: 400, style: 'normal' }])).toEqual(faces)
  })

  it('loads exact requested faces deduplicated in catalog order, and nothing for empty inputs', () => {
    expect(
      weightsOf(
        facesToLoad(NINE, [
          { weight: 700, style: 'italic' },
          { weight: 400, style: 'normal' },
          { weight: 700, style: 'italic' },
        ]),
      ),
    ).toEqual(['400 normal', '700 italic'])
    expect(facesToLoad([], [{ weight: 400, style: 'normal' }])).toEqual([])
    expect(facesToLoad(NINE, [])).toEqual([])
  })

  it('falls back by CSS weight rules, opposite slant, and Skia weight-over-slant scoring', () => {
    const family = [upload(300), upload(400), upload(700)]
    expect(weightsOf(facesToLoad(family, [{ weight: 200, style: 'normal' }]))).toEqual(['300 normal'])
    expect(weightsOf(facesToLoad(family, [{ weight: 500, style: 'normal' }]))).toEqual(['400 normal'])
    expect(weightsOf(facesToLoad(family, [{ weight: 600, style: 'normal' }]))).toEqual(['700 normal'])
    expect(weightsOf(facesToLoad(family, [{ weight: 900, style: 'normal' }]))).toEqual(['700 normal'])

    expect(weightsOf(facesToLoad([upload(400), upload(700)], [{ weight: 700, style: 'italic' }]))).toEqual([
      '700 normal',
    ])
    expect(weightsOf(facesToLoad([upload(400, 'italic')], [{ weight: 400, style: 'normal' }]))).toEqual(['400 italic'])

    const skewed = [upload(400), upload(900), upload(100, 'italic')]
    expect(weightsOf(facesToLoad(skewed, [{ weight: 900, style: 'italic' }]))).toEqual(['900 normal'])
    expect(weightsOf(facesToLoad(skewed, [{ weight: 100, style: 'italic' }]))).toEqual(['100 italic'])
  })

  it('loads a variable file once across weights and picks only the italic variable file for italic text', () => {
    const family = [variable(400, 100, 900), variable(400, 100, 900, 'italic')]
    expect(
      weightsOf(
        facesToLoad(family, [
          { weight: 100, style: 'normal' },
          { weight: 550, style: 'normal' },
          { weight: 900, style: 'normal' },
        ]),
      ),
    ).toEqual(['400 normal'])
    for (const weight of [100, 400, 700, 900])
      expect(weightsOf(facesToLoad(family, [{ weight, style: 'italic' }]))).toEqual(['400 italic'])
  })

  it('loads Google Thin + ExtraLight for 200 while trusting upload weights', () => {
    const gFamily = [google(100), google(200), google(400)]
    expect(weightsOf(facesToLoad(gFamily, [{ weight: 200, style: 'normal' }]))).toEqual(['100 normal', '200 normal'])
    expect(weightsOf(facesToLoad(gFamily, [{ weight: 400, style: 'normal' }]))).toEqual(['400 normal'])
    expect(weightsOf(facesToLoad([upload(100), upload(200), upload(400)], [{ weight: 200, style: 'normal' }]))).toEqual(
      ['200 normal'],
    )
  })

  it('detects families whose differing widths cause CanvasKit to miss the drawn face', () => {
    const faces = [google(400), google(700)]
    expect(
      missesDrawnFace(faces, [
        { weight: 400, width: 7, slant: 0 },
        { weight: 700, width: 5, slant: 0 },
      ]),
    ).toBe(true)
    expect(
      missesDrawnFace(faces, [
        { weight: 400, width: 5, slant: 0 },
        { weight: 700, width: 5, slant: 0 },
      ]),
    ).toBe(false)
  })
})

describe('SCRIPT_FONTS & scriptFamilies', () => {
  it('keeps SCRIPT_FONTS unique, disjoint from shipped and fallback families, with emoji last', () => {
    const names = SCRIPT_FONTS.map((f) => f.family)
    expect(new Set(names).size).toBe(names.length)
    expect(names.filter((name) => FONT_FACES.some((face) => face.family === name))).toEqual([])
    expect(SCRIPT_FONTS.filter((f) => FALLBACK_FAMILIES.includes(f.family))).toEqual([])
    expect(names.at(-1)).toBe(EMOJI_FAMILY)
  })

  it('handles shipped scripts, emoji/pictographs, and CJK disambiguation with punctuation', () => {
    expect(scriptFamilies('Fresh roast, 20% off! Ελλάδα Привет नमस्ते مرحبا 0123 © ® ™ ‼ ↔ € •')).toEqual([])

    for (const text of ['Sale 😀', '🇮🇳', '👍🏽', '👨‍👩‍👧', 'Call 1️⃣', 'I ❤️ it', '☀', '©️', '‼️'])
      expect(scriptFamilies(text), text).toEqual([EMOJI_FAMILY])

    expect(scriptFamilies('日本語です')).toEqual(['Noto Sans JP'])
    expect(scriptFamilies('カタカナ')).toEqual(['Noto Sans JP'])
    expect(scriptFamilies('新品上市')).toEqual(['Noto Sans SC'])
    expect(scriptFamilies('한국어')).toEqual(['Noto Sans KR'])
    expect(scriptFamilies('大韓民國 한국')).toEqual(['Noto Sans KR'])
    expect(scriptFamilies('「セール」')).toEqual(['Noto Sans JP'])
    expect(scriptFamilies('「세일」')).toEqual(['Noto Sans KR'])
    for (const text of ['（新品）。', '。', 'ＳＡＬＥ', 'ㄅㄆㄇ'])
      expect(scriptFamilies(text), text).toEqual(['Noto Sans SC'])
  })

  it('maps each non-shipped script to its family and orders/deduplicates multi-script text', () => {
    const cases: [string, string][] = [
      ['สวัสดี', 'Noto Sans Thai'],
      ['שלום', 'Noto Sans Hebrew'],
      ['বাংলা', 'Noto Sans Bengali'],
      ['ગુજરાતી', 'Noto Sans Gujarati'],
      ['ਪੰਜਾਬੀ', 'Noto Sans Gurmukhi'],
      ['ಕನ್ನಡ', 'Noto Sans Kannada'],
      ['മലയാളം', 'Noto Sans Malayalam'],
      ['ଓଡ଼ିଆ', 'Noto Sans Oriya'],
      ['தமிழ்', 'Noto Sans Tamil'],
      ['తెలుగు', 'Noto Sans Telugu'],
      ['සිංහල', 'Noto Sans Sinhala'],
      ['ქართული', 'Noto Sans Georgian'],
      ['Հայերեն', 'Noto Sans Armenian'],
      ['ខ្មែរ', 'Noto Sans Khmer'],
      ['ລາວ', 'Noto Sans Lao'],
      ['မြန်မာ', 'Noto Sans Myanmar'],
      ['አማርኛ', 'Noto Sans Ethiopic'],
    ]
    for (const [text, family] of cases) expect(scriptFamilies(text), text).toEqual([family])

    expect(scriptFamilies('😀 שלום 新品 สวัสดี 😀 新')).toEqual([
      'Noto Sans SC',
      'Noto Sans Thai',
      'Noto Sans Hebrew',
      EMOJI_FAMILY,
    ])
  })
})
