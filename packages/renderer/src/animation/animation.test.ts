import { describe, expect, it } from 'vitest'

import { type EnterClip, type LoopClip, MotionPath, NamedEase, parseDesign } from '@dazbee/schema'

import { render } from '../scene.ts'
import { cubicBezier, evalEase, evalSpring, sampleEaseCurve, springFromBounce } from './eases.ts'
import { evaluateClipPreview, evaluateFrame, isActiveAt, settledTimeOf } from './evaluator.ts'
import { buildPathLut, samplePath, splitCubicSegment } from './motion-path.ts'
import { evalEnterStyle } from './presets.ts'
import { splitTextUnits, staggerOffsets, unitIndexForOffset } from './stagger.ts'

describe('eases and springs', () => {
  it('evaluates all named eases, steps, seeded rough curves, and guards NaN/invalid inputs', () => {
    for (const name of NamedEase.options) {
      expect(evalEase(name, 0)).toBe(0)
      expect(evalEase(name, 1)).toBe(1)
      expect(Number.isFinite(evalEase(name, 0.5))).toBe(true)
    }
    expect(evalEase('none', 0.37)).toBeCloseTo(0.37, 6)
    expect(evalEase('power2.in', 0.5)).toBeCloseTo(0.125, 6)
    expect(evalEase('power2.out', 0.5)).toBeCloseTo(0.875, 6)
    expect(evalEase({ type: 'steps', count: 4 }, 0.24)).toBe(0)
    expect(evalEase({ type: 'steps', count: 4 }, 0.26)).toBe(0.25)

    const a = sampleEaseCurve({ type: 'rough', strength: 1.5, points: 24, seed: 42 }, 32)
    expect(a).toEqual(sampleEaseCurve({ type: 'rough', strength: 1.5, points: 24, seed: 42 }, 32))
    expect(a).not.toEqual(sampleEaseCurve({ type: 'rough', strength: 1.5, points: 24, seed: 99 }, 32))

    expect(evalEase('power2.out', Number.NaN)).toBe(0)
    expect(evalEase('power2.out', Number.NEGATIVE_INFINITY)).toBe(0)
    expect(evalEase('power2.out', Number.POSITIVE_INFINITY)).toBe(1)
    expect(cubicBezier(0.42, 0, 0.58, 1, Number.NaN)).toBe(0)
    expect(evalSpring(1, 280, 16, Number.NaN, 0.8)).toBe(0)
    expect(evalEase({ type: 'steps', count: 0 }, 0.5)).toBe(0)
  })

  it('evaluates cubicBezier, underdamped/critically damped/overdamped springs, and springFromBounce', () => {
    expect(cubicBezier(0.25, 0.25, 0.75, 0.75, 0.4)).toBeCloseTo(0.4, 5)
    expect(cubicBezier(0.42, 0, 0.58, 1, 0.5)).toBeCloseTo(0.5, 5)
    expect(cubicBezier(0.34, 1.56, 0.64, 1, 0.6)).toBeGreaterThan(1)

    const under = Array.from({ length: 40 }, (_, i) => evalSpring(1, 300, 12, i / 40, 1.0))
    expect(Math.max(...under)).toBeGreaterThan(1.05)
    const crit = Array.from({ length: 40 }, (_, i) => evalSpring(1, 225, 30, i / 40, 1.0))
    expect(Math.max(...crit)).toBeLessThanOrEqual(1.0001)
    for (let i = 1; i < crit.length; i++) expect(crit[i] ?? 0).toBeGreaterThanOrEqual((crit[i - 1] ?? 0) - 1e-6)
    expect(evalSpring(1, 225, 70, 0.25, 1.0)).toBeLessThan(evalSpring(1, 225, 30, 0.25, 1.0))

    const bouncy = springFromBounce(0.6, 0.35)
    expect(bouncy.damping).toBeLessThan(springFromBounce(0.6, 0).damping)
    const curve = sampleEaseCurve(bouncy, 32, 0.6)
    expect(curve).toHaveLength(33)
    expect([curve[0], curve[32]]).toEqual([
      { x: 0, y: 0 },
      { x: 1, y: 1 },
    ])
  })
})

