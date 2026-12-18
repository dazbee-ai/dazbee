import { afterAll, describe, expect, it } from 'vitest'

import type { CatalogFace } from '@dazbee/fonts'
import { loadFontFiles } from '@dazbee/fonts/node'
import type { Pixels } from '@dazbee/renderer'
import { loadCanvasKit } from '@dazbee/renderer/node'
import type { MatchAnswer, MatchKit, MatchSetting } from '@dazbee/schema'

import { ciede2000, srgbToLab } from '../looks-same/colour.ts'
import { hexRgb } from '../shape/parts/colour.ts'
import { pickFit } from './brand-first.ts'
import { textDrawer } from './draw-text.ts'
import { pieceFingerprint } from './fingerprint.ts'
import { fontKey, parseFontKey } from './font-key.ts'
import type { FontSource } from './font-source.ts'
import type { Fitted } from './light/fit.ts'
import { spacedApart } from './light/letters-apart.ts'
import { closeness } from './light/verify.ts'
import { matchText, matchTextWithFace, TEXT_STEPS, type TextStep } from './match-text.ts'
import { readPiece } from './read-piece.ts'
import { shortlist, type ShortlistInput } from './shortlist.ts'
import { textMatcherFiles } from './test-text-files.ts'
import {
  blankPiece,
  drawText,
  lightDrawings,
  lightFonts,
  type LightPiece,
  lightPieces,
  NO_KIT,
  NOISE_WORDS,
  noisePiece,
  shippedFaces,
  type ShortlistPiece,
  shortlistPieces,
  textJob,
  textLayerOf,
} from './test-text-pieces.ts'
import { coversByIndex, FINGERPRINT_NUMBERS } from './text-files.ts'

const ck = await loadCanvasKit()
const { files, model } = await textMatcherFiles()
const fonts = lightFonts()
const pieces = lightPieces(ck, fonts)
const sPieces = shortlistPieces(ck)
const shipped = shippedFaces()
const shippedList = loadFontFiles()

afterAll(() => model.release())

const shippedFile = (file: string) => shippedList.find((face) => face.file === file)?.bytes ?? new Uint8Array()
const UPLOAD = { family: 'Brand Grotesk', weight: 800, bytes: shippedFile('NotoSans-ExtraBold.ttf') }

const FIXTURE_FONTS: FontSource = {
  face: async (key) =>
    key === `${UPLOAD.family}|${UPLOAD.weight}|normal` ? UPLOAD.bytes : (fonts.get(key) ?? shipped.get(key) ?? null),
}
const DEPS = { ck, files, model, fonts: FIXTURE_FONTS }
const KIT_DEPS = { ...DEPS, kitFaces: [{ family: UPLOAD.family, weight: UPLOAD.weight, style: 'normal' as const }] }

const NO_FONTS: FontSource = { face: () => Promise.reject(new Error('no face should be loaded')) }
const UNDRAWN = '𓂀'
const SIZE_WITHIN = 0.03
const SPACING_WITHIN = 3
const OUTLINE_WITHIN = 1
const AMOUNT_WITHIN = 10
const TILTED_COLOUR = '#C2185BFF'
const NEAR_MISS = '#C2188FFF'

const pieceOf = (id: string): LightPiece => {
  const found = pieces.find((p) => p.id === id)
  if (!found) throw new Error(`no light piece ${id}`)
  return found
}

const sPieceOf = (id: string): ShortlistPiece => {
  const found = sPieces.find((p) => p.id === id)
  if (!found) throw new Error(`no shortlist piece ${id}`)
  return found
}

const fingerprintCache = new Map<string, Float32Array>()
async function fingerprintOf(piece: ShortlistPiece): Promise<Float32Array> {
  const cached = fingerprintCache.get(piece.id)
  if (cached) return cached
  const { work } = readPiece({ pixels: piece.pixels, words: piece.words })
  const fp = await pieceFingerprint(model, files, work.level, work.lines)
  fingerprintCache.set(piece.id, fp)
  return fp
}

async function shortlistOf(piece: ShortlistPiece, input: Partial<ShortlistInput> = {}) {
  return shortlist({
    ck,
    files,
    fingerprint: await fingerprintOf(piece),
    words: piece.words,
    kitFonts: {},
    kitFaces: [],
    fonts: NO_FONTS,
    ...input,
  })
}

