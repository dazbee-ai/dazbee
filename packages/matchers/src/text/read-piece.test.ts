import { createHash } from 'node:crypto'

import { describe, expect, it } from 'vitest'

import { GOOGLE_FONTS, googleFaces } from '@dazbee/fonts/google'
import { loadCanvasKit } from '@dazbee/renderer/node'
import type { Rgb } from '@dazbee/schema'

import { ciede2000, srgbToLab } from '../looks-same/colour.ts'
import { faceOfKey, parseFontKey } from './font-key.ts'
import { type Box, type Ink, inkBox } from './ink.ts'
import { type PieceReading, type ReadPiece, readPiece, WORK_LINE_HEIGHT } from './read-piece.ts'
import { type DrawnText, drawText, lightFonts, lightPieces } from './test-text-pieces.ts'

const ck = await loadCanvasKit()

const OUTLINED: Omit<DrawnText, 'background'> = {
  words: 'Big Summer Sale\nToday',
  family: 'Noto Sans',
  weight: 800,
  size: 96,
  colour: '#F4C430',
  outline: { width: 4, color: '#1B1464' },
  rotation: 5,
  align: 'center',
}

const HOLLOW: Omit<DrawnText, 'background'> = {
  words: 'Big Sale',
  family: 'Noto Sans',
  weight: 800,
  size: 96,
  colour: '#FFFFFF',
  outline: { width: 4, color: '#FFFFFF' },
  hollow: true,
}

const CURVED: Omit<DrawnText, 'background' | 'words'> = {
  family: 'Noto Sans',
  weight: 800,
  size: 56,
  colour: '#1B1464',
}

const deltaE = (a: Rgb, b: Rgb) => ciede2000(srgbToLab(...a), srgbToLab(...b))
const inkSum = ({ data }: PieceReading['ink']) => data.reduce((sum, v) => sum + v, 0)

const digest = ({ whole, work, scale }: ReadPiece) => {
  const of = ({ ink, level, ...rest }: PieceReading) => ({
    ...rest,
    ink: createHash('sha256').update(ink.data).digest('hex'),
    level: createHash('sha256').update(level.data).digest('hex'),
  })
  return { whole: of(whole), work: of(work), scale }
}

describe('font-key & inkBox', () => {
  const facesOf = (family: string) => {
    const listed = GOOGLE_FONTS.find((f) => f.family === family)
    if (!listed) throw new Error(`${family} left the Google list`)
    return googleFaces(listed)
  }

  it('parses valid/invalid font keys and resolves variable vs static catalog faces', () => {
    expect(parseFontKey('42dot Sans|300|normal')).toEqual({ family: '42dot Sans', weight: 300, style: 'normal' })
    expect(parseFontKey('A|B|700|italic')).toEqual({ family: 'A|B', weight: 700, style: 'italic' })
    for (const text of ['Roboto|750|normal', 'Roboto|700|oblique', 'Roboto|700', '|400|normal'])
      expect(parseFontKey(text)).toBeNull()

    const robotoKey = parseFontKey('Roboto|700|normal')
    if (!robotoKey) throw new Error('not a key')
    const named = faceOfKey(robotoKey, facesOf('Roboto'))
    expect(named?.weight).toBe(700)
    expect(named?.face).toMatchObject({
      file: 'Roboto[wdth,wght].ttf',
      style: 'normal',
      weights: { min: 100, max: 900 },
    })

    const abeezee = facesOf('ABeeZee')
    expect(faceOfKey({ family: 'ABeeZee', weight: 400, style: 'italic' }, abeezee)?.face.file).toBe(
      'ABeeZee-Italic.ttf',
    )
    expect(faceOfKey({ family: 'ABeeZee', weight: 700, style: 'normal' }, abeezee)).toBeNull()
    expect(faceOfKey({ family: 'Bebas Neue', weight: 400, style: 'italic' }, facesOf('Bebas Neue'))).toBeNull()
  })

  it('computes inkBox across thresholds, sub-regions, single pixels, and empty inputs', () => {
    const width = 12
    const height = 9
    const data = new Float32Array(width * height)
    let seed = 5
    for (let i = 0; i < data.length; i++) {
      seed = (Math.imul(seed, 1103515245) + 12345) >>> 0
      data[i] = seed >>> 30 === 0 ? ((seed >>> 8) & 255) / 255 : 0
    }
    const ink: Ink = { width, height, data }
    const brute = (threshold: number, within: Box): Box | null => {
      const pts: { x: number; y: number }[] = []
      for (let y = within.y; y < within.y + within.h; y++)
        for (let x = within.x; x < within.x + within.w; x++)
          if ((ink.data[y * ink.width + x] ?? 0) > threshold) pts.push({ x, y })
      if (!pts.length) return null
      const x = Math.min(...pts.map((p) => p.x))
      const y = Math.min(...pts.map((p) => p.y))
      return { x, y, w: Math.max(...pts.map((p) => p.x)) - x + 1, h: Math.max(...pts.map((p) => p.y)) - y + 1 }
    }

    const whole = { x: 0, y: 0, w: width, h: height }
    for (const threshold of [0, 0.25, 0.9]) expect(inkBox(ink, threshold)).toEqual(brute(threshold, whole))
    for (const within of [
      { x: 3, y: 2, w: 6, h: 5 },
      { x: 7, y: 0, w: 1, h: 9 },
    ])
      expect(inkBox(ink, 0.25, within)).toEqual(brute(0.25, within))

    expect(inkBox(ink, 1)).toBeNull()
    expect(inkBox({ width: 4, height: 3, data: new Float32Array(12) }, 0)).toBeNull()
    expect(inkBox(ink, 0, { x: 2, y: 2, w: 0, h: 4 })).toBeNull()

    const single = new Float32Array(20)
    single[13] = 1
    expect(inkBox({ width: 5, height: 4, data: single })).toEqual({ x: 3, y: 2, w: 1, h: 1 })
  })
})

