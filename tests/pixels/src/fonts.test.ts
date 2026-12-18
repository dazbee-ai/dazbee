// Consolidated font rendering suite: selective face loading, script/colour emoji fonts,
// variable font weight axes across CPU/PDF/SVG, and HarfBuzz subset match copies.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { afterAll, describe, expect, it } from 'vitest'

import { type CatalogFace, coversAll, EMOJI_FAMILY, facesToLoad, FALLBACK_FAMILIES, type FontUse } from '@dazbee/fonts'
import { matchCopy } from '@dazbee/fonts/match-copy'
import { FONT_FILES_DIR, loadFontFiles } from '@dazbee/fonts/node'
import { emojiTestFont, restyledTestFont, TEST_EMOJI, variableTestFont } from '@dazbee/fonts/test-fonts'
import { renderDesign, renderVector, type ResourceBytes, resourceCache } from '@dazbee/renderer'
import { loadCanvasKit } from '@dazbee/renderer/node'
import { fontUses, parseDesign } from '@dazbee/schema'

import { comparePixels, decodePng, fixtureResources, type Pixels } from './pixels.ts'
import { pdfText, rasterisePdf, rasteriseSvg, startPdfium } from './vector.ts'

const ck = await loadCanvasKit()
const baseBytes = fixtureResources()
const shippedFontFiles = loadFontFiles()
const sharedCache = resourceCache(ck)
const pdfium = await startPdfium(afterAll)
afterAll(() => sharedCache.delete())