function fingerprintOfKey(key: string): Float32Array {
  const row = files.rows.get(key)
  if (row === undefined) throw new Error(`no fingerprint for ${key}`)
  return files.fingerprints.slice(row * FINGERPRINT_NUMBERS, (row + 1) * FINGERPRINT_NUMBERS)
}

function shortlistFor(fingerprint: Float32Array, words: string) {
  return shortlist({ ck, files, fingerprint, words, kitFonts: {}, kitFaces: [], fonts: NO_FONTS })
}

async function runMatch(
  pixels: Pixels,
  words: string,
  { setting = 'light', kit = NO_KIT, deps = DEPS }: { setting?: MatchSetting; kit?: MatchKit; deps?: typeof DEPS } = {},
): Promise<MatchAnswer> {
  const { job, piece } = textJob(ck, pixels, words, { setting, kit })
  return matchText(job, piece, deps)
}

function closenessOf(answer: MatchAnswer): number {
  if (answer.kind !== 'layers') throw new Error(`a picture: ${answer.why}`)
  const { ssim, inkMissed } = answer.scores
  if (ssim === undefined || inkMissed === undefined) throw new Error('missing text scores')
  return closeness({ ...answer.scores, ssim, inkMissed })
}

function fitOf(family: string, shape: number, rank: number, brandToken?: string): Fitted {
  return {
    face: { key: `${family}|400|normal`, family, weight: 400, style: 'normal', ...(brandToken ? { brandToken } : {}) },
    look: { family, weight: 400, style: 'normal', size: 40, spacing: 0, align: 'start', color: '#000000FF' },
    place: { x: 0, y: 0, width: 100, height: 40, rotation: 0 },
    rank,
    overlap: shape,
    shape,
    lines: [],
    lineGaps: [],
  }
}

