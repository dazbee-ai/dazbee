import { describe, expect, it } from 'vitest'

import type { DesignInput } from '@dazbee/schema'

import { openSession } from '../session.ts'
import { openTestStore } from '../test-store.ts'
import { commandCatalog } from './catalog.ts'
import { CommandError } from './define.ts'

function multiSizeDesign(): DesignInput {
  return {
    meta: { designId: 'd-motion', name: 'Motion Campaign' },
    pages: { p1: { name: 'Page 1', order: 'a0' } },
    frames: {
      sq: {
        pageId: 'p1',
        name: '1080×1080',
        width: 1080,
        height: 1080,
        x: 0,
        y: 0,
        fills: [{ type: 'solid', color: '#FFFFFFFF' }],
        order: 'a0',
      },
      story: {
        pageId: 'p1',
        name: '1080×1920',
        width: 1080,
        height: 1920,
        x: 1160,
        y: 0,
        fills: [{ type: 'solid', color: '#FFFFFFFF' }],
        order: 'a1',
      },
      banner: {
        pageId: 'p1',
        name: '540×270',
        width: 540,
        height: 270,
        x: 2320,
        y: 0,
        fills: [{ type: 'solid', color: '#FFFFFFFF' }],
        order: 'a2',
      },
    },
    nodes: {
      bg: {
        type: 'graphic',
        parentId: 'sq',
        link: 'lk-bg',
        index: 'a0',
        name: 'Backdrop',
        role: 'background',
        props: {
          x: 0,
          y: 0,
          width: 1080,
          height: 1080,
          shape: { kind: 'rect' },
          fills: [{ type: 'video', assetId: 'vid-1', sourceStart: 1, sourceEnd: 12 }],
        },
      },
      hero: {
        type: 'graphic',
        parentId: 'sq',
        link: 'lk-hero',
        index: 'a1',
        name: 'Shoe',
        role: 'product',
        props: {
          x: 240,
          y: 240,
          width: 600,
          height: 600,
          shape: { kind: 'rect' },
          fills: [{ type: 'solid', color: '#FF5A36FF' }],
        },
      },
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
      cta: {
        type: 'graphic',
        parentId: 'sq',
        link: 'lk-cta',
        index: 'a3',
        name: 'CTA',
        role: 'cta',
        props: {
          x: 340,
          y: 900,
          width: 400,
          height: 96,
          shape: { kind: 'rect', cornerRadius: 24 },
          fills: [{ type: 'solid', color: '#111111FF' }],
        },
      },
      heroStory: {
        type: 'graphic',
        parentId: 'story',
        link: 'lk-hero',
        index: 'a0',
        name: 'Shoe',
        role: 'product',
        props: {
          x: 240,
          y: 660,
          width: 600,
          height: 600,
          shape: { kind: 'rect' },
          fills: [{ type: 'solid', color: '#FF5A36FF' }],
        },
      },
      heroBanner: {
        type: 'graphic',
        parentId: 'banner',
        link: 'lk-hero',
        index: 'a0',
        name: 'Shoe',
        role: 'product',
        props: {
          x: 120,
          y: 40,
          width: 180,
          height: 180,
          shape: { kind: 'rect' },
          fills: [{ type: 'solid', color: '#FF5A36FF' }],
        },
      },
    },
  }
}

