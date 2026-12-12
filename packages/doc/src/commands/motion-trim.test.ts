import { describe, expect, it } from 'vitest'

import type { DesignInput } from '@dazbee/schema'

import { openSession } from '../session.ts'
import { openTestStore } from '../test-store.ts'
import { CommandError } from './define.ts'
import { adjustMotionForTrim } from './motion-trim.ts'

function singleLayerDesign(): DesignInput {
  return {
    meta: { designId: 'd-trim', name: 'Trim Test' },
    pages: { p1: { name: 'Page 1', order: 'a0' } },
    frames: {
      story: {
        pageId: 'p1',
        name: '1080×1920',
        width: 1080,
        height: 1920,
        x: 0,
        y: 0,
        fills: [{ type: 'solid', color: '#FFFFFFFF' }],
        order: 'a0',
      },
    },
    nodes: {
      hero: {
        type: 'graphic',
        parentId: 'story',
        link: 'lk-hero',
        index: 'a0',
        name: 'Hero',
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
    },
  }
}

describe('auto-shrink frame duration and child clip clamping on layer trim', () => {
  it('auto-shrinks frame duration when every visible layer has an explicit trimEnd and preserves full-frame layers', () => {
    const tab = openSession(openTestStore(singleLayerDesign()))
    // Trimming sole layer down to 0.9s shrinks frame duration from 5.0s -> 0.9s in 1 atomic undo step.
    tab.run('node.setTrim', { id: 'hero', trimEnd: 0.9 })
    expect(tab.design().nodes['hero']?.props.motion?.trimEnd).toBeCloseTo(0.9, 3)
    expect(tab.design().frames['story']?.timeline?.duration).toBeCloseTo(0.9, 3)

    // Single undo restores both the layer trim and the original timeline
    tab.undo()
    expect(tab.design().nodes['hero']?.props.motion).toBeUndefined()
    expect(tab.design().frames['story']?.timeline).toBeUndefined()

    // Re-apply trim to 0.9s, then drag right handle back up to 2.4s -> expands frame duration back up to 2.4s
    tab.run('node.setTrim', { id: 'hero', trimEnd: 0.9 })
    expect(tab.design().frames['story']?.timeline?.duration).toBeCloseTo(0.9, 3)
    tab.run('node.setTrim', { id: 'hero', trimEnd: 2.4 })
    expect(tab.design().frames['story']?.timeline?.duration).toBeCloseTo(2.4, 3)

    // Trimming below MIN_TIMELINE_DURATION (0.3s) clamps frame duration at 0.5s
    tab.run('node.setTrim', { id: 'hero', trimEnd: 0.3 })
    expect(tab.design().frames['story']?.timeline?.duration).toBeCloseTo(0.5, 3)

    // Adding a second untrimmed layer on 'story' prevents shrinking when trimming 'hero'
    tab.run('frame.setTimeline', { frameId: 'story', duration: 5 })
    const secondId = tab.run('node.create', {
      parentId: 'story',
      layer: {
        type: 'graphic',
        name: 'Backdrop',
        props: {
          x: 0,
          y: 0,
          width: 1080,
          height: 1920,
          shape: { kind: 'rect' },
          fills: [{ type: 'solid', color: '#EEEEEEFF' }],
        },
      },
    })
    tab.run('node.setTrim', { id: 'hero', trimEnd: 1.2 })
    expect(tab.design().frames['story']?.timeline?.duration).toBe(5)

    // Trimming the second layer to 2.1s now means EVERY visible layer is trimmed -> shrinks frame to max(1.2, 2.1) = 2.1s
    tab.run('node.setTrim', { id: secondId, trimEnd: 2.1 })
    expect(tab.design().frames['story']?.timeline?.duration).toBeCloseTo(2.1, 3)

    // Adding a 3.5s audio clip expands to 3.5s; deleting the audio clip shrinks back to 2.1s
    tab.run('frame.upsertAudioClip', {
      frameId: 'story',
      clip: { id: 'aud1', assetId: 'a1', name: 'Chime', start: 0, duration: 3.5 },
    })
    expect(tab.design().frames['story']?.timeline?.duration).toBeCloseTo(3.5, 3)
    tab.run('frame.deleteAudioClip', { frameId: 'story', clipId: 'aud1' })
    expect(tab.design().frames['story']?.timeline?.duration).toBeCloseTo(2.1, 3)

    // Deleting the longer layer shrinks frame to the remaining layer's 1.2s in 1 atomic undo step
    tab.run('node.delete', { ids: [secondId] })
    expect(tab.design().frames['story']?.timeline?.duration).toBeCloseTo(1.2, 3)
    tab.undo()
    expect(tab.design().frames['story']?.timeline?.duration).toBeCloseTo(2.1, 3)
    tab.destroy()
  })

  it('auto-shrinks all child clips (transform, enter, loop, exit) and motion path when trimming a layer shorter', () => {
    const tab = openSession(openTestStore(singleLayerDesign()))
    tab.run('node.setMotion', {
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
    expect(tab.design().frames['story']?.timeline?.duration).toBeCloseTo(1.0, 3)

    // Right-trim layer from 1.0s -> 0.6s: every clip & path shrinks inside [0, 0.6], and frame shrinks to 0.6s atomically
    const beforeMotion = tab.design().nodes['hero']?.props.motion
    expect(beforeMotion).toBeDefined()
    const preview = adjustMotionForTrim(beforeMotion?.clips ?? [], beforeMotion?.path, 0, 1.0, 0, 0.6, 1.0)
    tab.run('node.setTrim', { id: 'hero', trimEnd: 0.6 })
    const afterRight = tab.design().nodes['hero']?.props.motion
    expect(afterRight?.trimEnd).toBeCloseTo(0.6, 3)
    expect(afterRight?.clips).toEqual(preview.clips)
    expect(afterRight?.path).toEqual(preview.path)
    expect(afterRight?.clips.find((c) => c.id === 'tr')).toMatchObject({ start: 0, duration: 0.6 })
    expect(afterRight?.clips.find((c) => c.id === 'en')).toMatchObject({ start: 0.2, duration: 0.4 })
    expect(afterRight?.clips.find((c) => c.id === 'lp')).toMatchObject({ start: 0, duration: 0.6, end: 0.6 })
    expect(afterRight?.clips.find((c) => c.id === 'ex')).toMatchObject({ start: 0.2, duration: 0.4 })
    expect(afterRight?.path).toMatchObject({ start: 0, duration: 0.6 })
    expect(tab.design().frames['story']?.timeline?.duration).toBeCloseTo(0.6, 3)

    // Left-trim layer from 0.0s -> 0.25s ([0.25, 0.6], span 0.35s): every clip & path shrinks inside [0.25, 0.6]
    tab.run('node.setTrim', { id: 'hero', trimStart: 0.25, trimEnd: 0.6 })
    const afterLeft = tab.design().nodes['hero']?.props.motion
    expect(afterLeft?.clips.find((c) => c.id === 'tr')).toMatchObject({ start: 0.25, duration: 0.35 })
    expect(afterLeft?.clips.find((c) => c.id === 'en')).toMatchObject({ start: 0.25, duration: 0.35 })
    expect(afterLeft?.clips.find((c) => c.id === 'lp')).toMatchObject({ start: 0.25, duration: 0.35, end: 0.6 })
    expect(afterLeft?.clips.find((c) => c.id === 'ex')).toMatchObject({ start: 0.25, duration: 0.35 })
    expect(afterLeft?.path).toMatchObject({ start: 0.25, duration: 0.35 })

    // Two undos restore full 1.0s layer, clips, path, and frame atomically
    tab.undo()
    tab.undo()
    const restored = tab.design().nodes['hero']?.props.motion
    expect(restored?.trimEnd).toBeCloseTo(1.0, 3)
    expect(restored?.clips.find((c) => c.id === 'tr')?.duration).toBeCloseTo(0.7, 3)
    expect(restored?.path?.duration).toBeCloseTo(0.9, 3)
    expect(tab.design().frames['story']?.timeline?.duration).toBeCloseTo(1.0, 3)
    tab.destroy()
  })

  it('keeps frame duration >= layer trimEnd on expand (4.0s -> 4.5s) and clamps overflowing layers on frame.setTimeline clear/edit', () => {
    const tab = openSession(openTestStore(singleLayerDesign()))
    // Trim sole layer to 4.0s -> frame shrinks to 4.0s
    tab.run('node.setTrim', { id: 'hero', trimStart: null, trimEnd: 4.0 })
    expect(tab.design().frames['story']?.timeline?.duration).toBeCloseTo(4.0, 3)
    expect(tab.design().nodes['hero']?.props.motion?.trimEnd).toBeCloseTo(4.0, 3)

    // Stretch right handle past 4.0s to 4.5s -> frame duration MUST expand atomically to 4.5s
    tab.run('node.setTrim', { id: 'hero', trimStart: null, trimEnd: 4.5 })
    expect(tab.design().frames['story']?.timeline?.duration).toBeCloseTo(4.5, 3)
    expect(tab.design().nodes['hero']?.props.motion?.trimEnd).toBeCloseTo(4.5, 3)

    // Stretch to 8.0s then clear timeline back to default 5.0s -> layer trimEnd clamps to 5.0s cleanly
    tab.run('node.setTrim', { id: 'hero', trimStart: null, trimEnd: 8.0 })
    expect(tab.design().frames['story']?.timeline?.duration).toBeCloseTo(8.0, 3)
    tab.run('frame.setTimeline', { frameId: 'story', clear: true })
    expect(tab.design().frames['story']?.timeline).toBeUndefined()
    expect(tab.design().nodes['hero']?.props.motion?.trimEnd).toBeCloseTo(5.0, 3)
    tab.destroy()
  })

  it('composes sequential animation and timeline commands cleanly inside session.batch()', () => {
    const tab = openSession(openTestStore(singleLayerDesign()))
    tab.batch(() => {
      tab.run('frame.setTimeline', { frameId: 'story', duration: 8, fps: 60, loop: true })
      tab.run('frame.upsertAudioClip', {
        frameId: 'story',
        clip: { id: 'a1', assetId: 'aud-1', name: 'Music', start: 0, duration: 4 },
      })
      tab.run('frame.upsertAudioClip', {
        frameId: 'story',
        clip: { id: 'a2', assetId: 'aud-2', name: 'VO', start: 2, duration: 3 },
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
    const tl = tab.design().frames['story']?.timeline
    expect(tl?.duration).toBeCloseTo(10, 3)
    expect(tl?.fps).toBe(60)
    expect(tl?.loop).toBe(true)
    expect(tl?.audio?.map((a) => a.id)).toEqual(['a1', 'a2'])
    expect(tab.design().nodes['hero']?.props.motion?.clips.map((c) => c.id)).toEqual(['c1', 'c2'])

    // Deleting two audio clips and clearing then adding a motion clip in one batch preserves live store state
    tab.batch(() => {
      tab.run('frame.deleteAudioClip', { frameId: 'story', clipId: 'a1' })
      tab.run('frame.deleteAudioClip', { frameId: 'story', clipId: 'a2' })
      tab.run('node.setMotion', { ids: ['hero'], motion: null })
      tab.run('node.upsertClip', {
        id: 'hero',
        clip: { id: 'c3', kind: 'enter', style: 'popIn', start: 0, duration: 0.6 },
      })
    })
    expect(tab.design().frames['story']?.timeline?.audio).toBeUndefined()
    expect(tab.design().nodes['hero']?.props.motion?.clips.map((c) => c.id)).toEqual(['c3'])
    tab.destroy()
  })

  it('validates single-sided trims, partial video trims, path start expansion, and preserves user-extended duration on audio add', () => {
    const base = singleLayerDesign()
    const baseHero = base.nodes['hero']
    if (!baseHero || baseHero.type !== 'graphic') throw new Error('expected graphic hero fixture')
    const design: DesignInput = {
      ...base,
      nodes: {
        hero: {
          ...baseHero,
          props: {
            ...baseHero.props,
            fills: [{ type: 'video', assetId: 'vid-1', sourceStart: 2, sourceEnd: 8 }],
          },
        },
      },
    }
    const tab = openSession(openTestStore(design))
    // Single-sided trimEnd < MIN_TRIM_SPAN and trimStart past frame end are refused
    expect(() => tab.run('node.setTrim', { id: 'hero', trimEnd: 0.01 })).toThrow(CommandError)
    expect(() => tab.run('node.setTrim', { id: 'hero', trimStart: 4.98 })).toThrow(CommandError)
    // Partial video trim against existing sourceStart/sourceEnd is refused
    expect(() => tab.run('node.setTrim', { id: 'hero', sourceStart: 9 })).toThrow(CommandError)
    expect(() => tab.run('node.setTrim', { id: 'hero', sourceEnd: 1.5 })).toThrow(CommandError)

    // Motion path starting before trimStart expands trimStart cleanly
    tab.run('node.setMotion', {
      ids: ['hero'],
      motion: {
        trimStart: 2,
        trimEnd: 4,
        clips: [],
        path: {
          points: [
            { x: 0, y: 0 },
            { x: 100, y: 0 },
          ],
          start: 0.5,
          duration: 2,
        },
      },
    })
    expect(tab.design().nodes['hero']?.props.motion?.trimStart).toBeCloseTo(0.5, 3)

    // User extends frame duration to 10s; adding a shorter 3s audio clip does NOT collapse frame duration
    tab.run('frame.setTimeline', { frameId: 'story', duration: 10 })
    tab.run('frame.upsertAudioClip', {
      frameId: 'story',
      clip: { id: 'aud-short', assetId: 'a1', name: 'SFX', start: 0, duration: 3 },
    })
    expect(tab.design().frames['story']?.timeline?.duration).toBe(10)
    tab.destroy()
  })
})
