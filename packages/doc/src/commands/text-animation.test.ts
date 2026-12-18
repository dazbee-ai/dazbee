// Text editing/fitting/replace, animation timeline/clips/choreography, and motion trim/auto-shrink invariants.
import { describe, expect, it } from 'vitest'

import type { DesignInput } from '@dazbee/schema'

import { fittedText, type KeptPoint, type MeasureText } from '../fitted-text.ts'
import { readDesign } from '../index.ts'
import type { PlainStore } from '../plain-store.ts'
import { openSession, type Session } from '../session.ts'
import { openTestSession } from '../test-design.ts'
import { testMeasure } from '../test-measure.ts'
import { openTestStore } from '../test-store.ts'
import { commandCatalog } from './catalog.ts'
import { CommandError } from './define.ts'
import { adjustMotionForTrim } from './motion-trim.ts'

type NodeInput = DesignInput['nodes'][string]

const curveMeasure: MeasureText = (props, width) =>
  props.curve
    ? { width: 400 + 4 * props.curve.amount, height: 150 + 3 * props.curve.amount }
    : testMeasure(props, width)

const headline = (store: PlainStore) => readDesign(store).nodes.headline?.props as Record<string, unknown>

function updateAndFit(tab: Session, store: PlainStore, patch: Record<string, unknown>, keep?: KeptPoint) {
  tab.run('node.update', { ids: ['headline'], patch })
  const size = fittedText(readDesign(store).nodes.headline, curveMeasure)
  if (size) tab.run('text.fit', { id: 'headline', ...size, ...(keep ? { keep } : {}) })
}

function centreOf(store: PlainStore): [number, number] {
  const { x, y, width, height } = headline(store) as Record<string, number>
  return [(x ?? 0) + (width ?? 0) / 2, (y ?? 0) + (height ?? 0) / 2]
}

const solid = (color: string) => [{ type: 'solid' as const, color }]
const frame = (name: string, width: number, height: number, x: number, order: string) => ({
  pageId: 'p1',
  name,
  width,
  height,
  x,
  y: 0,
  fills: solid('#FFFFFFFF'),
  order,
})
const rectNode = (
  parentId: string,
  link: string,
  index: string,
  role: 'background' | 'product' | 'cta',
  [x, y, width, height]: [number, number, number, number],
  fills: unknown[] = solid('#FF5A36FF'),
): NodeInput =>
  ({
    type: 'graphic',
    parentId,
    link,
    index,
    name: link,
    role,
    props: { x, y, width, height, shape: { kind: 'rect' }, fills },
  }) as NodeInput

function multiSizeDesign(): DesignInput {
  const videoFill = [{ type: 'video', assetId: 'vid-1', sourceStart: 1, sourceEnd: 12 }]
  return {
    meta: { designId: 'd-motion', name: 'Motion Campaign' },
    pages: { p1: { name: 'Page 1', order: 'a0' } },
    frames: {
      sq: frame('1080×1080', 1080, 1080, 0, 'a0'),
      story: frame('1080×1920', 1080, 1920, 1160, 'a1'),
      banner: frame('540×270', 540, 270, 2320, 'a2'),
    },
    nodes: {
      bg: rectNode('sq', 'lk-bg', 'a0', 'background', [0, 0, 1080, 1080], videoFill),
      hero: rectNode('sq', 'lk-hero', 'a1', 'product', [240, 240, 600, 600]),
      headline: {
        type: 'text',
        parentId: 'sq',
        link: 'lk-head',
        index: 'a2',
        name: 'Headline',
        role: 'headline',
        props: {
          x: 80,
          y: 80,
          width: 920,
          height: 120,
          text: 'Run Faster',
          style: { fontFamily: 'Noto Sans', fontSize: 72, color: '#111111FF' },
        },
      },
      cta: rectNode('sq', 'lk-cta', 'a3', 'cta', [340, 900, 400, 96], solid('#111111FF')),
      heroStory: rectNode('story', 'lk-hero', 'a0', 'product', [240, 660, 600, 600]),
      heroBanner: rectNode('banner', 'lk-hero', 'a0', 'product', [120, 40, 180, 180]),
    },
  }
}