describe('frame.setTimeline', () => {
  it('sets, preserves audio, clears, and undoes with step name editTimeline', () => {
    const tab = openSession(openTestStore(multiSizeDesign()))
    tab.run('frame.setTimeline', { frameId: 'sq', duration: 10, fps: 60, loop: false })
    expect(tab.undoName()).toBe('editTimeline')
    expect(tab.design().frames['sq']?.timeline).toEqual({ duration: 10, fps: 60, loop: false })

    tab.run('frame.upsertAudioClip', {
      frameId: 'sq',
      clip: { id: 'a1', assetId: 'aud-1', name: 'Music', start: 0, duration: 8 },
    })
    tab.run('frame.setTimeline', { frameId: 'sq', duration: 12 })
    expect(tab.design().frames['sq']?.timeline?.duration).toBe(12)
    expect(tab.design().frames['sq']?.timeline?.audio).toHaveLength(1)

    tab.run('frame.setTimeline', { frameId: 'sq', clear: true })
    expect(tab.design().frames['sq']?.timeline).toBeUndefined()
    tab.undo()
    expect(tab.design().frames['sq']?.timeline?.duration).toBe(12)
    tab.destroy()
  })

  it('clamps audio clips (start, duration, fades), layer clips, and motion paths when shortening frame duration', () => {
    const tab = openSession(openTestStore(multiSizeDesign()))
    tab.run('frame.setTimeline', { frameId: 'sq', duration: 5 })
    tab.run('frame.upsertAudioClip', {
      frameId: 'sq',
      clip: { id: 'a-full', assetId: 'aud-1', name: 'Music', start: 0, duration: 3, fadeIn: 0.2, fadeOut: 0.2 },
    })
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
    expect(audio.find((a) => a.id === 'a-full')).toMatchObject({
      start: 0,
      duration: 2,
      fadeIn: 0.2,
      fadeOut: 0.2,
    })
    expect(audio.find((a) => a.id === 'a-mid')).toMatchObject({
      start: 1,
      duration: 1,
      fadeIn: 0.5,
      fadeOut: 0.5,
    })
    expect(audio.find((a) => a.id === 'a-tail')).toMatchObject({
      start: 1.9,
      duration: 0.1,
      fadeIn: 0.05,
      fadeOut: 0.05,
    })
    const motion = tab.design().nodes['hero']?.props.motion
    expect(motion?.clips.find((c) => c.id === 'c-long')).toMatchObject({ start: 0, duration: 2 })
    expect(motion?.clips.find((c) => c.id === 'c-loop')).toMatchObject({ start: 0.5, duration: 1, end: 2 })
    expect(motion?.path).toMatchObject({ start: 0.5, duration: 1.5 })

    tab.undo()
    expect(tab.design().frames['sq']?.timeline?.duration).toBe(5)
    expect(tab.design().frames['sq']?.timeline?.audio?.find((a) => a.id === 'a-full')?.duration).toBe(3)
    expect(tab.design().nodes['hero']?.props.motion?.path?.duration).toBe(3)
    tab.destroy()
  })
})

describe('node.setMotion, upsertClip, deleteClip, reorderClips', () => {
  it('manages stackable clips and enforces style lock refusals', () => {
    const tab = openSession(openTestStore(multiSizeDesign()))
    tab.run('node.upsertClip', {
      id: 'hero',
      clip: { id: 'c1', kind: 'enter', style: 'slideIn', start: 0, duration: 0.6, direction: 'left', distancePct: 12 },
    })
    expect(tab.undoName()).toBe('animate')
    tab.run('node.upsertClip', {
      id: 'hero',
      clip: { id: 'c2', kind: 'loop', style: 'float', start: 0.6, duration: 2 },
    })
    expect(tab.design().nodes['hero']?.props.motion?.clips.map((c) => c.id)).toEqual(['c1', 'c2'])

    tab.run('node.reorderClips', { id: 'hero', clipIds: ['c2', 'c1'] })
    expect(tab.design().nodes['hero']?.props.motion?.clips.map((c) => c.id)).toEqual(['c2', 'c1'])

    tab.run('node.deleteClip', { id: 'hero', clipId: 'c1' })
    tab.run('node.deleteClip', { id: 'hero', clipId: 'c2' })
    expect(tab.design().nodes['hero']?.props.motion).toBeUndefined()

    tab.run('node.lock', { ids: ['hero'], lock: { style: true } })
    expect(() =>
      tab.run('node.setMotion', {
        ids: ['hero'],
        motion: { clips: [{ id: 'c3', kind: 'enter', style: 'fadeIn', start: 0, duration: 0.5 }] },
      }),
    ).toThrow(CommandError)
    tab.destroy()
  })
})