describe('shortlist', () => {
  it('achieves prototype top-5 recall across Latin, Arabic, and Devanagari pieces deterministically', async () => {
    const prototypeFound = { latin: 6, arabic: 2, devanagari: 3 } as const
    for (const [script, expected] of Object.entries(prototypeFound)) {
      let found = 0
      for (const p of sPieces.filter(({ id }) => id.startsWith(`${script}-`))) {
        const { nearest } = await shortlistOf(p)
        expect(nearest).toHaveLength(5)
        if (nearest.some((face) => face.key === p.key)) found++
      }
      expect(found, script).toBeGreaterThanOrEqual(expected)
    }
    const latin = sPieceOf('latin-1')
    expect(await shortlistOf(latin)).toEqual(await shortlistOf(latin))
  })

  it('enforces index coverage filtering and loads whole faces once for non-indexed characters', async () => {
    const latin = sPieceOf('latin-1')
    const plain = await shortlistOf(latin)
    const withRupee = await shortlistOf(latin, { words: `${latin.words} ₹` })
    expect(plain.nearest.map((f) => f.key)).toContain('Heebo|700|normal')
    expect(withRupee.nearest.map((f) => f.key)).not.toContain('Heebo|700|normal')
    expect(withRupee.nearest).toHaveLength(5)
    for (const face of withRupee.candidates)
      expect(coversByIndex(files, files.rows.get(face.key) ?? -1, `${latin.words} ₹`)).toBe(true)

    const asked: { key: string; copy: boolean }[] = []
    const customFonts: FontSource = {
      face: (key, copy) => {
        asked.push({ key, copy })
        return Promise.resolve(key.startsWith('Roboto|') ? shippedFile('NotoSans-Bold.ttf') : null)
      },
    }
    const nonIndexed = await shortlistOf(latin, { words: `${latin.words} ⅓`, fonts: customFonts })
    expect(nonIndexed.nearest.length).toBeGreaterThan(0)
    for (const face of nonIndexed.nearest) expect(face.family).toBe('Roboto')
    expect(asked.every(({ copy }) => !copy)).toBe(true)
    expect(asked.length).toBeLessThanOrEqual(15)
  })

  it('prepends fingerprinted and uploaded brand-kit faces while excluding script mismatches', async () => {
    const latin = sPieceOf('latin-1')
    const lobster = await shortlistOf(latin, { kitFonts: { heading: 'Lobster', body: 'Lobster' } })
    expect(lobster.brand).toEqual([
      { key: 'Lobster|400|normal', family: 'Lobster', weight: 400, style: 'normal', brandToken: 'heading' },
    ])
    expect(lobster.candidates[0]).toEqual(lobster.brand[0])
    expect(lobster.similarities.get('Lobster|400|normal')).toBeTypeOf('number')

    const kitFaces: CatalogFace[] = [
      { family: 'Brand Grotesk', weight: 400, style: 'normal' },
      { family: 'Brand Grotesk', weight: 800, style: 'normal' },
      { family: 'Brand Grotesk', weight: 100, weights: { min: 100, max: 900 }, style: 'italic' },
    ]
    const asked: string[] = []
    const uploadFonts: FontSource = {
      face: (key) => {
        asked.push(key)
        return Promise.resolve(shippedFile('NotoSans-Bold.ttf'))
      },
    }
    const uploaded = await shortlistOf(latin, { kitFonts: { body: 'Brand Grotesk' }, kitFaces, fonts: uploadFonts })
    expect(uploaded.brand).toEqual([
      { key: 'Brand Grotesk|800|normal', family: 'Brand Grotesk', weight: 800, style: 'normal', brandToken: 'body' },
      { key: 'Brand Grotesk|800|italic', family: 'Brand Grotesk', weight: 800, style: 'italic', brandToken: 'body' },
    ])
    expect(asked.sort()).toEqual(['Brand Grotesk|800|italic', 'Brand Grotesk|800|normal'])

    const arabic = await shortlistOf(sPieceOf('arabic-1'), {
      kitFonts: { body: 'Brand Grotesk' },
      kitFaces,
      fonts: uploadFonts,
    })
    expect(arabic.brand).toEqual([])
  })

  it('blocks non-letter faces even for their own fingerprint and matches all-caps faces for mixed case', async () => {
    for (const key of ['Wavefont|600|normal', 'Linefont|600|normal', 'Libre Barcode 128|400|normal']) {
      const { nearest } = await shortlistFor(fingerprintOfKey(key), 'mornings,\nat home')
      expect(nearest).toHaveLength(5)
      expect(nearest.map((face) => face.family)).not.toContain(parseFontKey(key)?.family)
      for (const face of nearest) expect(files.neverListed.has(files.rows.get(face.key) ?? -1)).toBe(false)
    }

    const sixCaps = fingerprintOfKey('Six Caps|400|normal')
    for (const words of ['TRAIN LIKE YOU MEAN IT', 'Train like you mean it'])
      expect((await shortlistFor(sixCaps, words)).nearest[0]?.key).toBe('Six Caps|400|normal')
  })
})

