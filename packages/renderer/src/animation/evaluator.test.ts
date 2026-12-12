import { describe, expect, it } from 'vitest'

import { parseDesign } from '@dazbee/schema'

import { render } from '../scene.ts'
import { evaluateClipPreview, evaluateFrame, isActiveAt, settledTimeOf } from './evaluator.ts'

function animatedScene() {
  const parsed = parseDesign({
    meta: { designId: 'd1', name: 'Eval Test' },
    pages: { p1: { name: 'Page 1', order: 'a0' } },
    frames: {
      f1: {
        pageId: 'p1',
        name: 'Square',
        width: 1000,
        height: 1000,
        x: 0,
        y: 0,
        fills: [{ type: 'solid', color: '#FFFFFFFF' }],
        order: 'a0',
        timeline: { duration: 10, fps: 30, loop: true },
      },
    },
    nodes: {
      scene1: {
        type: 'graphic',
        parentId: 'f1',
        link: 'lk1',
        index: 'a0',
        name: 'Scene 1 Hero',
        props: {
          x: 200,
          y: 200,
          width: 300,
          height: 300,
          shape: { kind: 'rect' },
          fills: [{ type: 'solid', color: '#FF0000FF' }],
          motion: {
            trimStart: 0,
            trimEnd: 5,
            clips: [
              {
                id: 's1',
                kind: 'enter',
                style: 'slideIn',
                start: 0,
                duration: 1,
                direction: 'left',
                distancePct: 10,
                ease: 'none',
              },
              {
                id: 's2',
                kind: 'enter',
                style: 'slideIn',
                start: 0,
                duration: 1,
                direction: 'up',
                distancePct: 20,
                ease: 'none',
              },
              { id: 't1', kind: 'transform', start: 2, duration: 1, dx: 120, dy: -40, ease: 'none', holdAfter: true },
              {
                id: 't2',
                kind: 'transform',
                start: 3,
                duration: 1,
                dx: 80,
                rotation: 30,
                ease: 'none',
                holdAfter: true,
              },
            ],
          },
        },
      },
      scene2: {
        type: 'graphic',
        parentId: 'f1',
        link: 'lk2',
        index: 'a1',
        name: 'Scene 2 Offer',
        props: {
          x: 100,
          y: 100,
          width: 200,
          height: 200,
          shape: { kind: 'rect' },
          fills: [{ type: 'solid', color: '#0000FFFF' }],
          motion: {
            trimStart: 5,
            trimEnd: 10,
            clips: [{ id: 'pop', kind: 'enter', style: 'popIn', start: 5, duration: 0.5 }],
          },
        },
      },
    },
  })
  if (!parsed.success) throw new Error(parsed.errors.join('\n'))
  const scene = render(parsed.design, 'f1')
  return { design: parsed.design, scene, timeline: parsed.design.frames['f1']?.timeline }
}

describe('evaluateFrame', () => {
  it('enforces active spans in both edit and live modes, and settles enter/loop/exit only in edit mode', () => {
    const { scene, timeline } = animatedScene()

    // At t = 0.00s in EDIT mode: scene1 is settled (no slide offset!), scene2 is hidden (outside [5, 10])
    const editAt0 = evaluateFrame(scene, timeline, 0, 'edit')
    expect(editAt0.get('scene1')).toBeUndefined() // settled to identity!
    expect(editAt0.get('scene2')?.visible).toBe(false)

    // At t = 0.50s in LIVE mode: Slide Left (10% = +100px) + Slide Up (20% = +200px) stack diagonally!
    const liveAtHalf = evaluateFrame(scene, timeline, 0.5, 'live')
    const p = liveAtHalf.get('scene1')
    expect(p?.visible).toBe(true)
    expect(p?.dx).toBeCloseTo(50, 4)
    expect(p?.dy).toBeCloseTo(100, 4)

    // At t = 3.5s: EDIT mode settles transform & path to resting identity while LIVE evaluates Transform 1 + Transform 2
    const editAt35 = evaluateFrame(scene, timeline, 3.5, 'edit')
    const liveAt35 = evaluateFrame(scene, timeline, 3.5, 'live')
    expect(editAt35.get('scene1')).toBeUndefined()
    expect(liveAt35.get('scene1')?.dx).toBeCloseTo(160, 4)
    expect(liveAt35.get('scene1')?.dy).toBeCloseTo(-40, 4)
    expect(liveAt35.get('scene1')?.rotation).toBeCloseTo(15, 4)
  })

  it('is 100% pure and idempotent under random-access scrubbing', () => {
    const { scene, timeline } = animatedScene()
    const a = evaluateFrame(scene, timeline, 0.35, 'live')
    evaluateFrame(scene, timeline, 8.2, 'live')
    evaluateFrame(scene, timeline, 0, 'edit')
    const b = evaluateFrame(scene, timeline, 0.35, 'live')
    expect(b).toEqual(a)
  })
})

