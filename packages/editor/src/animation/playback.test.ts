import { describe, expect, it, vi } from 'vitest'

import { Design, type DesignInput, parseDesign } from '@dazbee/schema'

import type { Frame } from '../canvas/frames.ts'
import type { Motion } from '../canvas/view.ts'
import { testEditor } from '../test-editor.ts'
import { editorPlayback } from './playback.ts'

describe('playback', () => {
  function fakeHarness() {
    const parsed = parseDesign({
      meta: { designId: 'd-play', name: 'Playback Test' },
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
          timeline: { duration: 2, fps: 30, loop: false },
        },
        f2: {
          pageId: 'p1',
          name: 'Story',
          width: 1000,
          height: 1920,
          x: 1200,
          y: 0,
          fills: [{ type: 'solid', color: '#FFFFFFFF' }],
          order: 'a1',
          timeline: { duration: 1, fps: 30, loop: false },
        },
      },
      nodes: {
        s1: {
          type: 'graphic',
          parentId: 'f1',
          link: 'lk1',
          index: 'a0',
          name: 'Scene 1',
          props: {
            x: 100,
            y: 100,
            width: 200,
            height: 200,
            shape: { kind: 'rect' },
            fills: [{ type: 'solid', color: '#FF0000FF' }],
            motion: {
              trimStart: 0,
              trimEnd: 1,
              clips: [{ id: 'c1', kind: 'enter', style: 'fadeIn', start: 0, duration: 0.4 }],
            },
          },
        },
        s2: {
          type: 'graphic',
          parentId: 'f1',
          link: 'lk2',
          index: 'a1',
          name: 'Scene 2',
          props: {
            x: 100,
            y: 400,
            width: 200,
            height: 200,
            shape: { kind: 'rect' },
            fills: [{ type: 'solid', color: '#0000FFFF' }],
            motion: {
              trimStart: 1,
              trimEnd: 2,
              clips: [{ id: 'c2', kind: 'enter', style: 'popIn', start: 1, duration: 0.4 }],
            },
          },
        },
        s3: {
          type: 'graphic',
          parentId: 'f2',
          link: 'lk1',
          index: 'a0',
          name: 'Story Hero',
          props: {
            x: 100,
            y: 100,
            width: 200,
            height: 200,
            shape: { kind: 'rect' },
            fills: [{ type: 'solid', color: '#00FF00FF' }],
            motion: {
              clips: [{ id: 'c3', kind: 'enter', style: 'slideIn', start: 0, duration: 0.5 }],
            },
          },
        },
      },
    })
    if (!parsed.success) throw new Error(parsed.errors.join('\n'))
    const design = parsed.design
    let activeFrames: Frame[] = [
      { id: 'f1', x: 0, y: 0, width: 1000, height: 1000, name: 'Square', pageId: 'p1' },
      { id: 'f2', x: 1200, y: 0, width: 1000, height: 1920, name: 'Story', pageId: 'p1' },
    ]
    const showArea = vi.fn()
    const redraw = vi.fn()
    let rafCallback: ((at: number) => void) | null = null
    let clockMs = 0
    const motion: Motion = {
      nextFrame: (run) => {
        rafCallback = run
        return () => {
          if (rafCallback === run) rafCallback = null
        }
      },
      reduced: () => false,
    }
    const ac = new AbortController()
    const playback = editorPlayback({
      view: {
        design: () => design,
        frames: () => activeFrames,
        frameOf: (id) => activeFrames.find((f) => f.id === id),
        camera: () => ({ x: 0, y: 0, zoom: 0.5 }),
        viewport: () => ({ width: 800, height: 600 }),
        insets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
        showArea,
        redraw,
      },
      motion,
      signal: ac.signal,
      now: () => clockMs,
    })
    const stepMs = (ms: number) => {
      clockMs += ms
      const cb = rafCallback
      rafCallback = null
      cb?.(clockMs)
    }
    const setFrames = (next: Frame[]) => {
      activeFrames = next
    }
    return { playback, stepMs, showArea, redraw, setFrames, signal: ac.signal, destroy: () => ac.abort() }
  }

  describe('editorPlayback', () => {
    it('transitions cleanly across edit, playing, pausedLive, and scrubbing modes', () => {
      const { playback, stepMs, destroy } = fakeHarness()
      expect(playback.mode()).toBe('edit')
      expect(playback.time()).toBe(0)

      playback.play()
      expect(playback.mode()).toBe('playing')
      stepMs(0) // initialize rAF baseline
      stepMs(50) // +0.05s
      expect(playback.time()).toBeCloseTo(0.05, 4)

      playback.pause()
      expect(playback.mode()).toBe('pausedLive')
      expect(playback.isLive()).toBe(true)

      playback.returnToEdit()
      expect(playback.mode()).toBe('edit')
      expect(playback.isLive()).toBe(false)

      playback.seek(0.75, 'scrubbing')
      expect(playback.mode()).toBe('scrubbing')
      expect(playback.time()).toBeCloseTo(0.75, 4)
      playback.endScrub()
      expect(playback.mode()).toBe('pausedLive')
      destroy()
    })

    it('plays animated frames sequentially in Play All mode and glides off-screen frames into view', () => {
      const { playback, stepMs, showArea, destroy } = fakeHarness()
      playback.setActiveFrame('f1')
      playback.play('all')
      stepMs(0)
      // Advance past f1's 2s duration (25 steps × 100ms clamped dt)
      for (let i = 0; i < 22; i++) stepMs(100)
      expect(playback.activeFrameId()).toBe('f2')
      expect(playback.time()).toBeLessThan(0.5)
      expect(showArea).toHaveBeenCalledWith({ x: 1200, y: 0, width: 1000, height: 1920 })

      // Advance past f2's 1s duration with loop=false -> resets clock to 00:00.00 and returns cleanly to edit mode
      for (let i = 0; i < 15; i++) stepMs(100)
      expect(playback.mode()).toBe('edit')
      expect(playback.time()).toBe(0)
      destroy()
    })

    it('returns clock to 00:00 and settles to edit mode on playback completion, jumpStart, and scrub/step to 0', () => {
      const { playback, stepMs, destroy } = fakeHarness()
      playback.setActiveFrame('f1')
      playback.play('frame')
      stepMs(0)
      // Advance past f1's 2s duration with loop=false -> resets to 0.00 in edit mode (layers visible!)
      for (let i = 0; i < 25; i++) stepMs(100)
      expect(playback.mode()).toBe('edit')
      expect(playback.time()).toBe(0)

      // jumpStart while playing resets to 0.00 in edit mode (never stuck in pausedLive at t=0!)
      playback.play('frame')
      stepMs(0)
      stepMs(100)
      expect(playback.time()).toBeCloseTo(0.1, 4)
      playback.jumpStart()
      expect(playback.mode()).toBe('edit')
      expect(playback.time()).toBe(0)

      // Scrubbing to 0.00 and releasing settles to edit mode so enter-animated layers never vanish at 0.00
      playback.seek(0, 'scrubbing')
      expect(playback.mode()).toBe('scrubbing')
      playback.endScrub()
      expect(playback.mode()).toBe('edit')
      expect(playback.time()).toBe(0)

      // Stepping back to 0.00 settles cleanly to edit mode
      playback.seek(1 / 30, 'pausedLive')
      expect(playback.mode()).toBe('pausedLive')
      playback.stepFrame(-1)
      expect(playback.mode()).toBe('edit')
      expect(playback.time()).toBe(0)

      // Switching active frames while paused resets cleanly to edit mode at 0.00
      playback.seek(0.5, 'pausedLive')
      playback.setActiveFrame('f2')
      expect(playback.mode()).toBe('edit')
      expect(playback.time()).toBe(0)

      // Switching active frames mid-playback stops the old frame and settles cleanly to edit mode at 0.00
      playback.play('frame')
      stepMs(0)
      stepMs(100)
      expect(playback.isPlaying()).toBe(true)
      expect(playback.time()).toBeCloseTo(0.1, 4)
      playback.setActiveFrame('f1')
      expect(playback.activeFrameId()).toBe('f1')
      expect(playback.isPlaying()).toBe(false)
      expect(playback.mode()).toBe('edit')
      expect(playback.time()).toBe(0)
      destroy()
    })

    it('auto-jumps playhead into active span on focusLayer and isolates hover previews', () => {
      const { playback, stepMs, destroy } = fakeHarness()
      expect(playback.time()).toBe(0)
      playback.focusLayer('f1', 's2')
      // s2 has trimStart=1, enter popIn duration=0.4 -> settled time = 1.4s
      expect(playback.time()).toBeCloseTo(1.4, 4)
      expect(playback.mode()).toBe('edit')

      playback.startHoverPreview('f1', 's1', {
        id: 'h1',
        kind: 'enter',
        style: 'fadeIn',
        start: 0,
        duration: 0.5,
        ease: 'none',
        holdBefore: true,
      })
      expect(playback.hoverPreview()?.layerId).toBe('s1')
      stepMs(0)
      stepMs(100)
      expect(playback.hoverPreview()?.layerId).toBe('s1')
      // Single-shot hover preview auto-terminates after duration + brief settle instead of looping infinitely
      for (let i = 0; i < 10; i++) stepMs(100)
      expect(playback.hoverPreview()).toBeNull()
      destroy()
    })

    it('ignores non-finite seek values (NaN / Infinity) without corrupting playhead time', () => {
      const { playback, destroy } = fakeHarness()
      playback.seek(0.6, 'pausedLive')
      expect(playback.time()).toBeCloseTo(0.6, 4)
      expect(playback.mode()).toBe('pausedLive')

      playback.seek(Number.NaN, 'scrubbing')
      playback.seek(Number.POSITIVE_INFINITY, 'scrubbing')
      playback.seek(Number.NEGATIVE_INFINITY, 'edit')
      expect(playback.time()).toBeCloseTo(0.6, 4)
      expect(playback.mode()).toBe('pausedLive')
      destroy()
    })

    it('handles active-frame deletion mid-playback by resetting to 0 on fallback frame or stopping cleanly', () => {
      const { playback, stepMs, setFrames, destroy } = fakeHarness()
      playback.setActiveFrame('f1')
      playback.play('frame')
      stepMs(0)
      stepMs(100)
      stepMs(100)
      expect(playback.time()).toBeCloseTo(0.2, 4)

      // Delete f1 while f2 remains -> switches to f2 at time=0.
      setFrames([{ id: 'f2', x: 1200, y: 0, width: 1000, height: 1920, name: 'Story', pageId: 'p1' }])
      stepMs(50)
      expect(playback.activeFrameId()).toBe('f2')
      expect(playback.time()).toBe(0)
      expect(playback.mode()).toBe('playing')

      // Advance f2, then delete last frame -> stops cleanly in edit mode (never pausedLive with no frame).
      stepMs(80)
      expect(playback.time()).toBeCloseTo(0.08, 4)
      setFrames([])
      stepMs(50)
      expect(playback.activeFrameId()).toBeNull()
      expect(playback.mode()).toBe('edit')
      expect(playback.time()).toBe(0)
      destroy()
    })

    it('keeps advancing playback smoothly when startHoverPreview runs during playback and removes signal listener on destroy', () => {
      const { playback, stepMs, signal } = fakeHarness()
      const removeSpy = vi.spyOn(signal, 'removeEventListener')
      playback.setActiveFrame('f1')
      playback.play('frame')
      stepMs(0)
      stepMs(50)
      expect(playback.time()).toBeCloseTo(0.05, 4)

      // Starting a hover preview mid-playback must NOT reset lastTickAt (which would stall dt to 0).
      playback.startHoverPreview('f1', 's1', {
        id: 'h2',
        kind: 'enter',
        style: 'fadeIn',
        start: 0,
        duration: 0.4,
        ease: 'none',
        holdBefore: true,
      })
      stepMs(50)
      expect(playback.time()).toBeCloseTo(0.1, 4)

      playback.destroy()
      expect(removeSpy).toHaveBeenCalledWith('abort', expect.any(Function))
    })
  })
})

describe('playback-readonly', () => {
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
})