describe('brand-first matching', () => {
  it('picks kit fonts within 0.03 shape threshold and binds/skips kit fonts & uploads appropriately', async () => {
    const best = fitOf('Roboto', 0.9, 1.3)
    const near = fitOf('Lato', 0.875, 1.2, 'heading')
    const far = fitOf('Lato', 0.865, 1.2, 'heading')
    expect(pickFit([best, near])).toBe(near)
    expect(pickFit([best, far])).toBe(best)
    expect(pickFit([best, fitOf('Lato', 0.89, 1.25)])).toBe(best)
    expect(pickFit([])).toBeUndefined()

    const plain = pieceOf('latin-plain')
    const bound = textLayerOf(
      await runMatch(plain.pixels, plain.words, {
        kit: { ...NO_KIT, fonts: { heading: 'Montserrat' } },
        deps: KIT_DEPS,
      }),
    )
    expect(bound.props.style).toMatchObject({ fontFamily: 'Montserrat', fontWeight: 800 })
    expect(bound.bindings).toEqual({ fontFamily: 'brand:heading' })

    const skipped = textLayerOf(
      await runMatch(plain.pixels, plain.words, {
        kit: { ...NO_KIT, fonts: { heading: 'Montserrat Alternates' } },
        deps: KIT_DEPS,
      }),
    )
    expect(skipped.props.style.fontFamily).toBe('Montserrat')
    expect(skipped.bindings).toBeUndefined()

    const drawing = lightDrawings().find((d) => d.id === 'latin-outlined')
    if (!drawing) throw new Error('missing latin-outlined')
    const uploadPixels = drawText(ck, { ...drawing, family: UPLOAD.family, weight: UPLOAD.weight }, [UPLOAD])
    const uploaded = textLayerOf(
      await runMatch(uploadPixels, drawing.words, {
        kit: { ...NO_KIT, fonts: { heading: UPLOAD.family } },
        deps: KIT_DEPS,
      }),
    )
    expect(uploaded.props.style).toMatchObject({ fontFamily: UPLOAD.family, fontWeight: UPLOAD.weight })
    expect(uploaded.bindings).toEqual({ fontFamily: 'brand:heading' })
  })

  it('binds kit colours within threshold (excluding ΔE00 12 and hollow fills) and binds matching kit textStyles', async () => {
    const tilted = pieceOf('latin-tilted')
    const boundColour = textLayerOf(
      await runMatch(tilted.pixels, tilted.words, {
        kit: { ...NO_KIT, colors: { accent: TILTED_COLOUR } },
        deps: KIT_DEPS,
      }),
    )
    expect(boundColour.props.style.color).toBe(TILTED_COLOUR)
    expect(boundColour.bindings).toEqual({ textColor: 'brand:accent' })

    expect(ciede2000(srgbToLab(...hexRgb(TILTED_COLOUR)), srgbToLab(...hexRgb(NEAR_MISS)))).toBeCloseTo(12, 1)
    const unboundColour = textLayerOf(
      await runMatch(tilted.pixels, tilted.words, {
        kit: { ...NO_KIT, colors: { accent: NEAR_MISS } },
        deps: KIT_DEPS,
      }),
    )
    expect(unboundColour.props.style.color).not.toBe(NEAR_MISS)
    expect(unboundColour.bindings).toBeUndefined()

    const hollow = pieceOf('latin-hollow-italic')
    const ink = `${hollow.outline?.color}FF`
    const hollowLayer = textLayerOf(
      await runMatch(hollow.pixels, hollow.words, { kit: { ...NO_KIT, colors: { ink } }, deps: KIT_DEPS }),
    )
    expect(hollowLayer.props.style.color.slice(7)).toBe('00')
    expect(hollowLayer.props.style.outline?.color).toBe(ink)
    expect(hollowLayer.bindings).toBeUndefined()

    const tight = pieceOf('latin-tight')
    const styled = textLayerOf(
      await runMatch(tight.pixels, tight.words, {
        kit: {
          ...NO_KIT,
          fonts: { heading: 'Montserrat' },
          textStyles: [
            {
              token: 'headline',
              name: 'Headline',
              font: { token: 'heading' },
              fontWeight: 800,
              fontStyle: 'normal',
              letterSpacing: { unit: 'percent', value: -5 },
            },
          ],
        },
        deps: KIT_DEPS,
      }),
    )
    expect(styled.bindings).toEqual({ textStyle: 'brand:headline' })
    expect(styled.props.style).toMatchObject({
      fontFamily: 'Montserrat',
      fontWeight: 800,
      letterSpacing: { unit: 'percent', value: -5 },
    })
    expect(styled.props.style.lineHeight).toBeUndefined()
  })
})

