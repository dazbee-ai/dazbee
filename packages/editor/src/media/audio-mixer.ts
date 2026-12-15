// Browser-only Web Audio API live mixer: decodes audio & video soundtracks, schedules synced playback
// with trims/volume/fades/speed, and computes downsampled peak waveforms for timeline audio lanes (ADR-0027).
import { descendants } from '@dazbee/doc'
import { type AudioClip, type Design, resolveFrameTimeline, type VideoPaint } from '@dazbee/schema'

import type { EditorPlayback } from '../animation/playback.ts'

export interface AudioMixerDeps {
  design: () => Design
  /** Design change count (`Session.changes`) so ticks/syncs reuse active audio track scans. */
  changes?: (() => number | null) | undefined
  playback: Pick<EditorPlayback, 'mode' | 'time' | 'speed' | 'activeFrameId' | 'onChange' | 'onTick'>
  assetBytes?: ((assetId: string) => Promise<Uint8Array>) | undefined
  signal: AbortSignal
}

export interface EditorAudioMixer {
  /** Cached normalized peak array (0..1, 128 bins) for `assetId`, or null while decoding. */
  waveform(assetId: string): Float32Array | null
  /** Triggers background decoding of `assetId` so `waveform(assetId)` populates; calls listener when ready. */
  ensureWaveform(assetId: string): void
  onWaveform(listener: (assetId: string) => void): () => void
  /** Re-syncs active audio sources when design audio/video tracks change during playback. */
  sync(): void
  destroy(): void
}

interface ScheduledSource {
  source: AudioBufferSourceNode
  gain: GainNode
}

interface PlayableTrack {
  assetId: string
  start: number
  duration: number
  sourceStart: number
  sourceEnd?: number | undefined
  volume: number
  fadeIn: number
  fadeOut: number
  playbackRate: number
  loop: boolean
}

const WAVEFORM_BINS = 128

/** Computes normalized `bins` RMS/peak amplitudes (0..1) from an AudioBuffer for timeline display. */
export function computeWaveformPeaks(buffer: AudioBuffer, bins = WAVEFORM_BINS): Float32Array {
  const out = new Float32Array(bins)
  const channels = buffer.numberOfChannels
  const length = buffer.length
  if (channels === 0 || length === 0) return out
  const data = buffer.getChannelData(0)
  const stride = Math.max(1, Math.floor(length / bins))
  let maxPeak = 0.001
  for (let i = 0; i < bins; i++) {
    const start = i * stride
    const end = Math.min(length, start + stride)
    let peak = 0
    for (let s = start; s < end; s += Math.max(1, Math.floor(stride / 64))) {
      const v = Math.abs(data[s] ?? 0)
      if (v > peak) peak = v
    }
    out[i] = peak
    if (peak > maxPeak) maxPeak = peak
  }
  for (let i = 0; i < bins; i++) out[i] = Math.min(1, (out[i] ?? 0) / maxPeak)
  return out
}