function singleLayerDesign(video = false): DesignInput {
  const fills = video ? [{ type: 'video', assetId: 'vid-1', sourceStart: 2, sourceEnd: 8 }] : solid('#FF5A36FF')
  return {
    meta: { designId: 'd-trim', name: 'Trim Test' },
    pages: { p1: { name: 'Page 1', order: 'a0' } },
    frames: { story: frame('1080×1920', 1080, 1920, 0, 'a0') },
    nodes: { hero: rectNode('story', 'lk-hero', 'a0', 'product', [240, 660, 600, 600], fills) },
  }
}

describe('text.edit, text.fit & text.replace', () => {
  it('text.edit inserts/deletes/styles runs independently of linked copies, checks batch bounds, and refuses UTF-16 surrogate splits', () => {
    const store = openTestStore()
    const tab = openTestSession(store)
    const copy = readDesign(store).nodes['banner-headline']
    tab.run('text.edit', { id: 'headline', op: { kind: 'insert', at: 11, text: '!' } })
    tab.run('text.edit', { id: 'headline', op: { kind: 'delete', at: 0, length: 7 } })
    tab.run('text.edit', { id: 'headline', op: { kind: 'style', at: 0, length: 4, style: { color: '#FF0000FF' } } })
    const text = readDesign(store).nodes.headline
    if (text?.type !== 'text') throw new Error('not text')
    expect(text.props.text).toBe('sale!')
    expect(text.props.runs).toEqual([
      { start: 0, end: 4, style: { fontWeight: 800, color: '#FF0000FF' } },
      { start: 4, end: 5, style: { fontWeight: 800 } },
    ])
    expect(readDesign(store).nodes['banner-headline']).toEqual(copy)

    const s2 = openTestStore()
    const t2 = openTestSession(s2)
    expect(() =>
      t2.batch(() => {
        t2.run('text.edit', { id: 'headline', op: { kind: 'delete', at: 0, length: 7 } })
        t2.run('text.edit', { id: 'headline', op: { kind: 'insert', at: 10, text: '!' } })
      }),
    ).toThrow(/runs past the end of the text \(4\)/)
    expect(readDesign(s2).nodes.headline?.props).toMatchObject({ text: 'Summer sale' })

    t2.run('text.edit', { id: 'headline', op: { kind: 'insert', at: 6, text: '\u{1F600}' } })
    expect(() => t2.run('text.edit', { id: 'headline', op: { kind: 'insert', at: 7, text: 'x' } })).toThrow(
      /inside a character/,
    )
    expect(() => t2.run('text.edit', { id: 'headline', op: { kind: 'delete', at: 5, length: 2 } })).toThrow(
      /inside a character/,
    )
    t2.run('text.edit', { id: 'headline', op: { kind: 'delete', at: 6, length: 2 } })
    expect(readDesign(s2).nodes.headline?.props).toMatchObject({ text: 'Summer sale' })
  })

  it('text.fit rounds sizes, keeps centre on curve changes, restores/scales straightBox on uncurve, and ignores no-ops', () => {
    const store = openTestStore()
    const tab = openTestSession(store)
    tab.run('text.fit', { id: 'headline', width: 960, height: 100.001 })
    expect(tab.canUndo()).toBe(false)
    tab.run('text.fit', { id: 'headline', width: 300.004, height: 90.456 })
    expect(headline(store)).toMatchObject({ width: 300, height: 90.46 })
    tab.undo()

    tab.run('node.update', { ids: ['headline'], patch: { align: 'center' } })
    const [cx, cy] = centreOf(store)
    for (const curve of [{ shape: 'arcUp', amount: 60 }, null]) {
      updateAndFit(tab, store, { curve }, 'center')
      const [x, y] = centreOf(store)
      expect(Math.abs(x - cx)).toBeLessThan(1)
      expect(Math.abs(y - cy)).toBeLessThan(1)
    }

    tab.run('node.update', { ids: ['headline'], patch: { boxMode: 'fixed', width: 509, height: 130 } })
    updateAndFit(tab, store, { curve: { shape: 'circle', amount: 50 } })
    tab.run('node.update', {
      ids: ['headline'],
      patch: { style: { ...(headline(store).style as object), fontSize: 168 } },
    })
    updateAndFit(tab, store, { curve: null })
    expect(headline(store)).toMatchObject({ width: 1018, height: 260 })
    expect(headline(store)).not.toHaveProperty('straightBox')
  })

  it('text.replace replaces case-insensitively across layers (deduping ids) in 1 undo step and enforces content lock & surrogate safety', () => {
    const store = openTestStore()
    const tab = openTestSession(store)
    const before = readDesign(store)
    tab.run('text.replace', { ids: ['headline', 'headline', 'banner-headline'], find: 'SALE', replace: 'deals' })
    expect(readDesign(store).nodes.headline?.props).toMatchObject({
      text: 'Summer deals',
      runs: [{ start: 7, end: 12, style: { fontWeight: 800 } }],
    })
    expect(readDesign(store).nodes['banner-headline']?.props).toMatchObject({ text: 'deals' })
    tab.undo()
    expect(readDesign(store).nodes).toEqual(before.nodes)

    expect(() => tab.run('text.replace', { ids: ['box'], find: 'a', replace: 'b' })).toThrow(/not a text layer/)
    expect(() =>
      tab.run('text.replace', { ids: ['headline'], find: 'a', replace: String.fromCharCode(0xd83d) }),
    ).toThrow(/half of a character/)
    tab.run('node.lock', { ids: ['headline'], lock: { content: true } })
    expect(() => tab.run('text.replace', { ids: ['headline'], find: 'sale', replace: 'b' })).toThrow(
      /locked \(content\)/,
    )
  })
})

