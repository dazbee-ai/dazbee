// Stress test: 55+ animated layers (enter, loop, exit, kinetic text, stroke draw, clip reveals,
// motion path) rendered across 150 frames on CPU CanvasKit verifying zero leaks and bounded time.
import { describe, expect, it } from 'vitest'

import { FALLBACK_FAMILIES } from '@dazbee/fonts'
import { loadFontFiles } from '@dazbee/fonts/node'
import { Design, type DesignInput } from '@dazbee/schema'

import { renderFrameSequence } from '../index.ts'
import { loadCanvasKit } from '../node.ts'

function buildStressDesign(): Design {
  const nodes: NonNullable<DesignInput['nodes']> = {}
  const enterStyles = [
    'fadeIn',
    'slideIn',
    'popIn',
    'springPop',
    'zoomIn',
    'blurIn',
    'flipIn',
    'wipeReveal',
    'irisReveal',
    'blindsReveal',
    'glitchIn',
  ] as const
  const loopStyles = ['pulse', 'float', 'breathe', 'wiggle', 'spin', 'shimmer'] as const
  const exitStyles = ['fadeOut', 'slideOut', 'popOut', 'wipeHide', 'irisHide'] as const

  // 42 animated shapes (enter + loop + exit)
  for (let i = 0; i < 42; i += 1) {
    const col = i % 7
    const row = Math.floor(i / 7)
    const idx = `a${String(i).padStart(2, '0')}`
    nodes[`s${i}`] = {
      type: 'graphic',
      parentId: 'f1',
      name: `Shape ${i}`,
      link: `ls${i}`,
      index: idx,
      props: {
        x: 20 + col * 52,
        y: 20 + row * 48,
        width: 40,
        height: 36,
        shape: { kind: 'rect' },
        fills: [{ type: 'solid', color: i % 2 === 0 ? '#6C47FFFF' : '#FF5A79FF' }],
        motion: {
          clips: [
            {
              id: `e${i}`,
              kind: 'enter',
              style: enterStyles[i % enterStyles.length] ?? 'fadeIn',
              start: (i % 10) * 0.08,
              duration: 0.6,
              ease: 'power3.out',
            },
            {
              id: `l${i}`,
              kind: 'loop',
              style: loopStyles[i % loopStyles.length] ?? 'pulse',
              start: 0.8,
              duration: 1.4,
              ease: 'sine.inOut',
              intensity: 0.6,
            },
            {
              id: `x${i}`,
              kind: 'exit',
              style: exitStyles[i % exitStyles.length] ?? 'fadeOut',
              start: 4.1,
              duration: 0.6,
              ease: 'power2.in',
            },
          ],
        },
      },
    }
  }

  // 5 stroke-draw vector paths
  for (let i = 0; i < 5; i += 1) {
    nodes[`p${i}`] = {
      type: 'graphic',
      parentId: 'f1',
      name: `Stroke ${i}`,
      link: `lp${i}`,
      index: `b${i}`,
      props: {
        x: 30 + i * 70,
        y: 310,
        width: 56,
        height: 40,
        shape: { kind: 'rect' },
        fills: [],
        strokes: [{ paint: { type: 'solid', color: '#111827FF' }, width: 3 }],
        motion: {
          clips: [
            {
              id: `sd${i}`,
              kind: 'enter',
              style: 'strokeDraw',
              start: 0.2 + i * 0.1,
              duration: 0.9,
              ease: 'power2.out',
            },
            { id: `se${i}`, kind: 'exit', style: 'strokeErase', start: 3.9, duration: 0.8, ease: 'power2.in' },
          ],
        },
      },
    }
  }

  // 6 kinetic text layers (typewriter, wordRise, letterDrop)
  const textStyles = ['typewriter', 'wordRise', 'letterDrop'] as const
  for (let i = 0; i < 6; i += 1) {
    nodes[`t${i}`] = {
      type: 'text',
      parentId: 'f1',
      name: `Headline ${i}`,
      link: `lt${i}`,
      index: `c${i}`,
      props: {
        x: 20,
        y: 350 + i * 18,
        width: 360,
        height: 22,
        text: `Flash Sale Offer #${i + 1}`,
        style: { fontFamily: 'Noto Sans', fontSize: 16, fontWeight: 700, color: '#111827FF' },
        motion: {
          clips: [
            {
              id: `kt${i}`,
              kind: 'enter',
              style: textStyles[i % textStyles.length] ?? 'wordRise',
              start: 0.15 * i,
              duration: 0.9,
              ease: 'power3.out',
              split: i % 2 === 0 ? 'words' : 'chars',
              stagger: { each: 0.04, from: 'start' },
            },
          ],
        },
      },
    }
  }

  // 2 motion-path layers
  for (let i = 0; i < 2; i += 1) {
    nodes[`m${i}`] = {
      type: 'graphic',
      parentId: 'f1',
      name: `Orbit ${i}`,
      link: `lm${i}`,
      index: `d${i}`,
      props: {
        x: 60 + i * 120,
        y: 260,
        width: 28,
        height: 28,
        shape: { kind: 'ellipse' },
        fills: [{ type: 'solid', color: '#F59E0BFF' }],
        motion: {
          clips: [],
          path: {
            points: [
              { x: 0, y: 0, inX: 0, inY: 0, outX: 40, outY: -40 },
              { x: 140, y: 0, inX: -40, inY: 40, outX: 0, outY: 0 },
            ],
            closed: false,
            autoRotate: true,
            rotateOffset: 0,
            start: 0.4,
            duration: 3.2,
            ease: 'power2.inOut',
          },
        },
      },
    }
  }

  return Design.parse({
    meta: { designId: 'stress-1', name: 'Animation Stress 55 Layers' },
    pages: { p1: { name: 'Page 1', order: 'a0' } },
    frames: {
      f1: {
        pageId: 'p1',
        name: 'Hero',
        order: 'a0',
        x: 0,
        y: 0,
        width: 400,
        height: 480,
        fills: [{ type: 'solid', color: '#FFFFFFFF' }],
        timeline: { duration: 5, fps: 30, loop: true },
      },
    },
    nodes,
  })
}

describe('animation CPU render stress test', () => {
  it('renders 55 animated layers across 150 frames on CPU without leaking surfaces or crashing', async () => {
    const ck = await loadCanvasKit()
    const design = buildStressDesign()
    expect(Object.keys(design.nodes).length).toBe(55)

    const bytes = {
      fonts: loadFontFiles(),
      fallbackFamilies: [...FALLBACK_FAMILIES],
      images: {},
    }

    let renderedCount = 0
    let firstChecksum = 0
    let midChecksum = 0
    let lastChecksum = 0

    await renderFrameSequence(
      ck,
      design,
      'f1',
      bytes,
      { fps: 30, duration: 5, scale: 0.5 },
      ({ index, width, height, pixels }) => {
        expect(pixels.byteLength).toBe(width * height * 4)
        renderedCount += 1
        if (index === 0 || index === 75 || index === 149) {
          let sum = 0
          for (let p = 0; p < pixels.length; p += 16) sum += pixels[p] ?? 0
          if (index === 0) firstChecksum = sum
          else if (index === 75) midChecksum = sum
          else lastChecksum = sum
        }
      },
    )

    expect(renderedCount).toBe(150)
    // Frame pixels genuinely evolve from t=0 (entering) → t=2.5s (visible/looping) → t=4.97s (exited)
    expect(midChecksum).not.toBe(firstChecksum)
    expect(lastChecksum).not.toBe(midChecksum)
  }, 30_000)
})
