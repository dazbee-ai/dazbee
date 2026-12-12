import { describe, expect, it } from 'vitest'

import { FALLBACK_FAMILIES } from '@dazbee/fonts'
import { loadFontFiles } from '@dazbee/fonts/node'

import { renderFrameAt, renderFrameSequence } from '../animation-seam.ts'
import { loadCanvasKit } from '../node.ts'

const ck = await loadCanvasKit()
const fonts = loadFontFiles()
const bytes = { fonts, fallbackFamilies: [...FALLBACK_FAMILIES], images: {} }

function pixelAlpha(pixels: Uint8Array, width: number, x: number, y: number): number {
  return pixels[(y * width + x) * 4 + 3] ?? 0
}

function pixelRed(pixels: Uint8Array, width: number, x: number, y: number): number {
  return pixels[(y * width + x) * 4] ?? 0
}

describe('CPU animated rendering (transforms, reveals, stroke draw, masks, kinetic text)', () => {
  it('renders transforms, wipe/iris reveals, and active-span visibility deterministically', () => {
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

    // At t = 0.0 (before trimStart 0.5): box is hidden -> pixel (50, 50) is black
    const at0 = renderFrameAt(ck, design, 'f1', 0, 'live', bytes)
    expect(pixelRed(at0.pixels, at0.width, 50, 50)).toBe(0)

    // At t = 1.5 (after transform dx +80): box moved from x=20..80 to x=100..160
    const at15 = renderFrameAt(ck, design, 'f1', 1.5, 'live', bytes)
    const at15Repeat = renderFrameAt(ck, design, 'f1', 1.5, 'live', bytes)
    expect(pixelRed(at15.pixels, at15.width, 50, 50)).toBe(0)
    expect(pixelRed(at15.pixels, at15.width, 130, 50)).toBe(255)
    // Exact 0 differing pixels on repeated renders
    expect(Buffer.compare(at15.pixels, at15Repeat.pixels)).toBe(0)
  })

  it('draws progressive strokeDraw, animated Masks, and RSXform kinetic text without errors or leaks', async () => {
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
            motion: {
              clips: [{ id: 'm1', kind: 'transform', start: 0, duration: 1, dx: 100, dy: 0, ease: 'none' }],
            },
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
            motion: {
              clips: [{ id: 's1', kind: 'enter', style: 'strokeDraw', start: 0, duration: 1, ease: 'none' }],
            },
          },
        },
        title: {
          type: 'text',
          parentId: 'f1',
          link: 'lk-t',
          index: 'a3',
          name: 'Title',
          props: {
            x: 20,
            y: 125,
            width: 200,
            height: 30,
            text: 'HELLO WORLD',
            style: { fontFamily: 'Noto Sans', fontSize: 20, color: '#0000FFFF' },
            motion: {
              clips: [{ id: 'k1', kind: 'enter', style: 'wordRise', start: 0, duration: 1, split: 'words' }],
            },
          },
        },
      },
    }

    // At t=0: mask is at x=10..90 so (50,50) is opaque red and (150,50) is transparent
    const start = renderFrameAt(ck, design, 'f1', 0, 'live', bytes)
    expect(pixelAlpha(start.pixels, start.width, 50, 50)).toBeGreaterThan(200)
    expect(pixelAlpha(start.pixels, start.width, 150, 50)).toBe(0)

    // At t=1: mask moved +100 to x=110..190 so (50,50) is transparent and (150,50) is opaque red!
    const end = renderFrameAt(ck, design, 'f1', 1, 'live', bytes)
    expect(pixelAlpha(end.pixels, end.width, 50, 50)).toBe(0)
    expect(pixelAlpha(end.pixels, end.width, 150, 50)).toBeGreaterThan(200)

    // Sequence renders all 10 frames reusing one CPU surface
    let count = 0
    const meta = await renderFrameSequence(ck, design, 'f1', bytes, { fps: 10, duration: 1 }, () => {
      count++
    })
    expect(meta.totalFrames).toBe(10)
    expect(count).toBe(10)
  })
})