describe('motion paths and stagger', () => {
  it('samples arc-length uniformly, handles closed loops, collapsed Bezier tangents, and De Casteljau splits', () => {
    const straight = MotionPath.parse({
      points: [
        { x: 0, y: 0 },
        { x: 300, y: 400 },
      ],
    })
    const lut = buildPathLut(straight)
    expect(lut.totalLength).toBeCloseTo(500, 2)
    expect(buildPathLut(straight)).toBe(lut)
    const mid = samplePath(lut, 0.5)
    expect(mid.dx).toBeCloseTo(150, 1)
    expect(mid.dy).toBeCloseTo(200, 1)
    expect(mid.angleDeg).toBeCloseTo(Math.atan2(400, 300) * (180 / Math.PI), 1)

    const loop = MotionPath.parse({
      closed: true,
      points: [
        { x: 0, y: 0, outX: 100, outY: 0 },
        { x: 200, y: 100, inX: 0, inY: -100, outX: 0, outY: 100 },
        { x: 0, y: 200, inX: 100, inY: 0 },
      ],
    })
    const loopLut = buildPathLut(loop)
    expect(loopLut.segmentCount).toBe(3)
    expect(samplePath(loopLut, 1).dx).toBeCloseTo(samplePath(loopLut, 0).dx, 2)
    expect(samplePath(loopLut, 1).dy).toBeCloseTo(samplePath(loopLut, 0).dy, 2)

    const startCollapsed = buildPathLut(
      MotionPath.parse({
        points: [
          { x: 0, y: 0, outX: 0, outY: 0 },
          { x: 100, y: 0, inX: -100, inY: -100 },
        ],
      }),
    )
    expect(samplePath(startCollapsed, 0).angleDeg).toBeCloseTo(-90, 2)
    expect(samplePath(startCollapsed, Number.NaN)).toEqual(samplePath(startCollapsed, 0))
    const endCollapsed = buildPathLut(
      MotionPath.parse({
        points: [
          { x: 0, y: 0, outX: 100, outY: -100 },
          { x: 100, y: 0, inX: 0, inY: 0 },
        ],
      }),
    )
    expect(samplePath(endCollapsed, 1).angleDeg).toBeCloseTo(90, 2)

    const a = { x: 0, y: 0, inX: 0, inY: 0, outX: 80, outY: -120 }
    const b = { x: 240, y: 0, inX: -80, inY: -120, outX: 0, outY: 0 }
    const { a: a2, mid: m, b: b2 } = splitCubicSegment(a, b, 0.5)
    const orig = buildPathLut(MotionPath.parse({ points: [a, b] }))
    const split = buildPathLut(MotionPath.parse({ points: [a2, m, b2] }))
    expect(split.totalLength).toBeCloseTo(orig.totalLength, 1)
    expect(samplePath(split, 0.5).dx).toBeCloseTo(samplePath(orig, 0.5).dx, 1)
  })

  it('computes stagger orders and splits emoji/RTL/multiline text units cleanly', () => {
    expect(staggerOffsets(4, { each: 0.1, from: 'start', seed: 1 })[0]).toBe(0)
    expect(staggerOffsets(4, { each: 0.1, from: 'end', seed: 1 })[0]).toBeCloseTo(0.3, 6)
    const center = staggerOffsets(5, { each: 0.1, from: 'center', seed: 1 })
    expect([center[2], center[0]]).toEqual([0, expect.closeTo(0.2, 6)])
    const edges = staggerOffsets(5, { each: 0.1, from: 'edges', seed: 1 })
    expect([edges[0], edges[2]]).toEqual([0, expect.closeTo(0.2, 6)])
    const r1 = staggerOffsets(6, { each: 0.05, from: 'random', seed: 7 })
    expect(r1).toEqual(staggerOffsets(6, { each: 0.05, from: 'random', seed: 7 }))

    const emojiText = 'Hi 👨‍👩‍👧‍👦!'
    const chars = splitTextUnits(emojiText, 'chars')
    expect(chars.map((r) => emojiText.slice(r.start, r.end))).toEqual(['H', 'i', '👨‍👩‍👧‍👦', '!'])
    expect(unitIndexForOffset(chars, 3)).toBe(2)
    const rtl = 'مرحبا بالعالم'
    expect(splitTextUnits(rtl, 'words').map((r) => rtl.slice(r.start, r.end))).toEqual(['مرحبا', 'بالعالم'])
    const lines = 'Line one\nLine two'
    expect(splitTextUnits(lines, 'lines').map((r) => lines.slice(r.start, r.end))).toEqual(['Line one', 'Line two'])
  })
})

