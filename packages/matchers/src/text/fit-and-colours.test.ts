import { afterAll, describe, expect, it } from 'vitest'

import { loadFontFiles } from '@dazbee/fonts/node'
import type { Pixels } from '@dazbee/renderer'
import { loadCanvasKit } from '@dazbee/renderer/node'
import type { Color, Rgb } from '@dazbee/schema'

import { ciede2000, srgbToLab } from '../looks-same/colour.ts'
import { hexColour, hexRgb } from '../shape/parts/colour.ts'
import { type Placed, textDrawer, type TextLayerProps, textLayerProps, type TextLook } from './draw-text.ts'
import { finerFit } from './finer-fit.ts'
import { fitFace, placeByInk, SPACING_RANGE } from './light/fit.ts'
import { spacedApart } from './light/letters-apart.ts'
import {
  inkParts,
  lookOf,
  NARROW_WORDS,
  narrowPiece,
  OVERLAP_FROM,
  WIDE_FACE,
  worstOverlap,
} from './light/test-letters.ts'
import { judgeText } from './light/verify.ts'
import { readPiece } from './read-piece.ts'
import { colourRuns, type LetterColour, letterColours, runsOf } from './run-colours.ts'
import { NO_KIT, shippedFaces } from './test-text-pieces.ts'

const ck = await loadCanvasKit()
const allShipped = loadFontFiles().map(({ family, bytes }) => ({ family, bytes }))
const sharedDrawer = textDrawer(ck, allShipped)
const squeezingDrawer = textDrawer(ck, allShipped, { lettersApart: false })

const FACE = { family: 'Noto Sans', weight: 800, style: 'normal' as const }
const noto800Bytes = shippedFaces().get(`${FACE.family}|${FACE.weight}|${FACE.style}`)
if (!noto800Bytes) throw new Error('Noto Sans 800 is not shipped')
const NOTO_FACES = [{ family: FACE.family, bytes: noto800Bytes }]
const notoDrawer = textDrawer(ck, NOTO_FACES)

afterAll(() => {
  sharedDrawer.delete()
  squeezingDrawer.delete()
  notoDrawer.delete()
})

const WORDS = 'Ride the\ncity lighter.'
const DOT = { start: WORDS.length - 1, end: WORDS.length }
const CITY = { start: 9, end: 13 }
const WHITE: Color = '#FEFEFEFF'
const NAVY: Color = '#0F2748FF'
const LIME: Color = '#9EDA20FF'
const BEHIND: Rgb = [40, 90, 70]

const LOOK: TextLook = { ...FACE, size: 64, spacing: 0, align: 'start', color: WHITE }
const PLACE: Placed = { x: 12, y: 8, width: 420, height: 180, rotation: 0 }
const FRAME = { width: 444, height: 196 }

const drawn = (look: TextLook, runs: TextLayerProps['runs'] = [], ...under: TextLayerProps[]): Pixels =>
  notoDrawer.draw(FRAME.width, FRAME.height, ...under, { ...textLayerProps(WORDS, look, PLACE), runs })

const flat = ({ width, height, pixels }: Pixels, [red, green, blue]: Rgb): Pixels => {
  const out = new Uint8Array(pixels.length)
  for (let i = 0; i < width * height; i++) {
    const alpha = (pixels[i * 4 + 3] ?? 0) / 255
    for (const [c, behind] of [red, green, blue].entries())
      out[i * 4 + c] = Math.round((pixels[i * 4 + c] ?? 0) * alpha + behind * (1 - alpha))
    out[i * 4 + 3] = 255
  }
  return { width, height, pixels: out }
}

const grainy = ({ width, height, pixels }: Pixels, by: number): Pixels => {
  const out = new Uint8Array(pixels)
  let seed = 11
  for (let i = 0; i < width * height; i++)
    for (let c = 0; c < 3; c++) {
      seed = (Math.imul(seed, 1103515245) + 12345) >>> 0
      const moved = (pixels[i * 4 + c] ?? 0) + Math.round(((seed >>> 16) / 65535 - 0.5) * 2 * by)
      out[i * 4 + c] = Math.max(0, Math.min(255, moved))
    }
  return { width, height, pixels: out }
}

const runsOver = (piece: Pixels, look: TextLook = LOOK, place: Placed = PLACE) => {
  const reading = readPiece({ pixels: piece, words: WORDS, angle: 0 }).whole
  const target = { reading, words: WORDS, backgrounds: [BEHIND], kit: NO_KIT, scale: 1 }
  const { scores } = judgeText(notoDrawer, target, look, place)
  return colourRuns(ck, NOTO_FACES, target, { look, place, scores })
}

const apart = (a: Color, b: Color): number => ciede2000(srgbToLab(...hexRgb(a)), srgbToLab(...hexRgb(b)))
const lettersIn = (colours: readonly (Rgb | null)[]): LetterColour[] =>
  colours.map((colour, k) => ({ start: k, end: k + 1, count: colour ? 40 : 3, colour }))

