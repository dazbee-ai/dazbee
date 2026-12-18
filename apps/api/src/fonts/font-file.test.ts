// Consolidated font binary inspection, script/preview-text detection, CanvasKit preview, and SVG-table stripping tests.
import { describe, expect, it } from 'vitest'

import { emojiTestFont, TEST_EMOJI, variableTestFont } from '@dazbee/fonts/test-fonts'
import { loadCanvasKit } from '@dazbee/renderer/node'
import { readImageHeader } from '@dazbee/schema'

import { fontFile } from '../test-files.ts'
import { fontPreview, fontScripts, readFontInfo, withoutSvgTable } from './font-file.ts'
import { previewText, scriptsOf } from './preview-text.ts'

async function drawnIn(font: Uint8Array, text: string) {
  const ck = await loadCanvasKit()
  const provider = ck.TypefaceFontProvider.Make()
  provider.registerFont(font, 'Font')
  const fonts = ck.FontCollection.Make()
  fonts.setDefaultFontManager(provider)
  const builder = ck.ParagraphBuilder.MakeFromFontCollection(
    new ck.ParagraphStyle({ textStyle: { color: ck.BLACK, fontFamilies: ['Font'], fontSize: 48 } }),
    fonts,
  )
  builder.addText(text)
  const paragraph = builder.build()
  paragraph.layout(600)
  const surface = ck.MakeSurface(600, 80)
  if (!surface) throw new Error('no surface')
  surface.getCanvas().clear(ck.WHITE)
  surface.getCanvas().drawParagraph(paragraph, 0, 0)
  const pixels = surface.makeImageSnapshot().readPixels(0, 0, {
    width: 600,
    height: 80,
    colorType: ck.ColorType.RGBA_8888,
    alphaType: ck.AlphaType.Unpremul,
    colorSpace: ck.ColorSpace.SRGB,
  })
  for (const x of [paragraph, builder, surface, fonts, provider]) x.delete()
  return pixels
}

function tablesOf(bytes: Uint8Array): Map<string, Uint8Array> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const tables = new Map<string, Uint8Array>()
  for (let i = 0; i < view.getUint16(4); i++) {
    const record = 12 + i * 16
    const tag = new TextDecoder().decode(bytes.subarray(record, record + 4))
    const at = view.getUint32(record + 8)
    tables.set(tag, bytes.subarray(at, at + view.getUint32(record + 12)))
  }
  return tables
}

function withAxis({ tag = 'wght', min = 100, at = 400, max = 900, count = 1, size = 20 } = {}) {
  const bytes = variableTestFont()
  const view = new DataView(bytes.buffer)
  const fvar = tablesOf(bytes).get('fvar')
  if (!fvar) throw new Error('no fvar')
  const table = fvar.byteOffset
  const axis = table + view.getUint16(table + 4)
  bytes.set(new TextEncoder().encode(tag), axis)
  for (const [offset, value] of [
    [4, min],
    [8, at],
    [12, max],
  ] as const)
    view.setInt32(axis + offset, value * 65536)
  view.setUint16(table + 8, count)
  view.setUint16(table + 10, size)
  return bytes
}

describe('readFontInfo', () => {
  it('reads static and variable weight axes (clamping out-of-range defaults) and ignores non-varying fvar tables', () => {
    expect(readFontInfo(fontFile('NotoSans-Regular.ttf'))).toEqual({
      contentType: 'font/ttf',
      family: 'Noto Sans',
      weight: 400,
      style: 'normal',
    })
    expect(readFontInfo(fontFile('NotoSans-ExtraBold.ttf'))).toMatchObject({ family: 'Noto Sans', weight: 800 })
    expect(readFontInfo(variableTestFont())).toEqual({
      contentType: 'font/ttf',
      family: 'Vary Sans',
      weight: 400,
      style: 'normal',
      weights: { min: 100, max: 900 },
    })
    expect(readFontInfo(withAxis({ min: 300, at: 200, max: 1200 }))).toMatchObject({
      weight: 300,
      weights: { min: 300, max: 1000 },
    })
    for (const bytes of [withAxis({ tag: 'wdth' }), withAxis({ min: 400, max: 400 }), withAxis({ count: 400 })])
      expect(readFontInfo(bytes)).not.toHaveProperty('weights')
  })

  it('refuses non-font data, WOFF2, collections, and truncated font binaries', () => {
    const font = fontFile('NotoSans-Regular.ttf')
    expect(readFontInfo(new TextEncoder().encode('not a font at all'))).toBeNull()
    expect(readFontInfo(new Uint8Array([...new TextEncoder().encode('wOF2'), ...font.subarray(4)]))).toBeNull()
    expect(readFontInfo(new Uint8Array([...new TextEncoder().encode('ttcf'), ...font.subarray(4)]))).toBeNull()
    expect(readFontInfo(font.subarray(0, 2000))).toBeNull()
  })
})

