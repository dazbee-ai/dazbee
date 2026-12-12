// Reviewer read-only playback hardening test: verifies a view-only editor core can play, scrub,
// step frames, and open/collapse the timeline while refusing every motion/timeline write command.
import { describe, expect, it } from 'vitest'

import { Design, type DesignInput } from '@dazbee/schema'

import { testEditor } from '../test-editor.ts'

const ANIMATED_DESIGN: DesignInput = {
  meta: { designId: 'ro-1', name: 'Review Motion' },
  pages: { p1: { name: 'Page 1', order: 'a0' } },
  frames: {
    f1: {
      pageId: 'p1',
      name: 'Square',
      order: 'a0',
      x: 0,
      y: 0,
      width: 600,
      height: 600,
      timeline: {
        duration: 4,
        fps: 30,
        loop: true,
        audio: [
          {
            id: 'aud1',
            assetId: 'track-1',
            name: 'Beat',
            lane: 0,
            start: 0,
            duration: 4,
            sourceStart: 0,
            volume: 1,
            fadeIn: 0,
            fadeOut: 0,
          },
        ],
      },
    },
    f2: {
      pageId: 'p1',
      name: 'Story',
      order: 'a1',
      x: 700,
      y: 0,
      width: 600,
      height: 1000,
    },
  },
  nodes: {
    hero: {
      type: 'graphic',
      parentId: 'f1',
      name: 'Hero',
      link: 'hero-link',
      index: 'a0',
      props: {
        x: 100,
        y: 100,
        width: 200,
        height: 200,
        shape: { kind: 'rect' },
        fills: [{ type: 'solid', color: '#6C47FFFF' }],
        motion: {
          clips: [{ id: 'c1', kind: 'enter', style: 'fadeIn', start: 0, duration: 0.6, ease: 'power3.out' }],
        },
      },
    },
    heroCopy: {
      type: 'graphic',
      parentId: 'f2',
      name: 'Hero',
      link: 'hero-link',
      index: 'a0',
      props: {
        x: 100,
        y: 100,
        width: 200,
        height: 200,
        shape: { kind: 'rect' },
        fills: [{ type: 'solid', color: '#6C47FFFF' }],
      },
    },
  },
}

describe('Reviewer read-only playback', () => {
  it('allows full timeline scrubbing, playback, stepping, and drawer toggle while refusing every motion write command', async () => {
    const { core, end } = await testEditor(ANIMATED_DESIGN, {
      access: { readOnly: () => true, quiet: () => true, onChange: () => () => {} },
    })
    try {
      const before = JSON.stringify(core.design())

      // View-only transport & timeline controls work freely
      expect(core.actionReady('toggleTimeline')).toBe(true)
      core.perform('toggleTimeline')
      expect(core.playback.timelineOpen()).toBe(true)

      core.playback.setActiveFrame('f1')
      expect(core.actionReady('stepFrameForward')).toBe(true)
      core.perform('stepFrameForward')
      expect(core.playback.time()).toBeCloseTo(1 / 30, 5)
      expect(core.playback.isLive()).toBe(true)

      core.playback.seek(1.5)
      expect(core.playback.time()).toBeCloseTo(1.5, 5)
      expect(core.actionReady('stepFrameBack')).toBe(true)
      core.perform('stepFrameBack')
      expect(core.playback.time()).toBeCloseTo(1.5 - 1 / 30, 4)

      expect(core.actionReady('jumpTimelineStart')).toBe(true)
      core.perform('jumpTimelineStart')
      expect(core.playback.time()).toBe(0)

      core.perform('playPause')
      expect(core.playback.isPlaying()).toBe(true)
      core.perform('playPause')
      expect(core.playback.isPlaying()).toBe(false)

      // Every motion/timeline/audio write command is refused on a Reviewer's read-only session
      const writeAttempts: Array<() => void> = [
        () => core.session.run('node.setMotion', { ids: ['hero'], motion: { clips: [] } }),
        () =>
          core.session.run('node.upsertClip', {
            id: 'hero',
            clip: { id: 'c2', kind: 'loop', style: 'pulse', start: 0.6, duration: 1, ease: 'sine.inOut' },
          }),
        () => core.session.run('node.deleteClip', { id: 'hero', clipId: 'c1' }),
        () => core.session.run('node.reorderClips', { id: 'hero', clipIds: ['c1'] }),
        () => core.session.run('node.setTrim', { id: 'hero', trimStart: 0.5, trimEnd: 3 }),
        () => core.session.run('node.copyMotionToLinked', { ids: ['hero'] }),
        () => core.session.run('frame.setTimeline', { frameId: 'f1', duration: 8 }),
        () => core.session.run('frame.copyTimelineToLinked', { frameId: 'f1' }),
        () => core.session.run('frame.applyChoreography', { frameId: 'f1', style: 'energetic' }),
        () =>
          core.session.run('frame.upsertAudioClip', {
            frameId: 'f1',
            clip: {
              id: 'aud2',
              assetId: 'b',
              name: 'VO',
              lane: 1,
              start: 0,
              duration: 2,
              sourceStart: 0,
              volume: 1,
              fadeIn: 0,
              fadeOut: 0,
            },
          }),
        () => core.session.run('frame.deleteAudioClip', { frameId: 'f1', clipId: 'aud1' }),
      ]
      for (const attempt of writeAttempts) {
        attempt()
        expect(JSON.stringify(core.design())).toBe(before)
      }

      // Design remained byte-for-byte untouched
      expect(Design.safeParse(core.design()).success).toBe(true)
    } finally {
      end()
    }
  })

  it('stops playback and resets to edit mode at 00:00 when picking another frame or selecting a layer in another frame', async () => {
    const { core, end } = await testEditor(ANIMATED_DESIGN)
    try {
      core.playback.setActiveFrame('f1')
      core.playback.play('frame')
      expect(core.playback.isPlaying()).toBe(true)

      core.pickFrame('f2')
      expect(core.playback.activeFrameId()).toBe('f2')
      expect(core.playback.isPlaying()).toBe(false)
      expect(core.playback.mode()).toBe('edit')
      expect(core.playback.time()).toBe(0)

      core.playback.play('frame')
      expect(core.playback.isPlaying()).toBe(true)

      core.select(['hero'])
      expect(core.playback.activeFrameId()).toBe('f1')
      expect(core.playback.isPlaying()).toBe(false)
      expect(core.playback.mode()).toBe('edit')
      expect(core.playback.time()).toBe(0)
    } finally {
      end()
    }
  })
})