describe('animation timeline, clips, linked motion & choreography', () => {
  it('manages timeline duration/audio/clear and clamps audio, layer clips, and motion paths on shorten with atomic undo', () => {
    const tab = openSession(openTestStore(multiSizeDesign()))
    tab.run('frame.setTimeline', { frameId: 'sq', duration: 5, fps: 60, loop: false })
    expect(tab.undoName()).toBe('editTimeline')
    tab.run('frame.upsertAudioClip', {
      frameId: 'sq',
      clip: { id: 'a-mid', assetId: 'aud-2', name: 'VO', start: 1, duration: 3, fadeIn: 0.8, fadeOut: 0.8 },
    })
    tab.run('frame.upsertAudioClip', {
      frameId: 'sq',
      clip: { id: 'a-tail', assetId: 'aud-3', name: 'SFX', start: 3.5, duration: 1.5, fadeIn: 0.3, fadeOut: 0.3 },
    })
    tab.run('node.setMotion', {
      ids: ['hero'],
      motion: {
        clips: [
          { id: 'c-long', kind: 'enter', style: 'slideIn', start: 0, duration: 3 },
          { id: 'c-loop', kind: 'loop', style: 'pulse', start: 0.5, duration: 1, end: 4.5 },
        ],
        path: {
          points: [
            { x: 0, y: 0 },
            { x: 200, y: 0 },
          ],
          start: 0.5,
          duration: 3,
        },
      },
    })

    tab.run('frame.setTimeline', { frameId: 'sq', duration: 2 })
    const audio = tab.design().frames['sq']?.timeline?.audio ?? []
    expect(audio.find((a) => a.id === 'a-mid')).toMatchObject({ start: 1, duration: 1, fadeIn: 0.5, fadeOut: 0.5 })
    expect(audio.find((a) => a.id === 'a-tail')).toMatchObject({
      start: 1.9,
      duration: 0.1,
      fadeIn: 0.05,
      fadeOut: 0.05,
    })
    expect(tab.design().nodes['hero']?.props.motion?.path).toMatchObject({ start: 0.5, duration: 1.5 })
    tab.undo()
    expect(tab.design().frames['sq']?.timeline?.duration).toBe(5)
    tab.run('frame.setTimeline', { frameId: 'sq', clear: true })
    expect(tab.design().frames['sq']?.timeline).toBeUndefined()
    tab.destroy()
  })

  it('upserts/reorders/deletes clips with style-lock enforcement, updates video trims & aligns enter/exit clips, and auto-expands spans', () => {
    const tab = openSession(openTestStore(multiSizeDesign()))
    tab.run('node.upsertClip', {
      id: 'hero',
      clip: { id: 'c1', kind: 'enter', style: 'slideIn', start: 0, duration: 0.6, direction: 'left', distancePct: 12 },
    })
    tab.run('node.upsertClip', {
      id: 'hero',
      clip: { id: 'c2', kind: 'loop', style: 'float', start: 0.6, duration: 2 },
    })
    tab.run('node.reorderClips', { id: 'hero', clipIds: ['c2', 'c1'] })
    expect(tab.design().nodes['hero']?.props.motion?.clips.map((c) => c.id)).toEqual(['c2', 'c1'])
    tab.run('node.deleteClip', { id: 'hero', clipId: 'c1' })
    tab.run('node.deleteClip', { id: 'hero', clipId: 'c2' })
    expect(tab.design().nodes['hero']?.props.motion).toBeUndefined()

    tab.run('node.setTrim', { id: 'bg', trimStart: 1.5, trimEnd: 6.5, sourceStart: 2.5, sourceEnd: 7.5 })
    expect(tab.undoName()).toBe('trimMedia')
    const vid = tab.design().nodes['bg']
    expect(
      vid?.type === 'graphic' && vid.props.fills[0]?.type === 'video' ? vid.props.fills[0].sourceStart : null,
    ).toBe(2.5)
    tab.undo()
    expect(tab.design().nodes['bg']?.props.motion).toBeUndefined()

    tab.run('frame.setTimeline', { frameId: 'sq', duration: 10 })
    tab.run('node.setMotion', {
      ids: ['headline'],
      motion: {
        trimEnd: 2,
        clips: [
          { id: 'in1', kind: 'enter', style: 'wordRise', start: 0, duration: 0.6 },
          { id: 'out1', kind: 'exit', style: 'fadeOut', start: 1.5, duration: 0.5 },
        ],
      },
    })
    tab.run('node.upsertClip', {
      id: 'headline',
      clip: { id: 'in1', kind: 'enter', style: 'wordRise', start: 0, duration: 12 },
    })
    expect(tab.design().nodes['headline']?.props.motion?.trimEnd).toBeCloseTo(12, 3)
    expect(tab.design().frames['sq']?.timeline?.duration).toBeCloseTo(12, 3)
    expect(tab.design().nodes['headline']?.props.motion?.clips.find((c) => c.id === 'out1')?.start).toBeCloseTo(11.5, 3)
    tab.undo()
    expect(tab.design().frames['sq']?.timeline?.duration).toBe(10)

    tab.run('node.lock', { ids: ['hero'], lock: { style: true } })
    expect(() => tab.run('node.setMotion', { ids: ['hero'], motion: { clips: [] } })).toThrow(CommandError)
    tab.destroy()
  })

  it('scales linked motion & timeline across frame sizes and applies role-ordered choreography', () => {
    const tab = openSession(openTestStore(multiSizeDesign()))
    tab.run('node.setMotion', {
      ids: ['hero'],
      motion: {
        trimStart: 0.5,
        trimEnd: 5,
        clips: [
          { id: 'c1', kind: 'enter', style: 'slideIn', start: 0.5, duration: 0.5, direction: 'left', distancePct: 15 },
          { id: 'c2', kind: 'transform', start: 2, duration: 1, dx: 200, dy: -100, rotation: 15 },
        ],
        path: {
          points: [
            { x: 0, y: 0, outX: 100, outY: 0 },
            { x: 400, y: 200, inX: -100, inY: 0 },
          ],
          autoRotate: true,
        },
      },
    })
    expect(tab.run('node.copyMotionToLinked', { ids: ['hero'] })).toEqual(['heroStory', 'heroBanner'])
    const bm = tab.design().nodes['heroBanner']?.props.motion
    expect(bm?.clips[0]?.kind === 'enter' ? bm.clips[0].distancePct : null).toBe(15)
    expect(bm?.clips[1]?.kind === 'transform' ? bm.clips[1] : null).toMatchObject({ dx: 100, dy: -25, rotation: 15 })
    expect(bm?.path?.points[1]).toMatchObject({ x: 200, y: 50, inX: -50, inY: 0 })

    tab.run('frame.setTimeline', { frameId: 'sq', duration: 8, fps: 60, loop: false })
    tab.run('frame.upsertAudioClip', {
      frameId: 'sq',
      clip: { id: 'bgm', assetId: 'aud-1', name: 'Track', start: 0, duration: 8 },
    })
    expect(tab.run('frame.copyTimelineToLinked', { frameId: 'sq' })).toEqual(['story', 'banner'])
    const addedId = tab.run('frame.addSize', { frameId: 'sq', width: 540, height: 540 })
    expect(tab.design().frames[addedId]?.timeline?.duration).toBe(8)

    expect(tab.run('frame.applyChoreography', { frameId: 'sq', style: 'energetic', duration: 6 })).toBe(4)
    const startOf = (id: string) => tab.design().nodes[id]?.props.motion?.clips[0]?.start ?? -1
    expect(startOf('bg')).toBe(0)
    expect(startOf('hero')).toBeGreaterThan(startOf('bg'))
    expect(startOf('headline')).toBeGreaterThan(startOf('hero'))
    expect(startOf('cta')).toBeGreaterThan(startOf('headline'))
    expect(new Set(commandCatalog().map((e) => e.name)).has('frame.applyChoreography')).toBe(true)
    tab.destroy()
  })
})

