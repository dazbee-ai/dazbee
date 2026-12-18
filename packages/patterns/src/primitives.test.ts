import { describe, expect, it } from 'vitest'

import { EMPTY_BRAND_KIT, type TextProps } from '@dazbee/schema'

import { ctaFill } from './button.ts'
import { coverCrop, fitCrop } from './crop.ts'
import { frameRoom } from './frame-shape.ts'
import { contrast, deepColour, deltaE, lchOf, paletteOf } from './palette.ts'
import { inkReads, oneInk, pictureLook } from './picture-look.ts'
import { STYLES } from './styles.ts'
import { lookStyle } from './text-look.ts'
import type { Measure } from './types.ts'

const PALE = paletteOf(
  {
    ...EMPTY_BRAND_KIT,
    colors: [
      { token: 'primary', name: 'Primary', value: '#2E6BFFFF' },
      { token: 'secondary', name: 'Secondary', value: '#EFE6DAFF' },
      { token: 'accent', name: 'Accent', value: '#D9F27AFF' },
      { token: 'background', name: 'Background', value: '#FFFFFFFF' },
      { token: 'text', name: 'Text', value: '#1A1A1AFF' },
    ],
  },
  STYLES.minimal,
)

const PHOTO = {
  assetId: 'photo',
  width: 1920,
  height: 1200,
  look: { subject: { x: 400, y: 530, width: 1160, height: 430 }, inks: [] },
}

function pixels(width: number, height: number, at: (x: number, y: number) => readonly number[]): Uint8Array {
  const rgba = new Uint8Array(width * height * 4)
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) rgba.set(at(x, y), (y * width + x) * 4)
  return rgba
}

const inside = (x: number, y: number, box: { x: number; y: number; width: number; height: number }) =>
  x >= box.x && x < box.x + box.width && y >= box.y && y < box.y + box.height

describe('palette and button primitives', () => {
  it('computes deepColour, deltaE and lchOf accurately', () => {
    const deep = deepColour(PALE)
    expect(
      Math.max(contrast(deep.value, '#FFFFFFFF'), contrast(deep.value, PALE.background.value)),
    ).toBeGreaterThanOrEqual(7)
    expect(deep.ref).toEqual(PALE.text.ref)

    expect(deltaE('#3D5AFEFF', '#3D5AFEFF')).toBe(0)
    expect(deltaE('#FFFFFFFF', '#000000FF')).toBeCloseTo(100, 0)
    expect(deltaE('#3D5AFEFF', '#2E5BFFFF')).toBeLessThan(10)
    expect(deltaE('#3D5AFEFF', '#FFD23FFF')).toBeGreaterThan(60)
    expect(lchOf('#808080FF').chroma).toBeLessThan(1)
    const orange = lchOf('#FF5A36FF')
    expect(orange.hue).toBeGreaterThan(20)
    expect(orange.hue).toBeLessThan(60)
  })

  it('picks a high-contrast ctaFill or falls back to an edged button on low-contrast kits', () => {
    const { fill, edge } = ctaFill(PALE, PALE.background, 'accent')
    expect(fill.value).not.toBe(PALE.background.value)
    expect(contrast(fill.value, PALE.background.value)).toBeGreaterThanOrEqual(3)
    expect(edge).toBeUndefined()

    const grey = { value: '#808080FF' }
    const lowContrast = { ...PALE, primary: grey, secondary: grey, accent: grey, text: { value: '#8A8A8AFF' } }
    expect(ctaFill(lowContrast, { value: '#858585FF' }, 'accent').edge).toBeDefined()
  })
})

describe('crop and text-look primitives', () => {
  it('covers, flags impossible boxes, respects keep-regions, and fits cut-outs by subject', () => {
    const { crop, subject, whole } = coverCrop(PHOTO, { x: 0, y: 0, width: 1080, height: 600 })
    expect(whole).toBe(true)
    expect(crop.x).toBeGreaterThanOrEqual(0)
    expect(crop.y).toBeGreaterThanOrEqual(0)
    expect(crop.x + crop.width).toBeLessThanOrEqual(1920.01)
    expect(crop.y + crop.height).toBeLessThanOrEqual(1200.01)
    expect(subject.x).toBeGreaterThan(0)
    expect(subject.x + subject.width).toBeLessThan(1080)

    expect(coverCrop(PHOTO, { x: 0, y: 0, width: 540, height: 1080 }).whole).toBe(false)

    const kept = coverCrop(PHOTO, { x: 0, y: 0, width: 1080, height: 700 }, { x: 0, y: 200, width: 1080, height: 500 })
    expect(kept.whole).toBe(true)
    expect(kept.subject.y).toBeGreaterThanOrEqual(199)

    const cutOut = { ...PHOTO, look: { ...PHOTO.look, subject: { x: 100, y: 100, width: 1000, height: 400 } } }
    const { box } = fitCrop(cutOut, { x: 0, y: 0, width: 520, height: 520 })
    expect(box.width).toBeCloseTo(520)
    expect(box.height).toBeLessThan(220)
  })

  it('scales negative tracking for brand fonts by character width while keeping style fonts intact', () => {
    const setAt =
      (share: number): Measure =>
      (props: TextProps) => ({ width: props.text.length * props.style.fontSize * share, height: props.style.fontSize })
    const tracking = (share: number, brand: boolean) => {
      const kit = brand
        ? { ...EMPTY_BRAND_KIT, fonts: [{ token: 'heading' as const, name: 'Heading', family: 'Brand Display' }] }
        : EMPTY_BRAND_KIT
      const setting = {
        style: STYLES.minimal,
        palette: paletteOf(kit, STYLES.minimal),
        frame: frameRoom(1080, 1080, 0.09),
        measure: setAt(share),
      }
      return lookStyle(setting, STYLES.minimal.headline, 100).letterSpacing.value
    }
    expect(STYLES.minimal.headline.tracking).toBeLessThan(0)
    expect(tracking(0.44, true)).toBe(0)
    expect(tracking(0.56, true)).toBe(STYLES.minimal.headline.tracking)
    const between = tracking(0.5, true)
    expect(between).toBeLessThan(0)
    expect(between).toBeGreaterThan(STYLES.minimal.headline.tracking)
    expect(tracking(0.44, false)).toBe(STYLES.minimal.headline.tracking)
  })
})