describe('run-colours (runsOf, letterColours, colourRuns)', () => {
  const white: Rgb = [254, 254, 254]
  const lime: Rgb = [158, 218, 32]

  it('detects single-letter, multi-word, and thin-letter-inherited runs in runsOf', () => {
    expect(runsOf('abcd.', WHITE, lettersIn([white, white, white, white, lime]))).toEqual([
      { start: 4, end: 5, style: { color: LIME } },
    ])

    const multi = [0, 1, 3, 4, 6, 7].map((start, k) => ({
      start,
      end: start + 1,
      count: 40,
      colour: k < 2 ? white : lime,
    }))
    expect(runsOf('ab cd ef', WHITE, multi)).toEqual([{ start: 3, end: 8, style: { color: LIME } }])

    expect(
      runsOf('ab il', WHITE, [
        { start: 0, end: 1, count: 40, colour: white },
        { start: 1, end: 2, count: 3, colour: null },
        { start: 3, end: 4, count: 3, colour: null },
        { start: 4, end: 5, count: 40, colour: lime },
      ]),
    ).toEqual([{ start: 3, end: 5, style: { color: LIME } }])
  })

  it('rejects uniform, gradient, high-spread, and mismatched-base-colour sequences in runsOf', () => {
    expect(
      runsOf('abcde', WHITE, lettersIn([white, [250, 252, 249], [255, 251, 254], [248, 250, 252], white])),
    ).toEqual([])
    const steps = Array.from({ length: 9 }, (_, k): Rgb => [254 - 12 * k, 254 - 4 * k, 254 - 27 * k])
    expect(runsOf('abcdefghi', WHITE, lettersIn(steps))).toEqual([])

    const near: Rgb = [218, 218, 218]
    const other: Rgb = [172, 172, 172]
    expect(runsOf('abcd', WHITE, lettersIn([white, white, near, other]))).toEqual([])
    expect(runsOf('abcd', WHITE, lettersIn([white, white, white, other]))).toHaveLength(1)
    expect(runsOf('abcd.', NAVY, lettersIn([white, white, white, white, lime]))).toEqual([])
  })

  it('reads letter colours accurately on cut-outs and 1 px inset on flat crops', () => {
    const cutout = drawn(LOOK, [{ ...DOT, style: { color: LIME } }])
    const cutLetters = letterColours(notoDrawer, cutout, textLayerProps(WORDS, LOOK, PLACE))
    expect(cutLetters.map(({ start, end }) => WORDS.slice(start, end)).join('')).toBe(WORDS.replace(/\s/g, ''))
    for (const { start, colour } of cutLetters) {
      expect(colour).not.toBeNull()
      expect(apart(hexColour(...(colour ?? BEHIND)), start === DOT.start ? LIME : WHITE)).toBeLessThan(1)
    }

    const navyLook = { ...LOOK, color: NAVY }
    const flatCrop = flat(drawn(navyLook, [{ ...DOT, style: { color: LIME } }]), [255, 255, 255])
    const ink = readPiece({ pixels: flatCrop, words: WORDS, angle: 0 }).whole.ink.data
    const flatLetters = letterColours(notoDrawer, flatCrop, textLayerProps(WORDS, navyLook, PLACE), ink)
    for (const { start, colour } of flatLetters) {
      expect(colour).not.toBeNull()
      expect(apart(hexColour(...(colour ?? BEHIND)), start === DOT.start ? LIME : NAVY)).toBeLessThan(1)
    }
  })

  it('finds colour runs on cut-out dots, flat crops, and grainy words', () => {
    const foundDot = runsOver(drawn(LOOK, [{ ...DOT, style: { color: LIME } }]))
    expect(foundDot?.runs).toEqual([{ ...DOT, style: { color: LIME } }])
    expect(foundDot?.judged.same).toBe(true)
    expect(foundDot?.judged.scores.far).toBe(0)

    const foundGrainy = runsOver(grainy(drawn(LOOK, [{ ...CITY, style: { color: LIME } }]), 14))
    expect(foundGrainy?.runs).toHaveLength(1)
    expect(foundGrainy?.runs[0]).toMatchObject(CITY)
    expect(apart(foundGrainy?.runs[0]?.style.color ?? WHITE, LIME)).toBeLessThan(4)

    const navyLook = { ...LOOK, color: NAVY }
    const foundFlat = runsOver(flat(drawn(navyLook, [{ ...DOT, style: { color: LIME } }]), [255, 255, 255]), navyLook)
    expect(foundFlat?.runs).toEqual([{ ...DOT, style: { color: LIME } }])
  })

  it('rejects colour runs for uniform/grainy, shadowed, gradient, outlined, or misaligned text', () => {
    expect(runsOver(grainy(drawn(LOOK), 40))).toBeNull()

    const shadow = textLayerProps(WORDS, { ...LOOK, color: '#101010C0' }, { ...PLACE, x: PLACE.x + 4, y: PLACE.y + 4 })
    expect(runsOver(drawn(LOOK, [], shadow))).toBeNull()

    const letters = [...WORDS].flatMap((letter, at) => (letter.trim() ? [at] : []))
    const [from, to] = [hexRgb(WHITE), hexRgb(LIME)]
    const steps = letters.map((at, k) => {
      const mixed = ([0, 1, 2] as const).map((c) => from[c] + ((to[c] - from[c]) * k) / (letters.length - 1))
      return { start: at, end: at + 1, style: { color: hexColour(mixed[0] ?? 0, mixed[1] ?? 0, mixed[2] ?? 0) } }
    })
    expect(runsOver(drawn(LOOK, steps))).toBeNull()

    const outlinedLook = { ...LOOK, outline: { width: 3, color: '#111111FF' as Color } }
    expect(runsOver(drawn(outlinedLook, [{ ...DOT, style: { color: LIME } }]), outlinedLook)).toBeNull()

    const shifted = drawn(LOOK, [{ ...CITY, style: { color: LIME } }])
    expect(runsOver(shifted, LOOK, { ...PLACE, x: PLACE.x + 60 })).toBeNull()
  })
})

