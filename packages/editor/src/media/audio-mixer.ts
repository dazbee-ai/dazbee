// Browser-only Web Audio API live mixer: decodes audio & video soundtracks, schedules synced playback
// with trims/volume/fades/speed, and computes downsampled peak waveforms for timeline audio lanes (ADR-0027).
import { type AudioClip, type Design, frameIdOf, resolveFrameTimeline, type VideoPaint } from '@dazbee/schema'

import type { EditorPlayback } from '../animation/playback.ts'

export interface AudioMixerDeps {
  design: () => Design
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

export function editorAudioMixer({ design, playback, assetBytes, signal }: AudioMixerDeps): EditorAudioMixer {
  let ctx: AudioContext | null = null
  const buffers = new Map<string, AudioBuffer>()
  const pending = new Map<string, Promise<AudioBuffer | null>>()
  const waveforms = new Map<string, Float32Array>()
  const waveformListeners = new Set<(assetId: string) => void>()
  let activeSources: ScheduledSource[] = []
  let lastPlayTime = 0
  let wasPlaying = false

  function getContext(): AudioContext | null {
    if (signal.aborted || typeof AudioContext === 'undefined') return null
    if (!ctx) ctx = new AudioContext()
    return ctx
  }

  async function decodeAsset(assetId: string): Promise<AudioBuffer | null> {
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
        if (signal.aborted) return null
        const copy = bytes.slice().buffer
        const decoded = await audioCtx.decodeAudioData(copy)
        if (signal.aborted) return null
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

    for (const [nodeId, node] of Object.entries(d.nodes)) {
      if (frameIdOf(d, nodeId) !== frameId) continue
      if (node.props.visible === false || !('fills' in node.props) || !node.props.fills) continue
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
    return tracks
  }

  function stopAll() {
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

  function schedulePlayback() {
    stopAll()
    if (signal.aborted || playback.mode() !== 'playing') return
    const tracks = collectTracks()
    if (tracks.length === 0) return
    const audioCtx = getContext()
    if (!audioCtx) return
    if (audioCtx.state === 'suspended') void audioCtx.resume().catch(() => {})

    const playhead = playback.time()
    const speed = playback.speed()
    const nowCtx = audioCtx.currentTime
    lastPlayTime = playhead

    for (const track of tracks) {
      const end = track.start + track.duration
      if (end <= playhead) continue
      const buffer = buffers.get(track.assetId)
      if (!buffer) {
        void decodeAsset(track.assetId).then((ready) => {
          if (ready && playback.mode() === 'playing') schedulePlayback()
        })
        continue
      }

      const rate = Math.max(0.25, Math.min(4, track.playbackRate * speed))
      const source = audioCtx.createBufferSource()
      const gain = audioCtx.createGain()
      source.buffer = buffer
      source.playbackRate.value = rate
      source.loop = track.loop
      const loopStart = Math.max(0, Math.min(buffer.duration, track.sourceStart))
      const loopEnd =
        track.sourceEnd !== undefined && track.sourceEnd > loopStart
          ? Math.min(buffer.duration, track.sourceEnd)
          : buffer.duration
      if (track.loop && loopEnd > loopStart) {
        source.loopStart = loopStart
        source.loopEnd = loopEnd
      }

      const delayTimeline = Math.max(0, track.start - playhead)
      const alreadyInTimeline = Math.max(0, playhead - track.start)
      const remainingTimeline = Math.max(0, end - Math.max(playhead, track.start))
      const offsetSource = track.sourceStart + alreadyInTimeline * track.playbackRate
      const playRealSec = remainingTimeline / speed
      // Web Audio AudioBufferSourceNode.start duration is measured in buffer seconds, not context seconds.
      const playBufferSec = playRealSec * rate
      const startWhen = nowCtx + delayTimeline / speed

      // Schedule volume envelope with fadeIn / fadeOut ramps.
      const baseVol = Math.max(0, Math.min(2, track.volume))
      const fadeInEnd = track.start + track.fadeIn
      const fadeOutStart = end - track.fadeOut
      let initialVol = baseVol
      if (track.fadeIn > 0 && playhead < fadeInEnd) {
        initialVol = baseVol * Math.max(0, Math.min(1, alreadyInTimeline / track.fadeIn))
      } else if (track.fadeOut > 0 && playhead > fadeOutStart) {
        initialVol = baseVol * Math.max(0, Math.min(1, (end - playhead) / track.fadeOut))
      }
      gain.gain.setValueAtTime(initialVol, startWhen)

      if (track.fadeIn > 0 && playhead < fadeInEnd) {
        gain.gain.linearRampToValueAtTime(baseVol, nowCtx + (fadeInEnd - playhead) / speed)
      }
      if (track.fadeOut > 0 && end > fadeOutStart) {
        const rampStartAt = Math.max(startWhen, nowCtx + (fadeOutStart - playhead) / speed)
        const rampEndAt = nowCtx + (end - playhead) / speed
        if (rampStartAt > startWhen) gain.gain.setValueAtTime(baseVol, rampStartAt)
        gain.gain.linearRampToValueAtTime(0, rampEndAt)
      }

      source.connect(gain)
      gain.connect(audioCtx.destination)
      const loopSpan = Math.max(0.01, loopEnd - loopStart)
      const safeOffset =
        track.loop && buffer.duration > 0
          ? loopStart + (Math.max(0, offsetSource - loopStart) % loopSpan)
          : offsetSource
      if (safeOffset < buffer.duration && playBufferSec > 0) {
        source.start(startWhen, safeOffset, playBufferSec)
        activeSources.push({ source, gain })
      }
    }
  }

  function handleChange() {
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
    if (playback.mode() !== 'playing') return
    // Detect loop wrap or sudden seek jump while playing, then re-sync audio cleanly.
    if (timeSec + 0.05 < lastPlayTime || Math.abs(timeSec - lastPlayTime) > 0.4) {
      schedulePlayback()
    } else {
      lastPlayTime = timeSec
    }
  }

  function destroy() {
    stopAll()
    buffers.clear()
    pending.clear()
    waveforms.clear()
    waveformListeners.clear()
    if (ctx) {
      void ctx.close().catch(() => {})
      ctx = null
    }
  }

  const offChange = playback.onChange(handleChange)
  const offTick = playback.onTick(handleTick)
  signal.addEventListener('abort', () => {
    offChange()
    offTick()
    destroy()
  })

  return {
    waveform: (assetId) => waveforms.get(assetId) ?? null,
    ensureWaveform: (assetId) => {
      if (!waveforms.has(assetId)) void decodeAsset(assetId)
    },
    onWaveform(listener) {
      waveformListeners.add(listener)
      return () => {
        waveformListeners.delete(listener)
      }
    },
    destroy,
  }
}
