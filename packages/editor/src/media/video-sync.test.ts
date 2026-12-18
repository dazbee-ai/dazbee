import { afterEach, describe, expect, it, vi } from 'vitest'

import type { CanvasKit } from '@dazbee/canvaskit'
import { type Design, type DesignInput, parseDesign } from '@dazbee/schema'

import type { PlaybackMode, PlaybackSpeed } from '../animation/playback.ts'
import { editorVideoSync } from './video-sync.ts'

describe('video-sync', () => {
  function designOf(input: DesignInput): Design {
    const parsed = parseDesign(input)
    if (!parsed.success) throw new Error(parsed.errors.join('\n'))
    return parsed.design
  }

  function fakePlayback(initial: { mode?: PlaybackMode; time?: number; speed?: PlaybackSpeed } = {}) {
    const mode: PlaybackMode = initial.mode ?? 'edit'
    let time = initial.time ?? 0
    const speed: PlaybackSpeed = initial.speed ?? 1
    const changeListeners = new Set<() => void>()
    const tickListeners = new Set<(timeSec: number, activeFrame: string | null) => void>()
    return {
      api: {
        mode: () => mode,
        time: () => time,
        speed: () => speed,
        activeFrameId: () => 'f1',
        onChange: (fn: () => void) => {
          changeListeners.add(fn)
          return () => {
            changeListeners.delete(fn)
          }
        },
        onTick: (fn: (timeSec: number, activeFrame: string | null) => void) => {
          tickListeners.add(fn)
          return () => {
            tickListeners.delete(fn)
          }
        },
      },
      tick(nextTime: number) {
        time = nextTime
        for (const fn of tickListeners) fn(nextTime, 'f1')
      },
      counts: () => ({ changes: changeListeners.size, ticks: tickListeners.size }),
    }
  }

  interface FakeVideoElement {
    muted: boolean
    playsInline: boolean
    preload: string
    crossOrigin: string
    src: string
    duration: number
    videoWidth: number
    readyState: number
    playbackRate: number
    paused: boolean
    currentTime: number
    currentTimeSets: number[]
    onloadedmetadata: (() => void) | null
    onerror: (() => void) | null
    pause: ReturnType<typeof vi.fn>
    play: ReturnType<typeof vi.fn>
    load: ReturnType<typeof vi.fn>
    removeAttribute: ReturnType<typeof vi.fn>
    addEventListener: (ev: string, fn: () => void, opts?: { once?: boolean }) => void
    removeEventListener: (ev: string, fn: () => void) => void
    emit: (ev: string) => void
  }

  function makeFakeVideo(): FakeVideoElement {
    const listeners = new Map<string, Set<() => void>>()
    let curTime = 0
    const currentTimeSets: number[] = []
    const video: FakeVideoElement = {
      muted: false,
      playsInline: false,
      preload: '',
      crossOrigin: '',
      src: '',
      duration: 10,
      videoWidth: 640,
      readyState: 4,
      playbackRate: 1,
      paused: true,
      get currentTime() {
        return curTime
      },
      set currentTime(v: number) {
        curTime = v
        currentTimeSets.push(v)
      },
      currentTimeSets,
      onloadedmetadata: null,
      onerror: null,
      pause: vi.fn(() => {
        video.paused = true
      }),
      play: vi.fn(() => {
        video.paused = false
        return Promise.resolve()
      }),
      load: vi.fn(),
      removeAttribute: vi.fn((attr: string) => {
        if (attr === 'src') video.src = ''
      }),
      addEventListener(ev, fn) {
        let set = listeners.get(ev)
        if (!set) listeners.set(ev, (set = new Set()))
        set.add(fn)
      },
      removeEventListener(ev, fn) {
        listeners.get(ev)?.delete(fn)
      },
      emit(ev) {
        for (const fn of [...(listeners.get(ev) ?? [])]) fn()
      },
    }
    return video
  }

  const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  describe('editorVideoSync', () => {
    it('unsubscribes and releases decoder resources on direct destroy(), ignores late events, and avoids ended-layer seek storms', async () => {
      const createdVideos: FakeVideoElement[] = []
      vi.stubGlobal('document', {
        createElement: (tag: string) => {
          if (tag === 'video') {
            const v = makeFakeVideo()
            createdVideos.push(v)
            return v
          }
          return { width: 0, height: 0, getContext: () => null }
        },
      })
      vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:mock-video')
      vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})

      const d = designOf({
        meta: { designId: 'd-vid', name: 'Video Test' },
        pages: { p1: { name: 'P1', order: 'a0' } },
        frames: {
          f1: {
            pageId: 'p1',
            name: 'Frame',
            width: 1000,
            height: 1000,
            x: 0,
            y: 0,
            order: 'a0',
            timeline: { duration: 5, fps: 30, loop: false },
          },
        },
        nodes: {
          vid: {
            type: 'graphic',
            parentId: 'f1',
            link: 'vid',
            index: 'a0',
            name: 'Vid',
            props: {
              x: 0,
              y: 0,
              width: 500,
              height: 500,
              shape: { kind: 'rect' },
              fills: [{ type: 'video', assetId: 'v1', sourceStart: 0, loop: true }],
              motion: { trimStart: 0, trimEnd: 1.5, clips: [] },
            },
          },
        },
      })

      const pb = fakePlayback({ mode: 'playing', time: 0.5 })
      const onFrameReady = vi.fn()
      const ac = new AbortController()
      const sync = editorVideoSync({
        ck: {} as CanvasKit,
        design: () => d,
        playback: pb.api,
        assetBytes: async () => new Uint8Array([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70]),
        onFrameReady,
        signal: ac.signal,
      })

      expect(pb.counts()).toEqual({ changes: 1, ticks: 1 })
      sync.sync()
      await flush()
      const mainVideo = createdVideos[0] as FakeVideoElement
      mainVideo.emit('loadeddata')
      expect(onFrameReady).toHaveBeenCalledTimes(1)

      // Advance playhead past trimEnd (1.5s) across 10 ticks -> parks once at 1.5s, zero 30 Hz seek storm!
      mainVideo.currentTimeSets.length = 0
      for (let i = 0; i < 10; i++) pb.tick(1.6 + i * 0.1)
      expect(mainVideo.currentTimeSets).toEqual([1.5])

      // Start a filmstrip probe while alive, then destroy directly -> probe aborts & tears down cleanly.
      sync.filmstrip('v1', 4)
      const probeVideo = createdVideos[1] as FakeVideoElement
      sync.destroy()
      await flush()

      // Direct destroy unsubscribed both playback listeners and released decoder resources.
      expect(pb.counts()).toEqual({ changes: 0, ticks: 0 })
      expect(mainVideo.removeAttribute).toHaveBeenCalledWith('src')
      expect(mainVideo.load).toHaveBeenCalled()
      expect(probeVideo.removeAttribute).toHaveBeenCalledWith('src')
      expect(probeVideo.load).toHaveBeenCalled()

      // Late loadeddata/seeked after destroy must NOT trigger onFrameReady.
      const callsBefore = onFrameReady.mock.calls.length
      mainVideo.emit('seeked')
      mainVideo.emit('loadeddata')
      expect(onFrameReady).toHaveBeenCalledTimes(callsBefore)
    })
  })
})