describe('matchText & matchTextWithFace', () => {
  it('round-trips representative Latin, Arabic, and Devanagari pieces in Light (size, tilt, outline, spacing)', async () => {
    for (const id of ['latin-plain', 'latin-tilted', 'arabic-outlined', 'devanagari-loose']) {
      const piece = pieceOf(id)
      const answer = await runMatch(piece.pixels, piece.words, { setting: 'light' })
      expect(answer, id).toMatchObject({ kind: 'layers', approximate: false })
      const { style, text, rotation, runs } = textLayerOf(answer).props
      expect(`${style.fontFamily}|${style.fontWeight}|${style.fontStyle}`).toBe(piece.key)
      expect(Math.abs(style.fontSize / piece.size - 1)).toBeLessThan(SIZE_WITHIN)
      expect(text).toBe(piece.words)
      expect(runs).toEqual([])
      expect(Math.abs(rotation - (piece.rotation ?? 0))).toBeLessThan(1)
      expect(Boolean(style.outline)).toBe(Boolean(piece.outline))
      expect(Math.abs(style.letterSpacing.value - (piece.spacing ?? 0))).toBeLessThan(SPACING_WITHIN)
    }
  })

  it('uses Hybrid by default: keeps finer fit when same, falls back to Light when different, and is deterministic', async () => {
    const plain = pieceOf('latin-plain')
    const { job, piece: jobPiece } = textJob(ck, plain.pixels, plain.words)
    expect(job.setting).toBe('hybrid')
    const hybrid = await matchTextWithFace(job, jobPiece, DEPS)
    expect(await matchTextWithFace(job, jobPiece, DEPS)).toEqual(hybrid)
    expect(hybrid.face && fontKey(hybrid.face)).toBe(plain.key)
    expect(hybrid.answer).toMatchObject({ kind: 'layers', approximate: false })
    expect(Math.abs(textLayerOf(hybrid.answer).props.style.fontSize / plain.size - 1)).toBeLessThan(SIZE_WITHIN)

    const lightPlain = await runMatch(plain.pixels, plain.words, { setting: 'light' })
    expect(hybrid.answer).not.toEqual(lightPlain)

    const arabic = pieceOf('arabic-outlined')
    const lightArabic = await runMatch(arabic.pixels, arabic.words, { setting: 'light' })
    const hybridArabic = await runMatch(arabic.pixels, arabic.words, { setting: 'hybrid' })
    expect(lightArabic.kind).toBe('layers')
    expect(hybridArabic).toEqual(lightArabic)
  })

  it('reconstructs hollow text with transparent fill/outline and returns thin filled letters as filled', async () => {
    const hollow = pieceOf('latin-hollow-italic')
    const hollowAns = await runMatch(hollow.pixels, hollow.words, { setting: 'hybrid' })
    expect(hollowAns).toMatchObject({ kind: 'layers', approximate: false })
    const { style: hStyle } = textLayerOf(hollowAns).props
    expect(`${hStyle.fontFamily}|${hStyle.fontWeight}|${hStyle.fontStyle}`).toBe(hollow.key)
    expect(hStyle.color.slice(7)).toBe('00')
    expect(hStyle.outline?.color).toBe(`${hollow.outline?.color}FF`)
    expect(Math.abs((hStyle.outline?.width ?? 0) - (hollow.outline?.width ?? 0))).toBeLessThanOrEqual(OUTLINE_WITHIN)

    const words = 'BOB'
    const thin = drawText(ck, {
      words,
      family: 'Noto Sans',
      weight: 400,
      size: 48,
      colour: '#222222',
      background: '#FFFFFF',
    })
    expect(readPiece({ pixels: thin, words }).whole.fill).toBeNull()
    const noto = shipped.get('Noto Sans|400|normal') ?? null
    const { job, piece } = textJob(ck, thin, words)
    const thinAns = await matchText(job, piece, { ck, files, model, fonts: { face: async () => noto } })
    expect(thinAns).toMatchObject({ kind: 'layers', approximate: false })
    expect(textLayerOf(thinAns).props.style.color).toBe('#222222FF')
    expect(textLayerOf(thinAns).props.style.outline).toBeUndefined()
  })

  it('matches curved text (arcUp & circle) and multi-colour word runs', async () => {
    const drawing = pieceOf('latin-tilted')
    const face = parseFontKey(drawing.key)
    const bytes = fonts.get(drawing.key)
    if (!face || !bytes) throw new Error(`no face ${drawing.key}`)

    for (const curve of [
      { shape: 'arcUp', amount: 50 },
      { shape: 'circle', amount: 40 },
    ] as const) {
      const pixels = drawText(ck, { ...drawing, ...face, rotation: 0, curve }, [{ family: face.family, bytes }])
      const answer = await runMatch(pixels, drawing.words, { setting: 'light' })
      const { style, curve: found } = textLayerOf(answer).props
      expect(`${style.fontFamily}|${style.fontWeight}|${style.fontStyle}`).toBe(drawing.key)
      expect(found?.shape).toBe(curve.shape)
      expect(Math.abs((found?.amount ?? 0) - curve.amount)).toBeLessThanOrEqual(AMOUNT_WITHIN)
    }

    const twoColour = drawText(ck, { ...drawing, ...face, runs: [{ start: 11, end: 15, colour: '#1565C0' }] }, [
      { family: face.family, bytes },
    ])
    const runAns = await runMatch(twoColour, drawing.words, { setting: 'hybrid' })
    expect(runAns).toMatchObject({ kind: 'layers', approximate: false })
    const { style, runs } = textLayerOf(runAns).props
    expect(style.color).toBe(`${drawing.colour}FF`)
    expect(runs).toEqual([{ start: 11, end: 15, style: { color: '#1565C0FF' } }])
  })

  it('spaces tightly-set letters apart in Hybrid when visual match holds, and keeps tight spacing in Light', async () => {
    const words = 'MAXIMUM'
    const face = { family: 'Noto Sans', weight: 800, style: 'normal' as const }
    const spacing = -15
    const pixels = drawText(ck, { words, ...face, size: 60, spacing, colour: '#222222', background: '#FFFFFF' })
    const bytes = shipped.get(fontKey(face)) ?? null
    const drawer = textDrawer(ck, [{ family: face.family, bytes: bytes ?? new Uint8Array() }])
    const tightest = spacedApart(drawer, words, {
      ...face,
      size: 60,
      spacing,
      align: 'start',
      color: '#222222FF',
    }).spacing
    drawer.delete()

    const deps = { ck, files, model, fonts: { face: async () => bytes } }
    const hybridAns = await runMatch(pixels, words, { setting: 'hybrid', deps })
    const lightAns = await runMatch(pixels, words, { setting: 'light', deps })
    expect(textLayerOf(hybridAns).props.style.letterSpacing.value).toBeGreaterThanOrEqual(tightest - 0.5)
    expect(Math.abs(textLayerOf(lightAns).props.style.letterSpacing.value - spacing)).toBeLessThan(SPACING_WITHIN)
  })

  it('handles approximate noise fallback, undrawn script fallback to Noto, failures, and step callbacks', async () => {
    const noise = noisePiece()
    const { job: lightNoiseJob, piece: noiseJobPiece } = textJob(ck, noise, NOISE_WORDS, { setting: 'light' })
    const lightNoise = await matchText(lightNoiseJob, noiseJobPiece, DEPS)
    const { answer: hybridNoise, face: hybridFace } = await matchTextWithFace(
      { ...lightNoiseJob, setting: 'hybrid' },
      noiseJobPiece,
      DEPS,
    )
    expect(lightNoise).toMatchObject({ kind: 'layers', approximate: true })
    expect(hybridNoise).toMatchObject({ kind: 'layers', approximate: true })
    expect(closenessOf(hybridNoise)).toBeGreaterThanOrEqual(closenessOf(lightNoise))
    const { style: noiseStyle } = textLayerOf(hybridNoise).props
    expect(hybridFace).toEqual({
      family: noiseStyle.fontFamily,
      weight: noiseStyle.fontWeight,
      style: noiseStyle.fontStyle,
    })

    for (const [id, family] of [
      ['latin-plain', 'Noto Sans'],
      ['arabic-plain', 'Noto Naskh Arabic'],
    ] as const) {
      const piece = pieceOf(id)
      const words = `${piece.words} ${UNDRAWN}`
      const fallback = await runMatch(piece.pixels, words, { setting: 'hybrid' })
      expect(fallback).toMatchObject({ kind: 'layers', approximate: true })
      expect(textLayerOf(fallback).props.style.fontFamily).toBe(family)
    }

    const plain = pieceOf('latin-plain')
    const noFontsDeps = { ck, files, model, fonts: { face: async () => null } }
    expect(await runMatch(plain.pixels, plain.words, { setting: 'hybrid', deps: noFontsDeps })).toEqual({
      kind: 'picture',
      why: 'failed',
    })
    expect(await runMatch(plain.pixels, `${plain.words} ${UNDRAWN}`, { setting: 'hybrid', deps: noFontsDeps })).toEqual(
      {
        kind: 'picture',
        why: 'failed',
      },
    )
    expect(await runMatch(blankPiece(), NOISE_WORDS, { setting: 'hybrid' })).toEqual({
      kind: 'picture',
      why: 'failed',
    })

    for (const [setting, expectedSteps] of [
      ['hybrid', TEXT_STEPS],
      ['light', ['reading', 'shortlist', 'fitting']],
    ] as const) {
      const { job, piece } = textJob(ck, plain.pixels, plain.words, { setting })
      const told: TextStep[] = []
      await matchText(job, piece, { ...DEPS, step: (s) => told.push(s) })
      expect(told).toEqual(expectedSteps)
    }
  })
})