// ---------------------------------------------------------------------------
// 1. Selective face loading (uploads, Google statics, Google variable)
// ---------------------------------------------------------------------------
describe('loading only the faces a design uses', () => {
  type Face = CatalogFace & { bytes: Uint8Array }
  const shipped = (file: string) => new Uint8Array(readFileSync(join(FONT_FILES_DIR, file)))
  const REGULAR = shipped('NotoSans-Regular.ttf')
  const BOLD = shipped('NotoSans-Bold.ttf')
  const EXTRA_BOLD = shipped('NotoSans-ExtraBold.ttf')

  const face = (
    family: string,
    recorded: Omit<CatalogFace, 'family'>,
    source: Uint8Array,
    file: { weight?: number; unitsPerEm: number },
  ): Face => ({
    family,
    ...recorded,
    bytes: restyledTestFont(source, { ...file, italic: recorded.style === 'italic' }),
  })

  const UPLOADED = [
    face('Upload Test', { weight: 100, style: 'normal', source: 'upload' }, REGULAR, { weight: 100, unitsPerEm: 900 }),
    face('Upload Test', { weight: 300, style: 'normal', source: 'upload' }, REGULAR, { weight: 300, unitsPerEm: 1100 }),
    face('Upload Test', { weight: 400, style: 'normal', source: 'upload' }, REGULAR, { weight: 400, unitsPerEm: 1000 }),
    face('Upload Test', { weight: 500, style: 'normal', source: 'upload' }, BOLD, { weight: 500, unitsPerEm: 1150 }),
    face('Upload Test', { weight: 700, style: 'normal', source: 'upload' }, BOLD, { weight: 700, unitsPerEm: 1000 }),
    face('Upload Test', { weight: 900, style: 'normal', source: 'upload' }, EXTRA_BOLD, {
      weight: 900,
      unitsPerEm: 1000,
    }),
    face('Upload Test', { weight: 300, style: 'italic', source: 'upload' }, REGULAR, { weight: 300, unitsPerEm: 950 }),
    face('Upload Test', { weight: 700, style: 'italic', source: 'upload' }, BOLD, { weight: 700, unitsPerEm: 1050 }),
  ]
  const GOOGLE = [
    face('Google Test', { weight: 100, style: 'normal', source: 'google' }, REGULAR, { weight: 250, unitsPerEm: 900 }),
    face('Google Test', { weight: 200, style: 'normal', source: 'google' }, REGULAR, { weight: 275, unitsPerEm: 1100 }),
    face('Google Test', { weight: 400, style: 'normal', source: 'google' }, REGULAR, { weight: 400, unitsPerEm: 1000 }),
    face('Google Test', { weight: 700, style: 'normal', source: 'google' }, BOLD, { weight: 700, unitsPerEm: 1000 }),
    face('Google Test', { weight: 400, style: 'italic', source: 'google' }, BOLD, { weight: 400, unitsPerEm: 1200 }),
  ]
  const VARIABLE = [
    face(
      'Vary Test',
      { weight: 400, weights: { min: 100, max: 900 }, style: 'normal', source: 'google' },
      variableTestFont(),
      { unitsPerEm: 1000 },
    ),
    face(
      'Vary Test',
      { weight: 400, weights: { min: 100, max: 900 }, style: 'italic', source: 'google' },
      variableTestFont(),
      { unitsPerEm: 1150 },
    ),
  ]

  // Key boundary weights covering every exact face, midpoint, and fallback step from 100 to 900.
  const WEIGHTS = [100, 200, 250, 300, 350, 400, 500, 600, 700, 800, 900]
  const design = (family: string, weight: number, style: 'normal' | 'italic', runs: unknown[] = []) => ({
    meta: { designId: 'faces', name: 'Faces' },
    pages: { p1: { name: 'Page 1', order: 'a0' } },
    frames: {
      sq: {
        pageId: 'p1',
        name: 'Post',
        width: 520,
        height: 64,
        x: 0,
        y: 0,
        fills: [{ type: 'solid', color: '#FFFFFFFF' }],
        order: 'a0',
      },
    },
    nodes: {
      t: {
        type: 'text',
        parentId: 'sq',
        link: 't',
        index: 'a0',
        name: 'Words',
        props: {
          x: 8,
          y: 8,
          width: 504,
          height: 48,
          boxMode: 'fixed',
          text: 'Hamburgefonstiv 123',
          runs,
          style: { fontFamily: family, fontSize: 32, fontWeight: weight, fontStyle: style, color: '#15121AFF' },
        },
      },
    },
  })

  const withFaces = (faces: readonly Face[]): ResourceBytes => ({
    fonts: [...shippedFontFiles, ...faces.map(({ family, bytes }) => ({ family, bytes }))],
    fallbackFamilies: [...FALLBACK_FAMILIES],
    images: {},
  })
  const picked = (family: readonly Face[], uses: readonly FontUse[]) =>
    facesToLoad(
      family,
      uses.filter((use) => use.family === family[0]?.family),
    )

  const familyCache = resourceCache(ck)
  const subsetCache = resourceCache(ck)
  afterAll(() => {
    familyCache.delete()
    subsetCache.delete()
  })

  it('draws boundary weights and styles of uploads, Google statics, and variable faces identically to loading all faces', () => {
    for (const [name, family] of [
      ['uploads', UPLOADED],
      ['Google statics', GOOGLE],
      ['Google variable', VARIABLE],
    ] as const) {
      const fullRes = withFaces(family)
      const differ: string[] = []
      for (const style of ['normal', 'italic'] as const)
        for (const weight of WEIGHTS) {
          const json = design(family[0]?.family ?? '', weight, style)
          const loaded = picked(family, [{ family: family[0]?.family ?? '', weight, style }])
          const all = renderDesign(ck, json, 'sq', fullRes, familyCache).pixels
          const sub = renderDesign(ck, json, 'sq', withFaces(loaded), subsetCache).pixels
          if (!Buffer.from(sub).equals(Buffer.from(all))) differ.push(`${name} ${weight} ${style}`)
        }
      expect(differ).toEqual([])
    }
  })

  it('draws multi-run text from fewer faces and distinguishes distinct faces', () => {
    const json = design('Upload Test', 400, 'normal', [
      { start: 0, end: 5, style: { fontWeight: 700 } },
      { start: 6, end: 10, style: { fontStyle: 'italic', fontWeight: 300 } },
      { start: 12, end: 15, style: { fontWeight: 900, fontStyle: 'italic' } },
    ])
    const parsed = parseDesign(json)
    if (!parsed.success) throw new Error(parsed.errors.join('\n'))
    const loaded = picked(UPLOADED, fontUses(parsed.design))
    expect(loaded.map((f) => `${f.weight} ${f.style}`)).toEqual([
      '400 normal',
      '700 normal',
      '900 normal',
      '300 italic',
      '700 italic',
    ])
    const sub = renderDesign(ck, json, 'sq', withFaces(loaded), subsetCache).pixels
    const all = renderDesign(ck, json, 'sq', withFaces(UPLOADED), familyCache).pixels
    expect(Buffer.from(sub).equals(Buffer.from(all))).toBe(true)

    const u400 = Buffer.from(
      renderDesign(ck, design('Upload Test', 400, 'normal'), 'sq', withFaces(UPLOADED), familyCache).pixels,
    )
    const u300 = Buffer.from(
      renderDesign(ck, design('Upload Test', 300, 'normal'), 'sq', withFaces(UPLOADED), familyCache).pixels,
    )
    expect(u400.equals(u300)).toBe(false)
    const g100 = Buffer.from(
      renderDesign(ck, design('Google Test', 100, 'normal'), 'sq', withFaces(GOOGLE), familyCache).pixels,
    )
    const g400 = Buffer.from(
      renderDesign(ck, design('Google Test', 400, 'normal'), 'sq', withFaces(GOOGLE), familyCache).pixels,
    )
    expect(g100.equals(g400)).toBe(false)
  })
})

