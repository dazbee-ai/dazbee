import { afterEach, describe, expect, it, vi } from 'vitest'

import { type Design, type DesignInput, parseDesign } from '@dazbee/schema'

import type { PlaybackMode, PlaybackSpeed } from '../animation/playback.ts'
import { editorAudioMixer } from './audio-mixer.ts'

describe('audio-mixer', () => {
  function designOf(input: DesignInput): Design {
    const parsed = parseDesign(input)
    if (!parsed.success) throw new Error(parsed.errors.join('\n'))
    return parsed.design
  }

  function fakePlayback(initial: { mode?: PlaybackMode; time?: number; speed?: PlaybackSpeed } = {}) {
    let mode: PlaybackMode = initial.mode ?? 'edit'
    const time = initial.time ?? 0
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
      setMode(next: PlaybackMode) {
        mode = next
        for (const fn of changeListeners) fn()
      },
      counts: () => ({ changes: changeListeners.size, ticks: tickListeners.size }),
    }
  }

  interface ScheduledStartCall {
    when: number
    offset: number
    duration: number
  }

  interface GainEvent {
    kind: 'set' | 'ramp'
    value: number
    time: number
  }

  function installFakeAudioContext(options: { initialState?: AudioContextState; bufferDuration?: number } = {}) {
    const started: ScheduledStartCall[] = []
    const gainEvents: GainEvent[][] = []
    let state: AudioContextState = options.initialState ?? 'running'
    let resolveResume: (() => void) | null = null
    const decodeResolvers = new Map<number, (buf: AudioBuffer) => void>()
    let decodeCounter = 0

    class FakeAudioContext {
      get state() {
        return state
      }
      currentTime = 10
      destination = {}
      resume = vi.fn(
        () =>
          new Promise<void>((resolve) => {
            resolveResume = () => {
              state = 'running'
              resolve()
            }
          }),
      )
      close = vi.fn(() => Promise.resolve())
      decodeAudioData = vi.fn(
        () =>
          new Promise<AudioBuffer>((resolve) => {
            const idx = ++decodeCounter
            decodeResolvers.set(idx, resolve)
          }),
      )
      createBufferSource = vi.fn(() => ({
        buffer: null as AudioBuffer | null,
        playbackRate: { value: 1 },
        loop: false,
        loopStart: 0,
        loopEnd: 0,
        connect: vi.fn(),
        disconnect: vi.fn(),
        stop: vi.fn(),
        start: vi.fn((when: number, offset: number, duration: number) => {
          started.push({ when, offset, duration })
        }),
      }))
      createGain = vi.fn(() => {
        const events: GainEvent[] = []
        gainEvents.push(events)
        return {
          gain: {
            setValueAtTime: vi.fn((value: number, time: number) => events.push({ kind: 'set', value, time })),
            linearRampToValueAtTime: vi.fn((value: number, time: number) => events.push({ kind: 'ramp', value, time })),
          },
          connect: vi.fn(),
          disconnect: vi.fn(),
        }
      })
    }

    vi.stubGlobal('AudioContext', FakeAudioContext)
    const makeBuffer = (dur = options.bufferDuration ?? 10) =>
      ({
        duration: dur,
        numberOfChannels: 1,
        length: 16,
        getChannelData: () => new Float32Array(16).fill(0.5),
      }) as unknown as AudioBuffer

    return {
      started,
      gainEvents,
      resolveResume: () => resolveResume?.(),
      resolveDecode: (idx: number, dur?: number) => decodeResolvers.get(idx)?.(makeBuffer(dur)),
      resolveAllDecodes: (dur?: number) => {
        for (const [idx, fn] of [...decodeResolvers]) {
          decodeResolvers.delete(idx)
          fn(makeBuffer(dur))
        }
      },
    }
  }

  const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  describe('editorAudioMixer', () => {
    it('unsubscribes on direct destroy(), clamps non-looping sourceEnd, normalizes overlapping fades, and applies live sync() edits', async () => {
      const fakeAudio = installFakeAudioContext({ initialState: 'running', bufferDuration: 10 })
      const makeDesign = (volume: number) =>
        designOf({
          meta: { designId: 'd-aud', name: 'Audio Test' },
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
              timeline: {
                duration: 8,
                fps: 30,
                loop: false,
                audio: [
                  {
                    id: 'a1',
                    assetId: 'clip1',
                    name: 'Music',
                    start: 0,
                    duration: 2,
                    sourceStart: 0,
                    volume,
                    fadeIn: 1.5,
                    fadeOut: 1.5,
                    playbackRate: 1,
                    loop: false,
                    muted: false,
                  },
                ],
              },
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
                width: 400,
                height: 400,
                shape: { kind: 'rect' },
                fills: [
                  {
                    type: 'video',
                    assetId: 'vid1',
                    sourceStart: 2,
                    sourceEnd: 5,
                    loop: false,
                    muted: false,
                    volume: 0.8,
                    playbackRate: 1,
                  },
                ],
              },
            },
          },
        })

      let d = makeDesign(1)
      const pb = fakePlayback({ mode: 'edit', time: 0 })
      const ac = new AbortController()
      const mixer = editorAudioMixer({
        design: () => d,
        playback: pb.api,
        assetBytes: async () => new Uint8Array(8),
        signal: ac.signal,
      })

      expect(pb.counts()).toEqual({ changes: 1, ticks: 1 })
      pb.setMode('playing')
      await flush()
      fakeAudio.resolveAllDecodes(10)
      await flush()

      // Non-looping VideoPaint (sourceStart=2, sourceEnd=5, frame dur=8) must clamp duration to 3s (not 8s)!
      const videoStart = fakeAudio.started.find((c) => c.offset === 2)
      expect(videoStart?.duration).toBeCloseTo(3, 4)

      // Overlapping fades (fadeIn=1.5 + fadeOut=1.5 > duration=2 -> scaled to 1s each) have monotonic timestamps!
      const musicGain = fakeAudio.gainEvents.find((ev) => ev.some((e) => e.kind === 'ramp' && e.value === 0))
      expect(musicGain).toBeDefined()
      const times = (musicGain ?? []).map((e) => e.time)
      for (let i = 1; i < times.length; i++) {
        expect(times[i] as number).toBeGreaterThanOrEqual(times[i - 1] as number)
      }

      // Live edit during playback via sync() immediately reschedules when volume changes.
      const startedBefore = fakeAudio.started.length
      d = makeDesign(0.4)
      mixer.sync()
      expect(fakeAudio.started.length).toBeGreaterThan(startedBefore)

      // Direct destroy unsubscribes playback listeners cleanly.
      mixer.destroy()
      expect(pb.counts()).toEqual({ changes: 0, ticks: 0 })
    })

    it('awaits suspended AudioContext.resume() with generation guard and deduplicates decode reschedules', async () => {
      const fakeAudio = installFakeAudioContext({ initialState: 'suspended', bufferDuration: 10 })
      const d = designOf({
        meta: { designId: 'd-susp', name: 'Suspended Audio' },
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
            timeline: {
              duration: 6,
              fps: 30,
              loop: false,
              audio: [
                {
                  id: 'c1',
                  assetId: 'a1',
                  name: 'A1',
                  start: 0,
                  duration: 5,
                  sourceStart: 0,
                  volume: 1,
                  fadeIn: 0,
                  fadeOut: 0,
                  playbackRate: 1,
                  loop: false,
                  muted: false,
                },
                {
                  id: 'c2',
                  assetId: 'a2',
                  name: 'A2',
                  start: 0,
                  duration: 5,
                  sourceStart: 0,
                  volume: 1,
                  fadeIn: 0,
                  fadeOut: 0,
                  playbackRate: 1,
                  loop: false,
                  muted: false,
                },
                {
                  id: 'c3',
                  assetId: 'a3',
                  name: 'A3',
                  start: 0,
                  duration: 5,
                  sourceStart: 0,
                  volume: 1,
                  fadeIn: 0,
                  fadeOut: 0,
                  playbackRate: 1,
                  loop: false,
                  muted: false,
                },
              ],
            },
          },
        },
        nodes: {},
      })

      const pb = fakePlayback({ mode: 'edit', time: 0 })
      const ac = new AbortController()
      const mixer = editorAudioMixer({
        design: () => d,
        playback: pb.api,
        assetBytes: async () => new Uint8Array(8),
        signal: ac.signal,
      })

      // Start playing while AudioContext is suspended -> must NOT start sources before resume() resolves.
      pb.setMode('playing')
      expect(fakeAudio.started).toHaveLength(0)

      // Pause before resume resolves -> stale resume must NOT start sources!
      pb.setMode('pausedLive')
      fakeAudio.resolveResume()
      await flush()
      expect(fakeAudio.started).toHaveLength(0)

      // Play again while running -> decode 3 tracks sequentially; deduplication prevents O(2^N) reschedules.
      pb.setMode('playing')
      await flush()
      fakeAudio.resolveDecode(1)
      await flush()
      fakeAudio.resolveDecode(2)
      await flush()
      fakeAudio.resolveDecode(3)
      await flush()
      // Track 1 starts on decode 1 (1), tracks 1+2 on decode 2 (+2 = 3), tracks 1+2+3 on decode 3 (+3 = 6).
      expect(fakeAudio.started).toHaveLength(6)

      mixer.destroy()
    })
  })
})