describe('pictureLook and inkReads', () => {
  it('reads opaque cut-outs, soft shadow extent, and boxed logos with backdrop', () => {
    const box = { x: 100, y: 60, width: 200, height: 80 }
    const cut = pictureLook(
      pixels(400, 200, (x, y) => (inside(x, y, box) ? [20, 40, 200, 255] : [0, 0, 0, 0])),
      400,
      200,
    )
    expect(cut.backdrop).toBeUndefined()
    expect(cut.subject.x).toBeLessThanOrEqual(100)
    expect(cut.subject.x).toBeGreaterThanOrEqual(96)
    expect(cut.subject.x + cut.subject.width).toBeGreaterThanOrEqual(300)
    expect(cut.subject.y + cut.subject.height).toBeGreaterThanOrEqual(140)
    expect(cut.inks[0]).toEqual({ colour: '#1428C8FF', share: 1 })

    const body = { x: 100, y: 40, width: 200, height: 80 }
    const shadow = { x: 90, y: 120, width: 220, height: 30 }
    const shadowed = pictureLook(
      pixels(400, 200, (x, y) =>
        inside(x, y, body) ? [20, 40, 200, 255] : inside(x, y, shadow) ? [0, 0, 0, 40] : [0, 0, 0, 0],
      ),
      400,
      200,
    )
    expect(shadowed.subject.y + shadowed.subject.height).toBeLessThan(140)
    expect(shadowed.extent?.x).toBeLessThanOrEqual(90)
    expect((shadowed.extent?.y ?? 0) + (shadowed.extent?.height ?? 0)).toBeGreaterThanOrEqual(150)
    expect(shadowed.edge).toBeUndefined()

    const ink = { x: 40, y: 30, width: 120, height: 40 }
    const boxed = pictureLook(
      pixels(200, 100, (x, y) => (inside(x, y, ink) ? [200, 0, 0, 255] : [255, 255, 255, 255])),
      200,
      100,
    )
    expect(boxed.backdrop).toBe('#FFFFFFFF')
    expect(boxed.edge).toBe('#FFFFFFFF')
    expect(boxed.subject.x).toBeLessThanOrEqual(40)
    expect(boxed.subject.width).toBeLessThanOrEqual(124)
    expect(oneInk(boxed)).toBe(true)
  })

  it('detects a photo subject on a shaded backdrop (downsampled) and evaluates inkReads', () => {
    // 384×240 exceeds READ_AT (256), exercising step=2 downsampling without allocating a 9 MB pixel array.
    const shoe = { x: 120, y: 100, width: 160, height: 60 }
    const look = pictureLook(
      pixels(384, 240, (x, y) =>
        inside(x, y, shoe) ? [30, 70, 200, 255] : [250 - y / 5, 230 - y / 4, 210 - y / 3, 255],
      ),
      384,
      240,
    )
    expect(Math.abs(look.subject.x - shoe.x)).toBeLessThan(8)
    expect(Math.abs(look.subject.y - shoe.y)).toBeLessThan(8)
    expect(Math.abs(look.subject.width - shoe.width)).toBeLessThan(12)
    expect(Math.abs(look.subject.height - shoe.height)).toBeLessThan(12)

    const twoInks = {
      subject: { x: 0, y: 0, width: 10, height: 10 },
      inks: [
        { colour: '#FF5A36FF', share: 0.5 },
        { colour: '#14213DFF', share: 0.4 },
      ],
    }
    expect(inkReads(twoInks, '#FFFFFFFF')).toBe(true)
    expect(inkReads(twoInks, '#FAF8F4FF')).toBe(true)
    expect(inkReads(twoInks, '#FF5A36FF')).toBe(false)
    expect(inkReads(twoInks, '#14213DFF')).toBe(false)
  })
})