export function editorAudioMixer({ design, changes, playback, assetBytes, signal }: AudioMixerDeps): EditorAudioMixer {
  let ctx: AudioContext | null = null
  const buffers = new Map<string, AudioBuffer>()
  const pending = new Map<string, Promise<AudioBuffer | null>>()
  const rescheduleOnDecode = new Set<string>()
  const waveforms = new Map<string, Float32Array>()
  const waveformListeners = new Set<(assetId: string) => void>()
  let activeSources: ScheduledSource[] = []
  let lastPlayTime = 0
  let wasPlaying = false
  let scheduleGen = 0
  let lastTracksRef: readonly PlayableTrack[] | null = null
  let lastTracksKey: string | null = null
  let cachedTracks: { design: Design; changes: number; frameId: string; tracks: PlayableTrack[] } | null = null
  let destroyed = false
  const isDead = () => destroyed || signal.aborted

  function getContext(): AudioContext | null {
    if (isDead() || typeof AudioContext === 'undefined') return null
    if (!ctx) ctx = new AudioContext()
    return ctx
  }

  async function decodeAsset(assetId: string): Promise<AudioBuffer | null> {
    if (isDead()) return null
    const cached = buffers.get(assetId)
    if (cached) return cached
    const inflight = pending.get(assetId)
    if (inflight) return inflight
    if (!assetBytes) return null
    const audioCtx = getContext()
    if (!audioCtx) return null

    const task = (async () => {
      try {
        const bytes = await assetBytes(assetId)
        if (isDead()) return null
        const copy = bytes.slice().buffer
        const decoded = await audioCtx.decodeAudioData(copy)
        if (isDead()) return null
        buffers.set(assetId, decoded)
        waveforms.set(assetId, computeWaveformPeaks(decoded))
        for (const fn of waveformListeners) fn(assetId)
        return decoded
      } catch {
        return null
      } finally {
        pending.delete(assetId)
      }
    })()
    pending.set(assetId, task)
    return task
  }

  function collectTracks(): PlayableTrack[] {
    const frameId = playback.activeFrameId()
    if (!frameId) return []
    const d = design()
    const c = changes?.() ?? null
    if (
      c !== null &&
      cachedTracks &&
      cachedTracks.changes === c &&
      cachedTracks.design === d &&
      cachedTracks.frameId === frameId
    ) {
      return cachedTracks.tracks
    }
    const frame = d.frames[frameId]
    if (!frame) return []
    const tl = resolveFrameTimeline(frame.timeline)
    const tracks: PlayableTrack[] = []

    for (const clip of tl.audio as readonly AudioClip[]) {
      if (clip.muted || clip.volume <= 0) continue
      tracks.push({
        assetId: clip.assetId,
        start: clip.start,
        duration: clip.duration,
        sourceStart: clip.sourceStart,
        volume: clip.volume,
        fadeIn: clip.fadeIn,
        fadeOut: clip.fadeOut,
        playbackRate: clip.playbackRate,
        loop: Boolean(clip.loop),
      })
    }

    for (const fill of frame.fills) {
      if (fill.type !== 'video' || fill.visible === false) continue
      const vp: VideoPaint = fill
      if (vp.muted || vp.volume <= 0) continue
      tracks.push({
        assetId: vp.assetId,
        start: 0,
        duration: tl.duration,
        sourceStart: vp.sourceStart,
        sourceEnd: vp.sourceEnd,
        volume: vp.volume,
        fadeIn: 0,
        fadeOut: 0,
        playbackRate: vp.playbackRate,
        loop: vp.loop,
      })
    }

    for (const nodeId of descendants(d, frameId)) {
      const node = d.nodes[nodeId]
      if (!node || node.props.visible === false || !('fills' in node.props) || !node.props.fills) continue
      const trimStart = node.props.motion?.trimStart ?? 0
      const trimEnd = node.props.motion?.trimEnd ?? tl.duration
      if (trimEnd <= trimStart) continue
      for (const fill of node.props.fills) {
        if (fill.type !== 'video' || fill.visible === false) continue
        const vp: VideoPaint = fill
        if (vp.muted || vp.volume <= 0) continue
        tracks.push({
          assetId: vp.assetId,
          start: trimStart,
          duration: trimEnd - trimStart,
          sourceStart: vp.sourceStart,
          sourceEnd: vp.sourceEnd,
          volume: vp.volume,
          fadeIn: 0,
          fadeOut: 0,
          playbackRate: vp.playbackRate,
          loop: vp.loop,
        })
      }
    }
    if (c !== null) cachedTracks = { design: d, changes: c, frameId, tracks }
    return tracks
  }

  function stopAll() {
    scheduleGen++
    lastTracksRef = null
    lastTracksKey = null
    for (const item of activeSources) {
      try {
        item.source.stop()
      } catch {
        // Already ended.
      }
      item.source.disconnect()
      item.gain.disconnect()
    }
    activeSources = []
  }

  function scheduleSources(audioCtx: AudioContext, tracks: readonly PlayableTrack[]) {
    const playhead = playback.time()
    const speed = playback.speed()
    const nowCtx = audioCtx.currentTime
    lastPlayTime = playhead

    for (const track of tracks) {
      const end = track.start + track.duration
      if (end <= playhead) continue
      const buffer = buffers.get(track.assetId)
      if (!buffer) {
        if (!rescheduleOnDecode.has(track.assetId)) {
          rescheduleOnDecode.add(track.assetId)
          void decodeAsset(track.assetId)
            .then((ready) => {
              if (ready && !isDead() && playback.mode() === 'playing') schedulePlayback()
            })
            .finally(() => {
              rescheduleOnDecode.delete(track.assetId)
            })
        }
        continue
      }

      const rate = Math.max(0.25, Math.min(4, track.playbackRate * speed))
      const loopStart = Math.max(0, Math.min(buffer.duration, track.sourceStart))
      const maxSourceEnd = track.sourceEnd !== undefined ? Math.min(buffer.duration, track.sourceEnd) : buffer.duration
      const loopEnd =
        track.sourceEnd !== undefined && track.sourceEnd > loopStart
          ? Math.min(buffer.duration, track.sourceEnd)
          : buffer.duration

      const delayTimeline = Math.max(0, track.start - playhead)
      const alreadyInTimeline = Math.max(0, playhead - track.start)
      const remainingTimeline = Math.max(0, end - Math.max(playhead, track.start))
      const offsetSource = track.sourceStart + alreadyInTimeline * track.playbackRate
      const playRealSec = remainingTimeline / speed
      // Web Audio AudioBufferSourceNode.start duration is measured in buffer seconds, not context seconds.
      const playBufferSec = playRealSec * rate
      const startWhen = nowCtx + delayTimeline / speed

      const loopSpan = Math.max(0.01, loopEnd - loopStart)
      const safeOffset =
        track.loop && buffer.duration > 0
          ? loopStart + (Math.max(0, offsetSource - loopStart) % loopSpan)
          : offsetSource
      const effectiveDuration = track.loop
        ? playBufferSec
        : Math.min(playBufferSec, Math.max(0, maxSourceEnd - safeOffset))
      const offsetLimit = track.loop ? buffer.duration : maxSourceEnd
      if (!(safeOffset < offsetLimit && effectiveDuration > 0)) continue

      const source = audioCtx.createBufferSource()
      const gain = audioCtx.createGain()
      source.buffer = buffer
      source.playbackRate.value = rate
      source.loop = track.loop
      if (track.loop && loopEnd > loopStart) {
        source.loopStart = loopStart
        source.loopEnd = loopEnd
      }

      // Schedule volume envelope with normalized fadeIn / fadeOut ramps so overlapping fades never invert.
      const baseVol = Math.max(0, Math.min(2, track.volume))
      const rawFadeIn = Math.max(0, track.fadeIn)
      const rawFadeOut = Math.max(0, track.fadeOut)
      const totalFade = rawFadeIn + rawFadeOut
      const fadeScale = totalFade > track.duration && totalFade > 0 ? track.duration / totalFade : 1
      const fadeIn = rawFadeIn * fadeScale
      const fadeOut = rawFadeOut * fadeScale
      const fadeInEnd = track.start + fadeIn
      const fadeOutStart = Math.max(fadeInEnd, end - fadeOut)
      const startAtTimeline = Math.max(playhead, track.start)
      let initialVol = baseVol
      if (fadeIn > 0 && startAtTimeline < fadeInEnd) {
        initialVol = baseVol * Math.max(0, Math.min(1, (startAtTimeline - track.start) / fadeIn))
      } else if (fadeOut > 0 && startAtTimeline > fadeOutStart) {
        initialVol = baseVol * Math.max(0, Math.min(1, (end - startAtTimeline) / fadeOut))
      }
      gain.gain.setValueAtTime(initialVol, startWhen)

      if (fadeIn > 0 && startAtTimeline < fadeInEnd) {
        gain.gain.linearRampToValueAtTime(baseVol, nowCtx + (fadeInEnd - playhead) / speed)
      }
      if (fadeOut > 0 && end > fadeOutStart) {
        const rampStartAt = Math.max(startWhen, nowCtx + (fadeOutStart - playhead) / speed)
        const rampEndAt = nowCtx + (end - playhead) / speed
        if (rampStartAt > startWhen) gain.gain.setValueAtTime(baseVol, rampStartAt)
        gain.gain.linearRampToValueAtTime(0, rampEndAt)
      }

      source.connect(gain)
      gain.connect(audioCtx.destination)
      source.start(startWhen, safeOffset, effectiveDuration)
      activeSources.push({ source, gain })
    }
  }

  function schedulePlayback() {
    stopAll()
    const gen = ++scheduleGen
    if (isDead() || playback.mode() !== 'playing') return
    const tracks = collectTracks()
    lastTracksRef = tracks
    lastTracksKey = JSON.stringify(tracks)
    if (tracks.length === 0) return
    const audioCtx = getContext()
    if (!audioCtx) return
    if (audioCtx.state === 'suspended') {
      void audioCtx
        .resume()
        .then(() => {
          if (gen !== scheduleGen || isDead() || playback.mode() !== 'playing') return
          const latest = collectTracks()
          lastTracksRef = latest
          lastTracksKey = JSON.stringify(latest)
          if (latest.length === 0) return
          scheduleSources(audioCtx, latest)
        })
        .catch(() => {})
      return
    }
    scheduleSources(audioCtx, tracks)
  }

  function sync() {
    if (isDead() || playback.mode() !== 'playing') return
    const tracks = collectTracks()
    if (tracks === lastTracksRef) return
    const key = JSON.stringify(tracks)
    if (key === lastTracksKey) {
      lastTracksRef = tracks
      return
    }
    schedulePlayback()
  }

  function handleChange() {
    if (isDead()) return
    const playing = playback.mode() === 'playing'
    if (playing) {
      wasPlaying = true
      schedulePlayback()
    } else if (wasPlaying) {
      wasPlaying = false
      stopAll()
    }
  }

  function handleTick(timeSec: number) {
    if (isDead() || playback.mode() !== 'playing') return
    // Detect loop wrap or sudden seek jump while playing, then re-sync audio cleanly.
    if (timeSec + 0.05 < lastPlayTime || Math.abs(timeSec - lastPlayTime) > 0.4) {
      schedulePlayback()
    } else {
      lastPlayTime = timeSec
    }
  }

  const offChange = playback.onChange(handleChange)
  const offTick = playback.onTick(handleTick)

  function destroy() {
    if (destroyed) return
    destroyed = true
    signal.removeEventListener('abort', destroy)
    offChange()
    offTick()
    stopAll()
    cachedTracks = null
    rescheduleOnDecode.clear()
    buffers.clear()
    pending.clear()
    waveforms.clear()
    waveformListeners.clear()
    if (ctx) {
      void ctx.close().catch(() => {})
      ctx = null
    }
  }

  signal.addEventListener('abort', destroy)
  if (signal.aborted) destroy()

  return {
    waveform: (assetId) => waveforms.get(assetId) ?? null,
    ensureWaveform: (assetId) => {
      if (!isDead() && !waveforms.has(assetId)) void decodeAsset(assetId)
    },
    onWaveform(listener) {
      waveformListeners.add(listener)
      return () => {
        waveformListeners.delete(listener)
      }
    },
    sync,
    destroy,
  }
}