describe('node.setTrim', () => {
  it('updates active span and topmost video fill sourceStart/sourceEnd in one undo step', () => {
    const tab = openSession(openTestStore(multiSizeDesign()))
    tab.run('node.setTrim', { id: 'bg', trimStart: 1.5, trimEnd: 6.5, sourceStart: 2.5, sourceEnd: 7.5 })
    expect(tab.undoName()).toBe('trimMedia')
    const bg = tab.design().nodes['bg']
    expect(bg?.props.motion?.trimStart).toBe(1.5)
    expect(bg?.props.motion?.trimEnd).toBe(6.5)
    const video = bg?.type === 'graphic' ? bg.props.fills[0] : undefined
    expect(video?.type === 'video' ? { s: video.sourceStart, e: video.sourceEnd } : null).toEqual({ s: 2.5, e: 7.5 })

    tab.undo()
    expect(tab.design().nodes['bg']?.props.motion).toBeUndefined()
    const restored = tab.design().nodes['bg']
    const restoredFill = restored?.type === 'graphic' ? restored.props.fills[0] : undefined
    expect(restoredFill?.type === 'video' ? restoredFill.sourceStart : null).toBe(1)

    expect(() => tab.run('node.setTrim', { id: 'bg', trimStart: 4, trimEnd: 3 })).toThrow(CommandError)
    tab.destroy()
  })

  it('keeps enter/exit clips aligned when trimming active spans and slides all clips on span body move', () => {
    const tab = openSession(openTestStore(multiSizeDesign()))
    tab.run('frame.setTimeline', { frameId: 'sq', duration: 10 })
    expect(tab.design().frames['sq']?.timeline?.loop).toBe(false)
    tab.run('node.setMotion', {
      ids: ['headline'],
      motion: {
        clips: [
          { id: 'in1', kind: 'enter', style: 'wordRise', start: 0, duration: 0.65 },
          { id: 'out1', kind: 'exit', style: 'fadeOut', start: 9.4, duration: 0.6 },
        ],
      },
    })
    // Left-trim to 4.8s carries anchored enter clip with it instead of stranding at 0s
    tab.run('node.setTrim', { id: 'headline', trimStart: 4.8, trimEnd: 10 })
    const afterLeft = tab.design().nodes['headline']?.props.motion
    expect(afterLeft?.clips.find((c) => c.id === 'in1')?.start).toBeCloseTo(4.8, 3)
    expect(afterLeft?.clips.find((c) => c.id === 'out1')?.start).toBeCloseTo(9.4, 3)

    // Sliding the entire [4.8, 10] span left by 2s to [2.8, 8] shifts both clips by -2s
    tab.run('node.setTrim', { id: 'headline', trimStart: 2.8, trimEnd: 8 })
    const afterSlide = tab.design().nodes['headline']?.props.motion
    expect(afterSlide?.clips.find((c) => c.id === 'in1')?.start).toBeCloseTo(2.8, 3)
    expect(afterSlide?.clips.find((c) => c.id === 'out1')?.start).toBeCloseTo(7.4, 3)

    // Shortening frame duration from 10s -> 2s clamps stranded trimStart/trimEnd & clips inside [0, 2]
    tab.run('frame.setTimeline', { frameId: 'sq', duration: 2 })
    const afterShrink = tab.design().nodes['headline']?.props.motion
    expect(afterShrink?.trimEnd).toBeLessThanOrEqual(2)
    expect(afterShrink?.trimStart).toBeLessThanOrEqual(1.95)
    expect(afterShrink?.clips.every((c) => c.start <= 1.95)).toBe(true)
    tab.destroy()
  })

  it('auto-expands layer trimEnd/trimStart and frame timeline duration when clips or trims exceed them', () => {
    const tab = openSession(openTestStore(multiSizeDesign()))
    tab.run('frame.setTimeline', { frameId: 'sq', duration: 5 })
    tab.run('node.setMotion', {
      ids: ['hero'],
      motion: {
        trimStart: 1,
        trimEnd: 3,
        clips: [{ id: 'c1', kind: 'enter', style: 'slideIn', start: 1, duration: 1 }],
      },
    })
    // Stretching clip end to 4.5s exceeds trimEnd (3s) -> auto-expands trimEnd to 4.5s
    tab.run('node.upsertClip', {
      id: 'hero',
      clip: { id: 'c1', kind: 'enter', style: 'slideIn', start: 1, duration: 3.5 },
    })
    expect(tab.design().nodes['hero']?.props.motion?.trimEnd).toBeCloseTo(4.5, 3)
    expect(tab.design().frames['sq']?.timeline?.duration).toBe(5)

    // Stretching clip end to 7.2s exceeds BOTH trimEnd (4.5s) and frame duration (5s) -> expands both in 1 undo step
    tab.run('node.upsertClip', {
      id: 'hero',
      clip: { id: 'c1', kind: 'enter', style: 'slideIn', start: 1, duration: 6.2 },
    })
    expect(tab.design().nodes['hero']?.props.motion?.trimEnd).toBeCloseTo(7.2, 3)
    expect(tab.design().frames['sq']?.timeline?.duration).toBeCloseTo(7.2, 3)

    // Single undo restores both trimEnd and frame timeline duration cleanly
    tab.undo()
    expect(tab.design().nodes['hero']?.props.motion?.trimEnd).toBeCloseTo(4.5, 3)
    expect(tab.design().frames['sq']?.timeline?.duration).toBe(5)

    // Moving clip start before trimStart (1s -> 0s) expands trimStart back to frame start (undefined)
    tab.run('node.upsertClip', {
      id: 'hero',
      clip: { id: 'c1', kind: 'enter', style: 'slideIn', start: 0, duration: 2 },
    })
    expect(tab.design().nodes['hero']?.props.motion?.trimStart).toBeUndefined()

    // Dragging layer trimEnd past frame duration expands frame timeline duration too
    tab.run('node.setTrim', { id: 'hero', trimStart: 0.002, trimEnd: 9.5 })
    expect(tab.design().nodes['hero']?.props.motion?.trimStart).toBeUndefined()
    expect(tab.design().nodes['hero']?.props.motion?.trimEnd).toBeCloseTo(9.5, 3)
    expect(tab.design().frames['sq']?.timeline?.duration).toBeCloseTo(9.5, 3)

    // Auto-expanding trimEnd via clip stretch carries anchored Exit clips to the new end (never stranded mid-span)
    tab.run('node.setMotion', {
      ids: ['headline'],
      motion: {
        trimEnd: 2,
        clips: [
          { id: 'in2', kind: 'enter', style: 'slideIn', start: 0, duration: 0.6 },
          { id: 'out2', kind: 'exit', style: 'fadeOut', start: 1.5, duration: 0.5 },
        ],
      },
    })
    tab.run('node.upsertClip', {
      id: 'headline',
      clip: { id: 'in2', kind: 'enter', style: 'slideIn', start: 0, duration: 3.3 },
    })
    const expandedHead = tab.design().nodes['headline']?.props.motion
    expect(expandedHead?.trimEnd).toBeCloseTo(3.3, 3)
    expect(expandedHead?.clips.find((c) => c.id === 'out2')?.start).toBeCloseTo(2.8, 3)
    tab.destroy()
  })
})