describe('evaluateClipPreview, isActiveAt, and settledTimeOf', () => {
  it('evaluates hover previews without mutating design and computes auto-jump settled times', () => {
    const { scene } = animatedScene()
    const hero = scene.layers[0]
    expect(hero).toBeDefined()
    if (!hero) return
    const preview = evaluateClipPreview(
      hero,
      { id: 'prev', kind: 'enter', style: 'fadeIn', start: 4, duration: 1, ease: 'none', holdBefore: true },
      { width: 1000, height: 1000 },
      0.5,
    )
    expect(preview.opacity).toBeCloseTo(0.5, 4)
    // Single-shot preview settles cleanly past duration instead of wrapping back to 0 in an infinite loop
    const settledPreview = evaluateClipPreview(
      hero,
      { id: 'prev', kind: 'enter', style: 'fadeIn', start: 4, duration: 1, ease: 'none', holdBefore: true },
      { width: 1000, height: 1000 },
      2.2,
    )
    expect(settledPreview.opacity).toBeCloseTo(1, 4)

    const offer = scene.layers[1]
    expect(offer).toBeDefined()
    if (!offer) return
    expect(isActiveAt(offer.props.motion, 0, 10)).toBe(false)
    expect(isActiveAt(offer.props.motion, 5.5, 10)).toBe(true)
    expect(settledTimeOf(offer.props.motion, 10)).toBeCloseTo(5.5, 4)
    // Shortening frameDuration below trimStart clamps settledTimeOf cleanly to [0, frameDuration]
    expect(settledTimeOf(offer.props.motion, 2)).toBeCloseTo(2, 4)
  })

  it('invalidates TextSplitCache when a text layer string changes', () => {
    const cache = new Map()
    const makeTextScene = (text: string) => {
      const parsed = parseDesign({
        meta: { designId: 'd-txt', name: 'Text Split Test' },
        pages: { p1: { name: 'Page 1', order: 'a0' } },
        frames: { f1: { pageId: 'p1', name: 'F1', width: 800, height: 400, x: 0, y: 0, fills: [], order: 'a0' } },
        nodes: {
          t1: {
            type: 'text',
            parentId: 'f1',
            link: 'lk1',
            index: 'a0',
            name: 'Title',
            props: {
              x: 0,
              y: 0,
              width: 600,
              height: 100,
              text,
              style: { fontFamily: 'Noto Sans', fontSize: 48, color: '#000000FF' },
              motion: {
                clips: [{ id: 'c1', kind: 'enter', style: 'typewriter', start: 0, duration: 1 }],
              },
            },
          },
        },
      })
      if (!parsed.success) throw new Error(parsed.errors.join('\n'))
      return render(parsed.design, 'f1')
    }
    const poseA = evaluateFrame(makeTextScene('Hi'), undefined, 0.2, 'live', cache)
    expect(poseA.get('t1')?.glyphRanges).toHaveLength(2)
    const poseB = evaluateFrame(makeTextScene('Hello World'), undefined, 0.2, 'live', cache)
    expect(poseB.get('t1')?.glyphRanges).toHaveLength(10)
  })
})