describe('readPiece', () => {
  it('reads tilted outlined text on flat and cut-out backgrounds deterministically, and plain end-aligned text', () => {
    for (const background of ['#E8F1F8' as const, null]) {
      const pixels = drawText(ck, { ...OUTLINED, background })
      const reading = readPiece({ pixels, words: OUTLINED.words })
      if (background) expect(digest(readPiece({ pixels, words: OUTLINED.words }))).toEqual(digest(reading))
      const { whole, work, scale } = reading
      expect(scale).toBe(1)
      expect(work).toBe(whole)
      expect(Math.abs(whole.angle - 5)).toBeLessThanOrEqual(0.5)
      expect(whole.lines).toHaveLength(2)
      expect(whole.align).toBe('center')
      expect(deltaE(whole.fill ?? [0, 0, 0], [0xf4, 0xc4, 0x30])).toBeLessThanOrEqual(2)
      expect(whole.outline).not.toBeNull()
      expect(deltaE(whole.outline?.colour ?? [0, 0, 0], [0x1b, 0x14, 0x64])).toBeLessThanOrEqual(10)
      if (background) expect(deltaE(whole.background, [0xe8, 0xf1, 0xf8])).toBeLessThanOrEqual(1)
    }

    const words = 'Fresh coffee\nevery morning\nfrom 7 am'
    const plain = drawText(ck, {
      words,
      family: 'Noto Sans',
      weight: 400,
      size: 48,
      colour: '#2B2B2B',
      background: '#FFFFFF',
      align: 'end',
    })
    const { whole } = readPiece({ pixels: plain, words, angle: 0 })
    expect(whole.angle).toBe(0)
    expect(whole.lines).toHaveLength(3)
    expect(whole.align).toBe('end')
    expect(whole.outline).toBeNull()
    expect(deltaE(whole.fill ?? [0, 0, 0], [0x2b, 0x2b, 0x2b])).toBeLessThanOrEqual(2)
  })

  it('reads hollow text (flat & tilted cut-out) as filled outline with null fill, and framed thin text as filled', () => {
    for (const [background, rotation] of [
      ['#1E3A8A' as const, 0],
      [null, 5],
    ] as const) {
      const pixels = drawText(ck, { ...HOLLOW, background, rotation })
      const { whole } = readPiece({ pixels, words: HOLLOW.words })
      expect(Math.abs(whole.angle - rotation)).toBeLessThanOrEqual(0.5)
      expect(whole.fill).toBeNull()
      expect(Math.abs((whole.outline?.width ?? 0) - 4)).toBeLessThanOrEqual(1)
      expect(deltaE(whole.outline?.colour ?? [0, 0, 0], [0xff, 0xff, 0xff])).toBeLessThanOrEqual(2)
      expect(inkSum(whole.level)).toBeGreaterThan(2 * inkSum(whole.ink))
      expect(whole.lines).toHaveLength(1)
    }

    const words = 'Day'
    const framed = drawText(ck, {
      words,
      family: 'Noto Sans',
      weight: 400,
      size: 48,
      colour: '#2B2B2B',
      background: '#FFFFFF',
    })
    const { width, height } = framed
    for (let y = 3; y < height - 3; y++)
      for (let x = 3; x < width - 3; x++)
        if (x < 5 || y < 5 || x >= width - 5 || y >= height - 5)
          framed.pixels.fill(0x2b, (y * width + x) * 4, (y * width + x) * 4 + 3)
    expect(readPiece({ pixels: framed, words }).whole.fill).not.toBeNull()
  })

  it('downscales lines over 160 px (plain and hollow) while scaling outline width proportionally', () => {
    const words = 'Big'
    const bigPlain = drawText(ck, {
      words,
      family: 'Noto Sans',
      weight: 700,
      size: 400,
      colour: '#C62828',
      background: null,
    })
    const plainRead = readPiece({ pixels: bigPlain, words })
    expect(plainRead.scale).toBeLessThan(0.95)
    expect(plainRead.whole.box.h).toBeGreaterThan(WORK_LINE_HEIGHT / 0.95)
    expect(plainRead.work.box.h).toBeGreaterThanOrEqual(WORK_LINE_HEIGHT - 2)
    expect(plainRead.work.box.h).toBeLessThanOrEqual(WORK_LINE_HEIGHT + 2)
    expect(deltaE(plainRead.work.fill ?? [0, 0, 0], [0xc6, 0x28, 0x28])).toBeLessThanOrEqual(2)

    const bigHollow = drawText(ck, {
      ...HOLLOW,
      words,
      size: 400,
      outline: { width: 12, color: '#FFFFFF' },
      background: null,
    })
    const hollowRead = readPiece({ pixels: bigHollow, words })
    expect(hollowRead.scale).toBeLessThan(0.95)
    expect(hollowRead.whole.fill).toBeNull()
    expect(hollowRead.work.fill).toBeNull()
    expect(Math.abs((hollowRead.whole.outline?.width ?? 0) - 12)).toBeLessThanOrEqual(1)
    expect(hollowRead.work.outline?.width).toBeCloseTo((hollowRead.whole.outline?.width ?? 0) * hollowRead.scale, 6)
    expect(inkSum(hollowRead.work.level)).toBeGreaterThan(2 * inkSum(hollowRead.work.ink))
  })

  it('detects curved text (arc, circle, wave) and classifies straight text across scripts as straight', () => {
    const curvedCases = [
      [{ shape: 'arcUp', amount: 60 }, ['arc', 'wave']],
      [{ shape: 'circle', amount: 40 }, ['circle']],
      [{ shape: 'wave', amount: 60 }, ['arc', 'wave']],
    ] as const
    for (const [curve, kinds] of curvedCases) {
      const words = 'Big Summer Sale'
      const pixels = drawText(ck, { ...CURVED, words, curve, background: '#FFFFFF' })
      expect(kinds).toContain(readPiece({ pixels, words }).work.curve?.fired)
    }

    for (const words of ['Big Summer Sale', 'Big Summer Sale\nToday', 'Big']) {
      const pixels = drawText(ck, { ...CURVED, words, align: 'center', background: '#FFFFFF' })
      expect(readPiece({ pixels, words }).work.curve?.fired).toBeNull()
    }

    const pieces = lightPieces(ck, lightFonts())
    for (const id of ['latin-plain', 'arabic-plain', 'devanagari-plain']) {
      const piece = pieces.find((p) => p.id === id)
      if (!piece) throw new Error(`missing piece ${id}`)
      expect(readPiece({ pixels: piece.pixels, words: piece.words }).work.curve?.fired).toBeNull()
    }
  })
})