describe('fontScripts and previewText', () => {
  const points = (text: string) => [...text].map((char) => char.codePointAt(0) ?? 0)
  const face = (has: RegExp) => (text: string) => [...text].map((char, i) => (has.test(char) ? i + 1 : 0))

  it('detects scripts by frequency and selects script-appropriate preview text for Latin, CJK, Arabic, and emoji', () => {
    expect(scriptsOf(points('abcअआइईابتثج'))).toEqual(['Arab', 'Deva', 'Latn'])
    expect(scriptsOf(points('★+ب'))).toEqual(['Arab', 'Zsym', 'Zmth'])
    expect(scriptsOf(points('0123.,!ʹ'))).toEqual([])
    expect(previewText('Inter', ['Latn'], face(/[\p{L} ]/u))).toBe('Inter')
    expect(previewText('Bungee Shade', ['Latn'], face(/[A-Z ]/))).toBe('BUNGEE SHADE')
    expect(previewText('Noto Sans Arabic', ['Arab', 'Latn'], face(/[ء-ي]/u))).toBe('ءآأؤإئاب')
    expect(previewText('Mincho', ['Jpan'], face(/\p{Script=Hiragana}/u))).toBe('ぁあぃいぅうぇえ')
    expect(previewText('Emoji', ['Zsye'], face(/\p{Extended_Pictographic}/u))).toMatch(
      /^\p{Extended_Pictographic}{8}$/u,
    )
    expect(previewText('Blank', ['Latn'], face(/$^/))).toBe('Blank')
  })

  it('reads scripts from real font files and chooses renderable preview glyphs for non-Latin fonts', async () => {
    expect(fontScripts(fontFile('NotoNaskhArabic-Regular.ttf'))[0]).toBe('Arab')
    expect(fontScripts(fontFile('NotoSansDevanagari-Regular.ttf'))[0]).toBe('Deva')
    expect(fontScripts(emojiTestFont())).toEqual(['Zsym'])
    expect(fontScripts(new TextEncoder().encode('not a font'))).toEqual([])

    const ck = await loadCanvasKit()
    const bytes = fontFile('NotoNaskhArabic-Regular.ttf')
    const typeface = ck.Typeface.MakeTypefaceFromData(bytes.slice().buffer)
    if (!typeface) throw new Error('CanvasKit could not read Arabic font')
    const font = new ck.Font(typeface, 32)
    const glyphs = (text: string) => font.getGlyphIDs(text)
    const text = previewText('Noto Naskh Arabic', fontScripts(bytes), glyphs)
    expect(text).toMatch(/^\p{Script=Arab}+$/u)
    expect([...glyphs(text)]).not.toContain(0)
    font.delete()
    typeface.delete()
  })
})

describe('fontPreview and withoutSvgTable', { timeout: 30_000 }, () => {
  it('draws static and variable font previews at requested weights and rejects unreadable bytes', async () => {
    const preview = await fontPreview(fontFile('NotoSans-Bold.ttf'), {
      family: 'Noto Sans',
      weight: 700,
      style: 'normal',
    })
    expect(readImageHeader(preview)).toMatchObject({ contentType: 'image/png', height: 48 })

    const draw = (weight: number) => fontPreview(variableTestFont(), { family: 'Vary Sans', weight, style: 'normal' })
    const [thin, black] = await Promise.all([draw(100), draw(900)])
    const ck = await loadCanvasKit()
    const ink = (png: Uint8Array) => {
      const image = ck.MakeImageFromEncoded(png)
      if (!image) throw new Error('no image')
      const pixels = image.readPixels(0, 0, {
        width: image.width(),
        height: image.height(),
        colorType: ck.ColorType.RGBA_8888,
        alphaType: ck.AlphaType.Unpremul,
        colorSpace: ck.ColorSpace.SRGB,
      })
      image.delete()
      let alpha = 0
      for (let i = 3; i < (pixels?.length ?? 0); i += 4) alpha += pixels?.[i] ?? 0
      return alpha
    }
    expect(ink(thin)).toBeLessThan(ink(black))
    await expect(fontPreview(new Uint8Array(100), { family: 'X', weight: 400, style: 'normal' })).rejects.toThrow(
      /can't read/,
    )
  })

  it('strips SVG table with valid directory checksum while preserving rendered pixels and untouched fonts', async () => {
    const plain = fontFile('NotoSans-Regular.ttf')
    expect(withoutSvgTable(plain)).toBe(plain)

    const font = emojiTestFont()
    const before = tablesOf(font)
    expect(before.has('SVG ')).toBe(true)
    const dropped = withoutSvgTable(font)
    const after = tablesOf(dropped)
    expect([...after.keys()]).toEqual([...before.keys()].filter((tag) => tag !== 'SVG '))
    const view = new DataView(dropped.buffer, dropped.byteOffset, dropped.byteLength)
    let sum = 0
    for (let at = 0; at < dropped.length; at += 4) sum = (sum + view.getUint32(at)) >>> 0
    expect(sum).toBe(0xb1b0afba)
    expect(readFontInfo(dropped)).toEqual(readFontInfo(font))

    const beforePixels = await drawnIn(font, TEST_EMOJI)
    expect(await drawnIn(dropped, TEST_EMOJI)).toEqual(beforePixels)
  })
})
