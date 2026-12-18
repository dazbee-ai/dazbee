import { beforeAll, describe, expect, it } from 'vitest'

import type { CanvasKit } from '@dazbee/canvaskit'
import { FALLBACK_FAMILIES } from '@dazbee/fonts'
import { loadFontFiles } from '@dazbee/fonts/node'

import { identityPose } from '../animation/pose.ts'
import { renderFrameAt, renderFrameSequence } from '../animation-seam.ts'
import { loadCanvasKit } from '../node.ts'
import type { ResourceBytes } from '../resources.ts'
import { expandedPoseBounds } from './animation-draw.ts'

let ck: CanvasKit
let bytes: ResourceBytes
const noFonts: ResourceBytes = { fonts: [], fallbackFamilies: [], images: {} }

beforeAll(async () => {
  ck = await loadCanvasKit()
  bytes = { fonts: loadFontFiles(), fallbackFamilies: [...FALLBACK_FAMILIES], images: {} }
})

const pixelAlpha = (pixels: Uint8Array, width: number, x: number, y: number) => pixels[(y * width + x) * 4 + 3] ?? 0
const pixelRed = (pixels: Uint8Array, width: number, x: number, y: number) => pixels[(y * width + x) * 4] ?? 0

function solidPng(r: number, g: number, b: number): Uint8Array {
  const surface = ck.MakeSurface(16, 16)
  if (!surface) throw new Error('could not make solid png surface')
  try {
    surface.getCanvas().clear(ck.Color4f(r, g, b, 1))
    surface.flush()
    const img = surface.makeImageSnapshot()
    try {
      const encoded = img.encodeToBytes()
      if (!encoded) throw new Error('could not encode solid png')
      return encoded
    } finally {
      img.delete()
    }
  } finally {
    surface.dispose()
  }
}

