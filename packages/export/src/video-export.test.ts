import { describe, expect, it } from 'vitest'

import { FALLBACK_FAMILIES } from '@dazbee/fonts'
import { loadFontFiles } from '@dazbee/fonts/node'
import { loadCanvasKit } from '@dazbee/renderer/node'
import { parseDesign } from '@dazbee/schema'

import { exportDesign } from './export.ts'
import { exportAnimatedDesign, exportGif } from './video-export.ts'
import { probeVideoFormats } from './webcodecs.ts'
import { readZip } from './zip.ts'

const ck = await loadCanvasKit()
const fonts = loadFontFiles()
const bytes = { fonts, fallbackFamilies: [...FALLBACK_FAMILIES], images: {} }

function animatedFixture() {
  const parsed = parseDesign({
    meta: { designId: 'd-exp', name: 'Export Motion' },
    pages: { p1: { name: 'Page 1', order: 'a0' } },
    frames: {
      f1: {
        pageId: 'p1',
        name: 'Badge',
        width: 120,
        height: 80,
        x: 0,
        y: 0,
        fills: [],
        order: 'a0',
        timeline: { duration: 0.5, fps: 24, loop: true },
      },
      f2: {
        pageId: 'p1',
        name: 'Badge Alt',
        width: 120,
        height: 80,
        x: 160,
        y: 0,
        fills: [{ type: 'solid', color: '#FFFFFFFF' }],
        order: 'a1',
        timeline: { duration: 0.5, fps: 24, loop: true },
      },
    },
    nodes: {
      dot: {
        type: 'graphic',
        parentId: 'f1',
        link: 'lk1',
        index: 'a0',
        name: 'Dot',
        props: {
          x: 10,
          y: 20,
          width: 40,
          height: 40,
          shape: { kind: 'ellipse' },
          fills: [{ type: 'solid', color: '#FF4422FF' }],
          motion: {
            clips: [{ id: 'c1', kind: 'transform', start: 0, duration: 0.5, dx: 60, ease: 'none' }],
          },
        },
      },
      dot2: {
        type: 'graphic',
        parentId: 'f2',
        link: 'lk1',
        index: 'a0',
        name: 'Dot',
        props: {
          x: 10,
          y: 20,
          width: 40,
          height: 40,
          shape: { kind: 'ellipse' },
          fills: [{ type: 'solid', color: '#2244FFFF' }],
        },
      },
    },
  })
  if (!parsed.success) throw new Error(parsed.errors.join('\n'))
  return parsed.design
}

describe('exportGif and exportAnimatedDesign', () => {
  it('exports a valid transparent GIF89a with frame-by-frame progress', async () => {
    const design = animatedFixture()
    const ticks: [number, number][] = []
    const gifBytes = await exportGif(ck, design, 'f1', bytes, {
      fps: 24,
      duration: 0.5,
      onProgress: (done, total) => ticks.push([done, total]),
    })
    // Valid GIF89a header
    expect(new TextDecoder().decode(gifBytes.slice(0, 6))).toBe('GIF89a')
    // Graphic Control Extension (0x21 0xF9) with transparent flag bit (bit 0) present
    let hasTransparentExt = false
    for (let i = 0; i < gifBytes.length - 4; i++) {
      if (gifBytes[i] === 0x21 && gifBytes[i + 1] === 0xf9 && ((gifBytes[i + 3] ?? 0) & 1) === 1) {
        hasTransparentExt = true
        break
      }
    }
    expect(hasTransparentExt).toBe(true)
    expect(ticks).toHaveLength(12)
    expect(ticks.at(-1)).toEqual([12, 12])
  })

  it('cancels immediately on AbortSignal and zips multi-frame animated exports', async () => {
    const design = animatedFixture()
    const controller = new AbortController()
    await expect(
      exportGif(ck, design, 'f1', bytes, {
        fps: 24,
        duration: 0.5,
        signal: controller.signal,
        onProgress: (done) => {
          if (done >= 3) controller.abort()
        },
      }),
    ).rejects.toThrow(/cancelled/i)

    const zipped = await exportAnimatedDesign(ck, design, { frameIds: ['f1', 'f2'], type: 'gif', duration: 0.5 }, bytes)
    expect(zipped.type).toBe('application/zip')
    const entries = readZip(zipped.bytes)
    expect(entries.map((e) => e.path)).toEqual(['Badge.gif', 'Badge Alt.gif'])
  })

  it('supports static PNG and SVG timestamped snapshots via ExportRequest.at', () => {
    const design = animatedFixture()
    const atStart = exportDesign(ck, design, { frameIds: ['f1'], type: 'png', at: 0, atMode: 'live' }, bytes)
    const atEnd = exportDesign(ck, design, { frameIds: ['f1'], type: 'png', at: 0.5, atMode: 'live' }, bytes)
    const atEndRepeat = exportDesign(ck, design, { frameIds: ['f1'], type: 'png', at: 0.5, atMode: 'live' }, bytes)
    expect(Buffer.compare(atStart.bytes, atEnd.bytes)).not.toBe(0)
    expect(Buffer.compare(atEnd.bytes, atEndRepeat.bytes)).toBe(0)

    const svgSnap = exportDesign(ck, design, { frameIds: ['f1'], type: 'svg', at: 0.25, atMode: 'live' }, bytes)
    expect(svgSnap.type).toBe('image/svg+xml')
    expect(new TextDecoder().decode(svgSnap.bytes)).toContain('<svg')
  })

  it('probes video formats safely in Node and rejects frames exceeding 4K animated ceiling', async () => {
    const caps = await probeVideoFormats()
    expect(caps).toEqual({ mp4: null, webm: null, gif: true, aac: false, opus: false })

    const big = animatedFixture()
    const baseFrame = big.frames['f1']
    expect(baseFrame).toBeDefined()
    if (!baseFrame) return
    const huge = {
      ...big,
      frames: { ...big.frames, f1: { ...baseFrame, width: 3000, height: 3000 } },
    }
    await expect(exportAnimatedDesign(ck, huge, { frameIds: ['f1'], type: 'gif', scale: 1 }, bytes)).rejects.toThrow(
      /max 4K/i,
    )
  })
})