// ---------------------------------------------------------------------------
// 2. Script / colour emoji fonts
// ---------------------------------------------------------------------------
describe('script fonts (colour emoji)', () => {
  const emojiDesign = {
    meta: { designId: 'emoji', name: 'Emoji' },
    pages: { p1: { name: 'Page 1', order: 'a0' } },
    frames: {
      sq: {
        pageId: 'p1',
        name: 'Post',
        width: 480,
        height: 120,
        x: 0,
        y: 0,
        fills: [{ type: 'solid', color: '#FFFFFFFF' }],
        order: 'a0',
      },
    },
    nodes: {
      t: {
        type: 'text',
        parentId: 'sq',
        link: 't',
        index: 'a0',
        name: 'Party',
        props: {
          x: 16,
          y: 24,
          width: 448,
          height: 72,
          boxMode: 'fixed',
          text: `Hi ${TEST_EMOJI}`,
          style: { fontFamily: 'Noto Sans', fontSize: 48, color: '#15121AFF' },
        },
      },
    },
  }
  const withEmojiRes: ResourceBytes = {
    ...baseBytes,
    fonts: [...baseBytes.fonts, { family: EMOJI_FAMILY, bytes: emojiTestFont() }],
  }
  const emojiCache = resourceCache(ck)
  afterAll(() => emojiCache.delete())

  function coloured(pixels: Uint8Array) {
    let count = 0
    for (let i = 0; i < pixels.length; i += 4) {
      const [r = 0, g = 0, b = 0] = pixels.subarray(i, i + 3)
      if (Math.max(r, g, b) - Math.min(r, g, b) > 60) count++
    }
    return count
  }

  it('detects emoji font use, renders colour emoji on CPU (unstroked when outlined), and embeds in PDF and SVG', () => {
    const parsed = parseDesign(emojiDesign)
    if (!parsed.success) throw new Error(parsed.errors.join('\n'))
    expect([...new Set(fontUses(parsed.design).map((use) => use.family))]).toEqual([EMOJI_FAMILY, 'Noto Sans'])

    const without = renderDesign(ck, emojiDesign, 'sq', baseBytes, sharedCache)
    const withEmoji = renderDesign(ck, emojiDesign, 'sq', withEmojiRes, emojiCache)
    expect(coloured(without.pixels)).toBe(0)
    expect(coloured(withEmoji.pixels)).toBeGreaterThan(2000)

    const outlined = {
      ...emojiDesign,
      nodes: {
        t: {
          ...emojiDesign.nodes.t,
          props: {
            ...emojiDesign.nodes.t.props,
            style: { ...emojiDesign.nodes.t.props.style, outline: { width: 4, color: '#2050FFFF' } },
          },
        },
      },
    }
    const drawn = renderDesign(ck, outlined, 'sq', withEmojiRes, emojiCache)
    let differ = 0
    let worst = 0
    for (let y = 0; y < 120; y++)
      for (let x = 120; x < 480; x++) {
        const at = (y * 480 + x) * 4
        const d = Math.max(
          ...[0, 1, 2].map((c) => Math.abs((drawn.pixels[at + c] ?? 0) - (withEmoji.pixels[at + c] ?? 0))),
        )
        if (d > 0) differ++
        worst = Math.max(worst, d)
      }
    expect(worst).toBeLessThanOrEqual(80)
    expect(differ).toBeLessThan(coloured(withEmoji.pixels) / 4)

    for (const target of ['pdf', 'svg'] as const) {
      const w0 = renderVector(ck, emojiDesign, 'sq', baseBytes, target, sharedCache)
      const w1 = renderVector(ck, emojiDesign, 'sq', withEmojiRes, target, emojiCache)
      expect(w1.length, target).toBeGreaterThan(w0.length + 1000)
      if (target === 'svg') expect(new TextDecoder().decode(w1)).toContain('<image')
    }
  })
})