describe('node.copyMotionToLinked, frame.copyTimelineToLinked, and frame.addSize', () => {
  it('proportionally scales transform deltas and motion path waypoints while keeping distancePct', () => {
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
    const updated = tab.run('node.copyMotionToLinked', { ids: ['hero'] })
    expect(tab.undoName()).toBe('copyMotion')
    expect(updated).toEqual(['heroStory', 'heroBanner'])

    // banner is 540×270 vs sq 1080×1080 -> sx = 0.5, sy = 0.25
    const bannerMotion = tab.design().nodes['heroBanner']?.props.motion
    expect(bannerMotion?.trimStart).toBe(0.5)
    expect(bannerMotion?.clips[0]?.kind === 'enter' ? bannerMotion.clips[0].distancePct : null).toBe(15)
    expect(bannerMotion?.clips[1]?.kind === 'transform' ? bannerMotion.clips[1] : null).toMatchObject({
      dx: 100,
      dy: -25,
      rotation: 15,
    })
    expect(bannerMotion?.path?.points[1]).toMatchObject({ x: 200, y: 50, inX: -50, inY: 0 })

    // frame.copyTimelineToLinked copies frame timeline + audio + linked motion
    tab.run('frame.setTimeline', { frameId: 'sq', duration: 8, fps: 60, loop: false })
    tab.run('frame.upsertAudioClip', {
      frameId: 'sq',
      clip: { id: 'bgm', assetId: 'aud-1', name: 'Track', start: 0, duration: 8 },
    })
    const copiedFrames = tab.run('frame.copyTimelineToLinked', { frameId: 'sq' })
    expect(copiedFrames).toEqual(['story', 'banner'])
    expect(tab.design().frames['story']?.timeline?.duration).toBe(8)
    expect(tab.design().frames['story']?.timeline?.audio?.[0]?.id).toBe('bgm')

    // frame.addSize preserves timeline and proportionally scales motion
    const addedId = tab.run('frame.addSize', { frameId: 'sq', width: 540, height: 540 })
    expect(tab.design().frames[addedId]?.timeline?.duration).toBe(8)
    const addedHero = Object.values(tab.design().nodes).find((n) => n.parentId === addedId && n.link === 'lk-hero')
    expect(addedHero?.props.motion?.clips[1]?.kind === 'transform' ? addedHero.props.motion.clips[1].dx : null).toBe(
      100,
    )
    tab.destroy()
  })
})

describe('frame.applyChoreography and MCP command catalog', () => {
  it('orders layers by role (background -> product -> headline -> cta) and exposes all commands in catalog', () => {
    const tab = openSession(openTestStore(multiSizeDesign()))
    const count = tab.run('frame.applyChoreography', { frameId: 'sq', style: 'energetic', duration: 6 })
    expect(count).toBe(4)
    expect(tab.design().frames['sq']?.timeline?.duration).toBe(6)

    const startOf = (id: string) => tab.design().nodes[id]?.props.motion?.clips[0]?.start ?? -1
    expect(startOf('bg')).toBe(0)
    expect(startOf('hero')).toBeGreaterThan(startOf('bg'))
    expect(startOf('headline')).toBeGreaterThan(startOf('hero'))
    expect(startOf('cta')).toBeGreaterThan(startOf('headline'))

    const names = new Set(commandCatalog().map((entry) => entry.name))
    for (const expected of [
      'frame.setTimeline',
      'node.setMotion',
      'node.upsertClip',
      'node.deleteClip',
      'node.reorderClips',
      'node.setTrim',
      'node.copyMotionToLinked',
      'frame.copyTimelineToLinked',
      'frame.applyChoreography',
      'frame.upsertAudioClip',
      'frame.deleteAudioClip',
    ]) {
      expect(names.has(expected as never)).toBe(true)
    }
    tab.destroy()
  })
})