describe('CPU animated rendering', () => {
  it('renders transforms and active-span visibility deterministically', () => {
    const design = {
      meta: { designId: 'd-draw', name: 'Draw' },
      pages: { p1: { name: 'P', order: 'a0' } },
      frames: {
        f1: {
          pageId: 'p1',
          name: 'F',
          width: 200,
          height: 100,
          x: 0,
          y: 0,
          fills: [{ type: 'solid', color: '#000000FF' }],
          order: 'a0',
          timeline: { duration: 2, fps: 24, loop: true },
        },
      },
      nodes: {
        box: {
          type: 'graphic',
          parentId: 'f1',
          link: 'lk1',
          index: 'a0',
          name: 'Box',
          props: {
            x: 20,
            y: 20,
            width: 60,
            height: 60,
            shape: { kind: 'rect' },
            fills: [{ type: 'solid', color: '#FF0000FF' }],
            motion: {
              trimStart: 0.5,
              trimEnd: 2,
              clips: [
                { id: 'c1', kind: 'transform', start: 0.5, duration: 1, dx: 80, dy: 0, ease: 'none', holdAfter: true },
              ],
            },
          },
        },
      },
    }

    const at0 = renderFrameAt(ck, design, 'f1', 0, 'live', noFonts)
    expect(pixelRed(at0.pixels, at0.width, 50, 50)).toBe(0)

    const at15 = renderFrameAt(ck, design, 'f1', 1.5, 'live', noFonts)
    const at15Repeat = renderFrameAt(ck, design, 'f1', 1.5, 'live', noFonts)
    expect(pixelRed(at15.pixels, at15.width, 50, 50)).toBe(0)
    expect(pixelRed(at15.pixels, at15.width, 130, 50)).toBe(255)
    expect(Buffer.compare(at15.pixels, at15Repeat.pixels)).toBe(0)
  })

  it('draws progressive strokeDraw, animated masks, motion path, loop/reveal clips, and kinetic text across a CPU sequence', async () => {
    const design = {
      meta: { designId: 'd-rich', name: 'Rich Motion' },
      pages: { p1: { name: 'P', order: 'a0' } },
      frames: {
        f1: {
          pageId: 'p1',
          name: 'F',
          width: 240,
          height: 160,
          x: 0,
          y: 0,
          fills: [],
          order: 'a0',
          timeline: { duration: 1, fps: 24, loop: true },
        },
      },
      nodes: {
        mask: {
          type: 'graphic',
          parentId: 'f1',
          link: 'lk-m',
          index: 'a0',
          name: 'Mask',
          props: {
            x: 10,
            y: 10,
            width: 80,
            height: 80,
            mask: 'alpha',
            shape: { kind: 'ellipse' },
            fills: [{ type: 'solid', color: '#FFFFFFFF' }],
            motion: { clips: [{ id: 'm1', kind: 'transform', start: 0, duration: 1, dx: 100, dy: 0, ease: 'none' }] },
          },
        },
        photo: {
          type: 'graphic',
          parentId: 'f1',
          link: 'lk-p',
          index: 'a1',
          name: 'Fill',
          props: {
            x: 0,
            y: 0,
            width: 240,
            height: 100,
            shape: { kind: 'rect' },
            fills: [{ type: 'solid', color: '#FF0000FF' }],
          },
        },
        line: {
          type: 'graphic',
          parentId: 'f1',
          link: 'lk-l',
          index: 'a2',
          name: 'Path',
          props: {
            x: 20,
            y: 110,
            width: 200,
            height: 10,
            shape: { kind: 'path', d: 'M 0 5 L 200 5' },
            strokes: [{ paint: { type: 'solid', color: '#00FF00FF' }, width: 6 }],
            motion: { clips: [{ id: 's1', kind: 'enter', style: 'strokeDraw', start: 0, duration: 1, ease: 'none' }] },
          },
        },
        orbit: {
          type: 'graphic',
          parentId: 'f1',
          link: 'lk-o',
          index: 'a3',
          name: 'Orbit',
          props: {
            x: 10,
            y: 10,
            width: 20,
            height: 20,
            shape: { kind: 'ellipse' },
            fills: [{ type: 'solid', color: '#F59E0BFF' }],
            motion: {
              clips: [
                { id: 'w1', kind: 'enter', style: 'wipeReveal', start: 0, duration: 0.4, ease: 'power2.out' },
                { id: 'lp1', kind: 'loop', style: 'pulse', start: 0.2, duration: 0.5, ease: 'sine.inOut' },
              ],
              path: {
                points: [
                  { x: 0, y: 0, inX: 0, inY: 0, outX: 40, outY: -20 },
                  { x: 120, y: 0, inX: -40, inY: 20, outX: 0, outY: 0 },
                ],
                closed: false,
                autoRotate: true,
                rotateOffset: 0,
                start: 0,
                duration: 1,
                ease: 'power2.inOut',
              },
            },
          },
        },
        title: {
          type: 'text',
          parentId: 'f1',
          link: 'lk-t',
          index: 'a4',
          name: 'Title',
          props: {
            x: 20,
            y: 125,
            width: 200,
            height: 30,
            text: 'HELLO WORLD',
            style: { fontFamily: 'Noto Sans', fontSize: 20, color: '#0000FFFF' },
            motion: { clips: [{ id: 'k1', kind: 'enter', style: 'wordRise', start: 0, duration: 1, split: 'words' }] },
          },
        },
      },
    }

    const start = renderFrameAt(ck, design, 'f1', 0, 'live', bytes)
    expect(pixelAlpha(start.pixels, start.width, 50, 50)).toBeGreaterThan(200)
    expect(pixelAlpha(start.pixels, start.width, 150, 50)).toBe(0)

    const end = renderFrameAt(ck, design, 'f1', 1, 'live', bytes)
    expect(pixelAlpha(end.pixels, end.width, 50, 50)).toBe(0)
    expect(pixelAlpha(end.pixels, end.width, 150, 50)).toBeGreaterThan(200)

    let count = 0
    const checksums: number[] = []
    const meta = await renderFrameSequence(
      ck,
      design,
      'f1',
      bytes,
      { fps: 10, duration: 1 },
      ({ index, width, height, pixels }) => {
        expect(pixels.byteLength).toBe(width * height * 4)
        count++
        if (index === 0 || index === 5 || index === 9) {
          let sum = 0
          for (let p = 0; p < pixels.length; p += 16) sum += pixels[p] ?? 0
          checksums.push(sum)
        }
      },
    )
    expect(meta.totalFrames).toBe(10)
    expect(count).toBe(10)
    expect(checksums[1]).not.toBe(checksums[0])
    expect(checksums[2]).not.toBe(checksums[1])

    await expect(renderFrameSequence(ck, design, 'f1', bytes, { fps: 0, duration: 1 }, () => {})).rejects.toThrow(
      /invalid fps/i,
    )
  })

  it('renders image-filled kinetic text and hides whitespace underlines over invisible words', () => {
    const greenBytes = { ...bytes, images: { img1: solidPng(0, 1, 0) } }
    const imageTextDesign = {
      meta: { designId: 'd-img-kin', name: 'Image Kinetic' },
      pages: { p1: { name: 'P', order: 'a0' } },
      frames: { f1: { pageId: 'p1', name: 'F', width: 240, height: 80, x: 0, y: 0, fills: [], order: 'a0' } },
      nodes: {
        title: {
          type: 'text',
          parentId: 'f1',
          link: 'lk-img',
          index: 'a0',
          name: 'Image Title',
          props: {
            x: 10,
            y: 10,
            width: 220,
            height: 60,
            text: 'HELLO',
            style: {
              fontFamily: 'Noto Sans',
              fontSize: 40,
              color: '#000000FF',
              image: { type: 'image', assetId: 'img1', fit: 'fill', opacity: 1 },
            },
            motion: {
              clips: [{ id: 'k-img', kind: 'enter', style: 'typewriter', start: 0, duration: 1, split: 'chars' }],
            },
          },
        },
      },
    }
    const mid = renderFrameAt(ck, imageTextDesign, 'f1', 0.5, 'live', greenBytes)
    let greenPixels = 0
    for (let i = 0; i < mid.pixels.length; i += 4)
      if ((mid.pixels[i + 1] ?? 0) > 200 && (mid.pixels[i + 3] ?? 0) > 200) greenPixels++
    expect(greenPixels).toBeGreaterThan(50)

    const underlinedDesign = {
      ...imageTextDesign,
      nodes: {
        title: {
          type: 'text',
          parentId: 'f1',
          link: 'lk-ul',
          index: 'a0',
          name: 'Underlined',
          props: {
            x: 10,
            y: 10,
            width: 220,
            height: 60,
            text: 'HI   THERE',
            style: { fontFamily: 'Noto Sans', fontSize: 32, color: '#FF0000FF', underline: true },
            motion: {
              clips: [
                {
                  id: 'k-ul',
                  kind: 'enter',
                  style: 'wordRise',
                  start: 0.5,
                  duration: 0.5,
                  split: 'words',
                  holdBefore: true,
                },
              ],
            },
          },
        },
      },
    }
    const hidden = renderFrameAt(ck, underlinedDesign, 'f1', 0, 'live', bytes)
    let nonZeroAlpha = 0
    for (let i = 3; i < hidden.pixels.length; i += 4) if ((hidden.pixels[i] ?? 0) > 0) nonZeroAlpha++
    expect(nonZeroAlpha).toBe(0)
  })

  it('clamps extreme skew in expandedPoseBounds and clips evenDimensions padding without bgColor', async () => {
    const bounds = expandedPoseBounds(
      { x: 0, y: 0, width: 100, height: 100 },
      { x: 0, y: 0, width: 100, height: 100 },
      { ...identityPose(), skewX: 90, skewY: -90 },
    )
    expect(Number.isFinite(bounds.width) && bounds.width < 1e5).toBe(true)
    expect(Number.isFinite(bounds.height) && bounds.height < 1e5).toBe(true)

    const oddDesign = {
      meta: { designId: 'd-odd', name: 'Odd' },
      pages: { p1: { name: 'P', order: 'a0' } },
      frames: { f1: { pageId: 'p1', name: 'F', width: 101, height: 101, x: 0, y: 0, fills: [], order: 'a0' } },
      nodes: {
        bleed: {
          type: 'graphic',
          parentId: 'f1',
          link: 'lk-b',
          index: 'a0',
          name: 'Bleed',
          props: {
            x: 0,
            y: 0,
            width: 120,
            height: 120,
            shape: { kind: 'rect' },
            fills: [{ type: 'solid', color: '#FF0000FF' }],
          },
        },
      },
    }
    let padAlpha = -1
    let insideRed = -1
    const meta = await renderFrameSequence(
      ck,
      oddDesign,
      'f1',
      noFonts,
      { fps: 10, duration: 0.1, evenDimensions: true },
      (frame) => {
        insideRed = pixelRed(frame.pixels, frame.width, 50, 50)
        padAlpha = pixelAlpha(frame.pixels, frame.width, 101, 50)
      },
    )
    expect([meta.width, meta.height, insideRed, padAlpha]).toEqual([102, 102, 255, 0])
  })
})