// ---------------------------------------------------------------------------
// 3. Variable fonts across CPU, PDF, and SVG
// ---------------------------------------------------------------------------
describe('variable fonts', () => {
  const WORDS = 'Weight Hamburger'
  const varyRes: ResourceBytes = {
    ...baseBytes,
    fonts: [...baseBytes.fonts, { family: 'Vary Sans', bytes: variableTestFont() }],
  }
  const varyCache = resourceCache(ck)
  afterAll(() => varyCache.delete())

  const varyDesign = (weight: number) => ({
    meta: { designId: 'vary', name: 'Vary' },
    pages: { p1: { name: 'Page 1', order: 'a0' } },
    frames: {
      sq: {
        pageId: 'p1',
        name: 'Post',
        width: 640,
        height: 120,
        x: 0,
        y: 0,
        fills: [{ type: 'solid', color: '#FFFFFFFF' }],
        order: 'a0',
      },
    },
    nodes: {
      t: {
        type: 'text',
        parentId: 'sq',
        link: 't',
        index: 'a0',
        name: 'Words',
        props: {
          x: 16,
          y: 24,
          width: 608,
          height: 72,
          boxMode: 'fixed',
          text: WORDS,
          style: { fontFamily: 'Vary Sans', fontSize: 56, fontWeight: weight, color: '#15121AFF' },
        },
      },
    },
  })

  function ink({ pixels }: Pick<Pixels, 'pixels'>) {
    let sum = 0
    for (let i = 0; i < pixels.length; i += 4) sum += 255 - (pixels[i] ?? 255)
    return sum / 255
  }

  it('draws heavier weights on CPU, PDF (with readable text), and SVG', async () => {
    const [thin, regular, bold, black] = [100, 400, 700, 900].map((w) =>
      ink(renderDesign(ck, varyDesign(w), 'sq', varyRes, varyCache)),
    ) as [number, number, number, number]
    expect(thin).toBeLessThan(regular * 0.6)
    expect(bold).toBeGreaterThan(regular * 1.3)
    expect(black).toBeGreaterThan(bold * 1.1)

    for (const target of ['pdf', 'svg'] as const) {
      const b400 = renderVector(ck, varyDesign(400), 'sq', varyRes, target, varyCache)
      const b900 = renderVector(ck, varyDesign(900), 'sq', varyRes, target, varyCache)
      const i400 = ink(target === 'pdf' ? await rasterisePdf(pdfium, b400) : rasteriseSvg(b400))
      const i900 = ink(target === 'pdf' ? await rasterisePdf(pdfium, b900) : rasteriseSvg(b900))
      expect(i900, target).toBeGreaterThan(i400 * 1.5)
      if (target === 'pdf') expect((await pdfText(pdfium, b900)).replace(/\s+/g, ' ').trim()).toBe(WORDS)
    }
  })
})

// ---------------------------------------------------------------------------
// 4. HarfBuzz subset match copies
// ---------------------------------------------------------------------------
describe('match copies', () => {
  const SAMPLES = [
    {
      file: 'NotoSans-Regular.ttf',
      family: 'Noto Sans',
      text: 'Summer Sale — 50% off, €9.99! Ça coûte peu «Ünïcödé» ΑΩ Привет ₹1,299 ™',
    },
    {
      file: 'NotoSansDevanagari-Regular.ttf',
      family: 'Noto Sans Devanagari',
      text: 'श्री दिवाली सेल क्षमता से ज़्यादा बचत ज्ञ त्र र्‍य हिंदी चाँद दुःख १२३४',
    },
    {
      file: 'NotoNaskhArabic-Regular.ttf',
      family: 'Noto Naskh Arabic',
      text: 'احصل على حذاء الجديد بخصم ٤٠٪ لا إلى سَلام مُحَمَّد كـــبير',
    },
  ]

  it('draws Latin, Devanagari, and Arabic subset copies pixel-identically to whole fonts while being smaller', () => {
    const copyCache = resourceCache(ck)
    try {
      for (const sample of SAMPLES) {
        expect(coversAll(sample.text)).toBe(true)
        const whole = shippedFontFiles.find((f) => f.file === sample.file)?.bytes ?? new Uint8Array()
        const copy = matchCopy(whole)
        if (!copy) throw new Error(`HarfBuzz made no copy of ${sample.file}`)
        expect(copy.length).toBeLessThan(whole.length)

        const words = {
          meta: { designId: 'match-copy', name: 'Match copy' },
          pages: { p1: { name: 'Page 1', order: 'a0' } },
          frames: {
            sq: {
              pageId: 'p1',
              name: 'Post',
              width: 720,
              height: 260,
              x: 0,
              y: 0,
              fills: [{ type: 'solid', color: '#FFFFFFFF' }],
              order: 'a0',
            },
          },
          nodes: {
            t: {
              type: 'text',
              parentId: 'sq',
              link: 't',
              index: 'a0',
              name: 'Sample',
              props: {
                x: 16,
                y: 16,
                width: 688,
                height: 228,
                boxMode: 'fixed',
                text: sample.text,
                style: { fontFamily: sample.family, fontSize: 40, color: '#15121AFF' },
              },
            },
          },
        }
        const fromWhole = decodePng(ck, renderDesign(ck, words, 'sq', baseBytes, sharedCache).png)
        const swapped: ResourceBytes = {
          ...baseBytes,
          fonts: shippedFontFiles.map((f) => (f.file === sample.file ? { ...f, bytes: copy } : f)),
        }
        const fromCopy = decodePng(ck, renderDesign(ck, words, 'sq', swapped, copyCache).png)
        expect(comparePixels(fromWhole, fromCopy).differing, sample.file).toBe(0)
        expect(fromWhole.pixels.some((ch) => ch < 128)).toBe(true)
      }
    } finally {
      copyCache.delete()
    }
  })
})