describe('frame evaluator', () => {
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
    return { scene: render(parsed.design, 'f1'), timeline: parsed.design.frames['f1']?.timeline }
  }

  it('enforces edit vs live modes, stacks transforms deterministically, and guards NaN/zero-duration loops', () => {
    const { scene, timeline } = animatedScene()
    const editAt0 = evaluateFrame(scene, timeline, 0, 'edit')
    expect(editAt0.get('scene1')).toBeUndefined()
    expect(editAt0.get('scene2')?.visible).toBe(false)

    const liveHalf = evaluateFrame(scene, timeline, 0.5, 'live').get('scene1')
    expect(liveHalf?.dx).toBeCloseTo(50, 4)
    expect(liveHalf?.dy).toBeCloseTo(100, 4)

    expect(evaluateFrame(scene, timeline, 3.5, 'edit').get('scene1')).toBeUndefined()
    const live35 = evaluateFrame(scene, timeline, 3.5, 'live').get('scene1')
    expect(live35?.dx).toBeCloseTo(160, 4)
    expect(live35?.dy).toBeCloseTo(-40, 4)
    expect(live35?.rotation).toBeCloseTo(15, 4)

    // Idempotent scrubbing
    const snap = evaluateFrame(scene, timeline, 0.35, 'live')
    evaluateFrame(scene, timeline, 8.2, 'live')
    expect(evaluateFrame(scene, timeline, 0.35, 'live')).toEqual(snap)

    // NaN & zero-duration loop safety
    expect(Number.isFinite(evaluateFrame(scene, timeline, Number.NaN, 'live').get('scene1')?.dx ?? 0)).toBe(true)
    expect(isActiveAt(scene.layers[0]?.props.motion, Number.NaN, 10)).toBe(false)
    const zeroLoop: LoopClip = { id: 'l0', kind: 'loop', style: 'pulse', start: 0, duration: 0, ease: 'none' }
    const hero = scene.layers[0]
    if (!hero || hero.type !== 'graphic') throw new Error('expected graphic')
    expect(
      evaluateFrame(
        { ...scene, layers: [{ ...hero, props: { ...hero.props, motion: { clips: [zeroLoop] } } }] },
        timeline,
        0.5,
        'live',
      ).get('scene1'),
    ).toBeUndefined()
  })

  it('evaluates clip previews, settledTimeOf clamping, scale clamping, and dropIn intensity', () => {
    const { scene } = animatedScene()
    const hero = scene.layers[0]
    const offer = scene.layers[1]
    if (!hero || !offer) throw new Error('expected hero and offer')
    const clip = {
      id: 'prev',
      kind: 'enter' as const,
      style: 'fadeIn' as const,
      start: 4,
      duration: 1,
      ease: 'none' as const,
      holdBefore: true,
    }
    expect(evaluateClipPreview(hero, clip, { width: 1000, height: 1000 }, 0.5).opacity).toBeCloseTo(0.5, 4)
    expect(evaluateClipPreview(hero, clip, { width: 1000, height: 1000 }, 2.2).opacity).toBeCloseTo(1, 4)

    expect(isActiveAt(offer.props.motion, 0, 10)).toBe(false)
    expect(isActiveAt(offer.props.motion, 5.5, 10)).toBe(true)
    expect(settledTimeOf(offer.props.motion, 10)).toBeCloseTo(5.5, 4)
    expect(settledTimeOf(offer.props.motion, 2)).toBeCloseTo(2, 4)

    const frameSize = { width: 1000, height: 1000 }
    for (const style of ['popIn', 'springPop', 'elasticPop', 'bounceIn'] as const) {
      const enter: EnterClip = {
        id: `c-${style}`,
        kind: 'enter',
        style,
        start: 0,
        duration: 1,
        intensity: 3,
        ease: 'back.in',
        holdBefore: true,
      }
      for (const easedP of [0, -0.3]) {
        const d = evalEnterStyle(easedP, 0, enter, frameSize)
        expect(d.scaleX).toBeGreaterThanOrEqual(0)
        expect(d.scaleY).toBeGreaterThanOrEqual(0)
      }
    }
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
  })

  it('invalidates TextSplitCache, finishes short kinetic clips on time, and composes mixed-split clips order-independently', () => {
    const makeTextScene = (text: string, clips: unknown[]) => {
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
              text,
              style: { fontFamily: 'Noto Sans', fontSize: 48, color: '#000000FF' },
              motion: { clips },
            },
          },
        },
      })
      if (!parsed.success) throw new Error(parsed.errors.join('\n'))
      return render(parsed.design, 'f1')
    }

    const cache = new Map()
    const tw = [{ id: 'c1', kind: 'enter', style: 'typewriter', start: 0, duration: 1 }]
    expect(evaluateFrame(makeTextScene('Hi', tw), undefined, 0.2, 'live', cache).get('t1')?.glyphRanges).toHaveLength(2)
    expect(
      evaluateFrame(makeTextScene('Hello World', tw), undefined, 0.2, 'live', cache).get('t1')?.glyphRanges,
    ).toHaveLength(10)

    const short = evaluateFrame(
      makeTextScene('HELLO WORLD', [
        { id: 's', kind: 'enter', style: 'letterDrop', start: 0, duration: 0.08, split: 'chars', ease: 'none' },
      ]),
      undefined,
      0.0799,
      'live',
    ).get('t1')
    expect(short?.glyphPoses?.at(-1)?.opacity).toBeGreaterThan(0.95)
    expect(Math.abs(short?.glyphPoses?.at(-1)?.dy ?? 999)).toBeLessThan(1)

    const wordClip = { id: 'w1', kind: 'enter', style: 'wordRise', start: 0, duration: 1, split: 'words', ease: 'none' }
    const charClip = {
      id: 'c1',
      kind: 'enter',
      style: 'letterDrop',
      start: 0,
      duration: 1,
      split: 'chars',
      ease: 'none',
    }
    const wc = evaluateFrame(makeTextScene('HELLO WORLD', [wordClip, charClip]), undefined, 0.25, 'live').get('t1')
    const cw = evaluateFrame(makeTextScene('HELLO WORLD', [charClip, wordClip]), undefined, 0.25, 'live').get('t1')
    const cOnly = evaluateFrame(makeTextScene('HELLO WORLD', [charClip]), undefined, 0.25, 'live').get('t1')
    expect(wc?.glyphUnit).toBe('chars')
    expect(wc?.glyphPoses?.[0]?.dy).not.toBeCloseTo(cOnly?.glyphPoses?.[0]?.dy ?? 0, 2)
    for (let i = 0; i < 10; i++) {
      expect(wc?.glyphPoses?.[i]?.dy).toBeCloseTo(cw?.glyphPoses?.[i]?.dy ?? 0, 5)
      expect(wc?.glyphPoses?.[i]?.opacity).toBeCloseTo(cw?.glyphPoses?.[i]?.opacity ?? 0, 5)
    }
  })
})
