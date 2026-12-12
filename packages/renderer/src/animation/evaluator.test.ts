import { describe, expect, it } from 'vitest'

import { type EnterClip, type LoopClip, parseDesign } from '@dazbee/schema'

import { render } from '../scene.ts'
import { evaluateClipPreview, evaluateFrame, isActiveAt, settledTimeOf } from './evaluator.ts'
import { evalEnterStyle } from './presets.ts'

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

  it('clamps scale >= 0 at intensity=3 and back overshoot, and scales dropIn by intensity', () => {
    const frameSize = { width: 1000, height: 1000 }
    for (const style of ['popIn', 'springPop', 'elasticPop', 'bounceIn'] as const) {
      const clip: EnterClip = {
        id: `c-${style}`,
        kind: 'enter',
        style,
        start: 0,
        duration: 1,
        intensity: 3,
        ease: 'back.in',
        holdBefore: true,
      }
      // At rawP = 0 (inv = 1) and undershoot easedP = -0.3 (inv = 1.3), scale must never go negative.
      for (const easedP of [0, -0.3]) {
        const delta = evalEnterStyle(easedP, 0, clip, frameSize)
        expect(delta.scaleX).toBeGreaterThanOrEqual(0)
        expect(delta.scaleY).toBeGreaterThanOrEqual(0)
      }
    }

    // dropIn must scale its travel distance by intensity.
    const drop1 = evalEnterStyle(
      0,
      0,
      { id: 'd1', kind: 'enter', style: 'dropIn', start: 0, duration: 1, intensity: 1, ease: 'none', holdBefore: true },
      frameSize,
    )
    const drop2 = evalEnterStyle(
      0,
      0,
      { id: 'd2', kind: 'enter', style: 'dropIn', start: 0, duration: 1, intensity: 2, ease: 'none', holdBefore: true },
      frameSize,
    )
    expect(drop2.dy).toBeCloseTo((drop1.dy ?? 0) * 2, 4)

    // TransformClip scaling toward 0 with back.out overshoot must clamp scale >= 0.
    const parsed = parseDesign({
      meta: { designId: 'd-tr', name: 'Transform Clamp' },
      pages: { p1: { name: 'P', order: 'a0' } },
      frames: { f1: { pageId: 'p1', name: 'F', width: 400, height: 400, x: 0, y: 0, fills: [], order: 'a0' } },
      nodes: {
        box: {
          type: 'graphic',
          parentId: 'f1',
          link: 'lk',
          index: 'a0',
          name: 'Box',
          props: {
            x: 0,
            y: 0,
            width: 100,
            height: 100,
            shape: { kind: 'rect' },
            fills: [{ type: 'solid', color: '#FF0000FF' }],
            motion: {
              clips: [{ id: 'tr', kind: 'transform', start: 0, duration: 1, scaleX: 0, scaleY: 0, ease: 'back.out' }],
            },
          },
        },
      },
    })
    if (!parsed.success) throw new Error(parsed.errors.join('\n'))
    const scene = render(parsed.design, 'f1')
    for (let i = 0; i <= 20; i++) {
      const p = evaluateFrame(scene, undefined, i / 20, 'live').get('box')
      if (p) {
        expect(p.scaleX).toBeGreaterThanOrEqual(0)
        expect(p.scaleY).toBeGreaterThanOrEqual(0)
      }
    }
  })

  it('guards NaN timeSec and zero-duration loop clips without producing NaN poses', () => {
    const { scene, timeline } = animatedScene()
    const nanPose = evaluateFrame(scene, timeline, Number.NaN, 'live')
    const p = nanPose.get('scene1')
    expect(p).toBeDefined()
    expect(Number.isFinite(p?.dx ?? 0)).toBe(true)
    expect(isActiveAt(scene.layers[0]?.props.motion, Number.NaN, 10)).toBe(false)

    const zeroLoop: LoopClip = { id: 'l0', kind: 'loop', style: 'pulse', start: 0, duration: 0, ease: 'none' }
    const hero = scene.layers[0]
    if (!hero || hero.type !== 'graphic') throw new Error('expected graphic hero layer')
    const withZeroLoop = {
      ...scene,
      layers: [
        {
          ...hero,
          props: { ...hero.props, motion: { clips: [zeroLoop] } },
        },
      ],
    }
    const loopPose = evaluateFrame(withZeroLoop, timeline, 0.5, 'live').get('scene1')
    expect(loopPose).toBeUndefined()
  })

  it('finishes short kinetic clips on time and composes stacked mixed-split kinetic clips without wiping deltas', () => {
    const makeKineticScene = (clips: unknown[]) => {
      const parsed = parseDesign({
        meta: { designId: 'd-kin', name: 'Kinetic' },
        pages: { p1: { name: 'P', order: 'a0' } },
        frames: { f1: { pageId: 'p1', name: 'F', width: 800, height: 400, x: 0, y: 0, fills: [], order: 'a0' } },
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
              text: 'HELLO WORLD',
              style: { fontFamily: 'Noto Sans', fontSize: 48, color: '#000000FF' },
              motion: { clips },
            },
          },
        },
      })
      if (!parsed.success) throw new Error(parsed.errors.join('\n'))
      return render(parsed.design, 'f1')
    }

    // Short kinetic clip (duration 0.08s < 0.133s) with 10 chars: last char must finish smoothly at 0.08s.
    const shortScene = makeKineticScene([
      { id: 'short', kind: 'enter', style: 'letterDrop', start: 0, duration: 0.08, split: 'chars', ease: 'none' },
    ])
    const nearEnd = evaluateFrame(shortScene, undefined, 0.0799, 'live').get('t1')
    const lastGlyph = nearEnd?.glyphPoses?.[nearEnd.glyphPoses.length - 1]
    expect(lastGlyph).toBeDefined()
    expect(lastGlyph?.opacity).toBeGreaterThan(0.95)
    expect(Math.abs(lastGlyph?.dy ?? 999)).toBeLessThan(1)

    // Stacking mixed-split kinetic clips (words + chars) must preserve both deltas identically in either order.
    const wordClip = {
      id: 'w1',
      kind: 'enter',
      style: 'wordRise',
      start: 0,
      duration: 1,
      split: 'words',
      ease: 'none',
    }
    const charClip = {
      id: 'c1',
      kind: 'enter',
      style: 'letterDrop',
      start: 0,
      duration: 1,
      split: 'chars',
      ease: 'none',
    }
    const wordsThenChars = evaluateFrame(makeKineticScene([wordClip, charClip]), undefined, 0.25, 'live').get('t1')
    const charsThenWords = evaluateFrame(makeKineticScene([charClip, wordClip]), undefined, 0.25, 'live').get('t1')
    const charsOnly = evaluateFrame(makeKineticScene([charClip]), undefined, 0.25, 'live').get('t1')

    expect(wordsThenChars?.glyphUnit).toBe('chars')
    expect(charsThenWords?.glyphUnit).toBe('chars')
    expect(wordsThenChars?.glyphPoses).toHaveLength(10)
    // WordRise delta (positive dy) must be composed with LetterDrop delta (negative dy), not wiped!
    expect(wordsThenChars?.glyphPoses?.[0]?.dy).not.toBeCloseTo(charsOnly?.glyphPoses?.[0]?.dy ?? 0, 2)
    // Order-independent composition.
    for (let i = 0; i < 10; i++) {
      expect(wordsThenChars?.glyphPoses?.[i]?.dy).toBeCloseTo(charsThenWords?.glyphPoses?.[i]?.dy ?? 0, 5)
      expect(wordsThenChars?.glyphPoses?.[i]?.opacity).toBeCloseTo(charsThenWords?.glyphPoses?.[i]?.opacity ?? 0, 5)
    }
  })
})