describe('spacedApart, fitFace & finerFit', () => {
  it('keeps non-negative spacing unchanged, finds tightest non-overlapping spacing, and widens for outlines', () => {
    for (const spacing of [0, 30]) {
      const look = lookOf('Noto Sans', 800, 60, spacing)
      expect(spacedApart(sharedDrawer, 'WAVE', look)).toBe(look)
    }

    const words = 'WAVE'
    const squeezed = lookOf('Noto Sans', 800, 60, SPACING_RANGE.min)
    expect(worstOverlap(sharedDrawer, words, squeezed)).toBeGreaterThan(OVERLAP_FROM)
    const tightest = spacedApart(sharedDrawer, words, squeezed).spacing
    expect(tightest).toBeGreaterThan(SPACING_RANGE.min)
    expect(tightest).toBeLessThan(0)
    expect(worstOverlap(sharedDrawer, words, { ...squeezed, spacing: tightest })).toBeLessThanOrEqual(OVERLAP_FROM)
    expect(spacedApart(sharedDrawer, words, { ...squeezed, spacing: tightest + 1 }).spacing).toBe(tightest + 1)
    expect(spacedApart(sharedDrawer, words, { ...squeezed, spacing: tightest - 1 }).spacing).toBe(tightest)

    const outlined = { ...squeezed, outline: { width: 6, color: '#000000FF' as const } }
    expect(spacedApart(sharedDrawer, words, outlined).spacing).toBeGreaterThan(tightest)
  })

  it('keeps Arabic and Devanagari joined letters connected at tight spacing', () => {
    for (const [family, words] of [
      ['Noto Naskh Arabic', 'تخفيضات الصيف'],
      ['Noto Sans Devanagari', 'दिवाली सेल आज ही'],
    ] as const) {
      const squeezed = lookOf(family, 700, 60, SPACING_RANGE.min)
      const apartLook = spacedApart(sharedDrawer, words, squeezed)
      expect(worstOverlap(sharedDrawer, words, apartLook)).toBeLessThanOrEqual(OVERLAP_FROM)
      expect(inkParts(sharedDrawer, words, apartLook)).toBe(inkParts(sharedDrawer, words, { ...squeezed, spacing: 0 }))
    }
  })

  it('fits wide faces without letter overlap via fitFace and finerFit, and places faint ink via placeByInk', () => {
    const { work } = readPiece({ pixels: narrowPiece(ck), words: NARROW_WORDS })
    const fitted = fitFace(sharedDrawer, work, NARROW_WORDS, WIDE_FACE)
    if (!fitted) throw new Error('the wide face was not fitted')
    expect(fitted.look.spacing).toBeGreaterThan(SPACING_RANGE.min)
    expect(worstOverlap(sharedDrawer, NARROW_WORDS, fitted.look)).toBeLessThanOrEqual(OVERLAP_FROM)

    const squeezed = fitFace(squeezingDrawer, work, NARROW_WORDS, WIDE_FACE)
    expect(squeezed && worstOverlap(sharedDrawer, NARROW_WORDS, squeezed.look)).toBeGreaterThan(OVERLAP_FROM)

    const finer = finerFit(sharedDrawer, work, NARROW_WORDS, fitted)
    expect(finer).not.toBe(fitted)
    expect(worstOverlap(sharedDrawer, NARROW_WORDS, finer.look)).toBeLessThanOrEqual(OVERLAP_FROM)

    const faintLook = lookOf(WIDE_FACE.family, WIDE_FACE.weight, 1, 20)
    expect(placeByInk(sharedDrawer, work, NARROW_WORDS, WIDE_FACE, faintLook)?.overlap).toBeGreaterThanOrEqual(0)
  })
})