describe('motion-trim auto-shrink & batch composition', () => {
  it('auto-shrinks frame duration only when all visible layers are trimmed, respects MIN_TIMELINE_DURATION & audio, and shrinks child clips/paths atomically', () => {
    const tab = openSession(openTestStore(singleLayerDesign()))
    tab.run('node.setTrim', { id: 'hero', trimEnd: 0.9 })
    expect(tab.design().frames['story']?.timeline?.duration).toBeCloseTo(0.9, 3)
    tab.undo()
    expect(tab.design().frames['story']?.timeline).toBeUndefined()

    tab.run('node.setTrim', { id: 'hero', trimEnd: 0.3 })
    expect(tab.design().frames['story']?.timeline?.duration).toBeCloseTo(0.5, 3)

    tab.run('frame.setTimeline', { frameId: 'story', duration: 5 })
    const secondId = tab.run('node.create', {
      parentId: 'story',
      layer: { type: 'graphic', name: 'Bg', props: { x: 0, y: 0, width: 1080, height: 1920, shape: { kind: 'rect' } } },
    })
    tab.run('node.setTrim', { id: 'hero', trimEnd: 1.2 })
    expect(tab.design().frames['story']?.timeline?.duration).toBe(5)
    tab.run('node.setTrim', { id: secondId, trimEnd: 2.1 })
    expect(tab.design().frames['story']?.timeline?.duration).toBeCloseTo(2.1, 3)
    tab.run('frame.upsertAudioClip', {
      frameId: 'story',
      clip: { id: 'aud1', assetId: 'a1', name: 'Chime', start: 0, duration: 3.5 },
    })
    expect(tab.design().frames['story']?.timeline?.duration).toBeCloseTo(3.5, 3)
    tab.run('frame.deleteAudioClip', { frameId: 'story', clipId: 'aud1' })
    expect(tab.design().frames['story']?.timeline?.duration).toBeCloseTo(2.1, 3)
    tab.run('node.delete', { ids: [secondId] })
    expect(tab.design().frames['story']?.timeline?.duration).toBeCloseTo(1.2, 3)
    tab.destroy()

    const t2 = openSession(openTestStore(singleLayerDesign()))
    t2.run('node.setMotion', {
      ids: ['hero'],
      motion: {
        trimEnd: 1.0,
        clips: [
          { id: 'tr', kind: 'transform', start: 0, duration: 0.7, dx: 120 },
          { id: 'en', kind: 'enter', style: 'slideIn', start: 0.2, duration: 0.7 },
          { id: 'lp', kind: 'loop', style: 'pulse', start: 0, duration: 0.8, end: 1.0 },
          { id: 'ex', kind: 'exit', style: 'fadeOut', start: 0.6, duration: 0.4 },
        ],
        path: {
          points: [
            { x: 0, y: 0 },
            { x: 200, y: 0 },
          ],
          start: 0,
          duration: 0.9,
        },
      },
    })
    const beforeM = t2.design().nodes['hero']?.props.motion
    const preview = adjustMotionForTrim(beforeM?.clips ?? [], beforeM?.path, 0, 1.0, 0, 0.6, 1.0)
    t2.run('node.setTrim', { id: 'hero', trimEnd: 0.6 })
    expect(t2.design().nodes['hero']?.props.motion?.clips).toEqual(preview.clips)
    expect(t2.design().nodes['hero']?.props.motion?.path).toEqual(preview.path)
    t2.run('node.setTrim', { id: 'hero', trimStart: 0.25, trimEnd: 0.6 })
    expect(t2.design().nodes['hero']?.props.motion?.clips.every((c) => c.start === 0.25 && c.duration === 0.35)).toBe(
      true,
    )
    t2.undo()
    t2.undo()
    expect(t2.design().nodes['hero']?.props.motion?.trimEnd).toBeCloseTo(1.0, 3)
    t2.destroy()
  })

  it('composes timeline/motion commands in batch(), clamps cleared timelines, and validates single-sided/video trims', () => {
    const tab = openSession(openTestStore(singleLayerDesign(true)))
    expect(() => tab.run('node.setTrim', { id: 'hero', trimEnd: 0.01 })).toThrow(CommandError)
    expect(() => tab.run('node.setTrim', { id: 'hero', trimStart: 4.98 })).toThrow(CommandError)
    expect(() => tab.run('node.setTrim', { id: 'hero', sourceStart: 9 })).toThrow(CommandError)
    expect(() => tab.run('node.setTrim', { id: 'hero', sourceEnd: 1.5 })).toThrow(CommandError)

    tab.batch(() => {
      tab.run('frame.setTimeline', { frameId: 'story', duration: 8, fps: 60, loop: true })
      tab.run('frame.upsertAudioClip', {
        frameId: 'story',
        clip: { id: 'a1', assetId: 'aud-1', name: 'Music', start: 0, duration: 4 },
      })
      tab.run('node.upsertClip', {
        id: 'hero',
        clip: { id: 'c1', kind: 'enter', style: 'fadeIn', start: 0, duration: 0.5 },
      })
      tab.run('node.upsertClip', {
        id: 'hero',
        clip: { id: 'c2', kind: 'exit', style: 'fadeOut', start: 9.5, duration: 0.5 },
      })
    })
    expect(tab.design().frames['story']?.timeline?.duration).toBeCloseTo(10, 3)
    expect(tab.design().nodes['hero']?.props.motion?.clips.map((c) => c.id)).toEqual(['c1', 'c2'])

    tab.run('node.setTrim', { id: 'hero', trimStart: null, trimEnd: 8.0 })
    tab.run('frame.setTimeline', { frameId: 'story', clear: true })
    expect(tab.design().frames['story']?.timeline).toBeUndefined()
    expect(tab.design().nodes['hero']?.props.motion?.trimEnd).toBeCloseTo(5.0, 3)
    tab.destroy()
  })
})
