// Browser-only live video fill synchronizer: drives offscreen HTMLVideoElements in sync with EditorPlayback,
// uploads frames to CanvasKit Image (deleting previous Image each frame so WASM memory never leaks),
// and extracts cached filmstrip thumbnails for timeline lanes (ADR-0006, ADR-0027).
import type { CanvasKit, Image } from '@dazbee/canvaskit'
import { descendants } from '@dazbee/doc'
import { type Design, readMediaHeader, resolveFrameTimeline, type VideoPaint } from '@dazbee/schema'

import type { EditorPlayback } from '../animation/playback.ts'

export interface VideoSyncDeps {
  ck: CanvasKit
  design: () => Design
  /** Design change count (`Session.changes`) so 60fps ticks reuse active video paint scans. */
  changes?: (() => number | null) | undefined
  playback: Pick<EditorPlayback, 'mode' | 'time' | 'speed' | 'activeFrameId' | 'onChange' | 'onTick'>
  /** Fetches raw bytes of a media asset; omitted in offline/stub setups. */
  assetBytes?: ((assetId: string) => Promise<Uint8Array>) | undefined
  /** Called whenever a video finishes loading or seeking so the stage repaints cleanly. */
  onFrameReady: () => void
  signal: AbortSignal
}

export interface EditorVideoSync {
  /** Current decoded CanvasKit Image per video assetId; safe to pass directly into renderer `Resources.videoFrames`. */
  frames(): ReadonlyMap<string, Image>
  /** Ensures all videos referenced by the current design are loaded and synced to the playhead. */
  sync(): void
  /** Returns cached filmstrip thumbnail data URLs for `assetId` (generating lazily in background). */
  filmstrip(assetId: string, count?: number): readonly string[] | null
  /** Subscribes to newly generated filmstrips so timeline rows re-render once ready. */
  onFilmstrip(listener: (assetId: string) => void): () => void
  destroy(): void
}

interface VideoEntry {
  assetId: string
  url: string | null
  video: HTMLVideoElement
  image: Image | null
  lastUploadedTime: number
  lastSeekTarget: number | null
  ready: boolean
  loading: boolean
}

const DRIFT_TOLERANCE_SEC = 0.14

/** Computes the media source timestamp (seconds) for a VideoPaint at playhead time `t`. */
export function videoMediaTimeOf(
  paint: Pick<VideoPaint, 'sourceStart' | 'sourceEnd' | 'playbackRate' | 'loop'>,
  playheadTime: number,
  layerTrimStart: number,
  naturalDuration: number,
): number {
  const local = Math.max(0, playheadTime - layerTrimStart) * (paint.playbackRate ?? 1)
  const start = paint.sourceStart ?? 0
  const maxEnd = Number.isFinite(naturalDuration) && naturalDuration > 0 ? naturalDuration : Number.POSITIVE_INFINITY
  const end = paint.sourceEnd !== undefined ? Math.min(paint.sourceEnd, maxEnd) : maxEnd
  const span = Math.max(0.05, end - start)
  if (!Number.isFinite(span)) return start + local
  if (paint.loop !== false) return start + (local % span)
  return Math.min(end, start + local)
}

export function editorVideoSync({
  ck,
  design,
  changes,
  playback,
  assetBytes,
  onFrameReady,
  signal,
}: VideoSyncDeps): EditorVideoSync {
  const entries = new Map<string, VideoEntry>()
  let frameMap = new Map<string, Image>()
  let cachedActive: {
    design: Design
    changes: number
    frameId: string | null
    paints: Map<string, { paint: VideoPaint; trimStart: number; trimEnd: number }>
  } | null = null
  const filmstrips = new Map<string, string[]>()
  const filmstripPending = new Set<string>()
  const filmstripWanted = new Map<string, number>()
  const filmstripListeners = new Set<(assetId: string) => void>()
  const lifecycle = new AbortController()
  let destroyed = false
  const isDead = () => destroyed || signal.aborted

  function findActiveVideoPaints(): Map<string, { paint: VideoPaint; trimStart: number; trimEnd: number }> {
    const d = design()
    const frameId = playback.activeFrameId()
    const c = changes?.() ?? null
    if (
      c !== null &&
      cachedActive &&
      cachedActive.changes === c &&
      cachedActive.design === d &&
      cachedActive.frameId === frameId
    ) {
      return cachedActive.paints
    }
    const out = new Map<string, { paint: VideoPaint; trimStart: number; trimEnd: number }>()
    const ids = frameId ? [frameId] : Object.keys(d.frames)
    for (const fid of ids) {
      const frame = d.frames[fid]
      if (!frame) continue
      const frameDur = resolveFrameTimeline(frame.timeline).duration
      for (const fill of frame.fills) {
        if (fill.type === 'video' && fill.visible !== false && !out.has(fill.assetId)) {
          out.set(fill.assetId, { paint: fill, trimStart: 0, trimEnd: frameDur })
        }
      }
      for (const nodeId of descendants(d, fid)) {
        const node = d.nodes[nodeId]
        if (!node || node.props.visible === false || !('fills' in node.props) || !node.props.fills) continue
        const trimStart = node.props.motion?.trimStart ?? 0
        const trimEnd = node.props.motion?.trimEnd ?? frameDur
        for (const fill of node.props.fills) {
          if (fill.type === 'video' && fill.visible !== false && !out.has(fill.assetId)) {
            out.set(fill.assetId, { paint: fill, trimStart, trimEnd })
          }
        }
      }
    }
    if (c !== null) cachedActive = { design: d, changes: c, frameId, paints: out }
    return out
  }

  function ensureEntry(assetId: string): VideoEntry {
    const existing = entries.get(assetId)
    if (existing) return existing
    const video = document.createElement('video')
    video.muted = true
    video.playsInline = true
    video.preload = 'auto'
    video.crossOrigin = 'anonymous'
    const entry: VideoEntry = {
      assetId,
      url: null,
      video,
      image: null,
      lastUploadedTime: -1,
      lastSeekTarget: null,
      ready: false,
      loading: false,
    }
    video.addEventListener('loadeddata', () => {
      if (isDead()) return
      entry.ready = true
      uploadFrame(entry)
      onFrameReady()
    })
    video.addEventListener('seeked', () => {
      if (isDead()) return
      uploadFrame(entry)
      onFrameReady()
    })
    entries.set(assetId, entry)
    if (assetBytes) void loadVideo(entry)
    return entry
  }

  async function loadVideo(entry: VideoEntry) {
    if (!assetBytes || entry.loading || entry.url || isDead()) return
    entry.loading = true
    try {
      const bytes = await assetBytes(entry.assetId)
      if (isDead() || entries.get(entry.assetId) !== entry) return
      const mime = readMediaHeader(bytes)?.contentType
      const blob = new Blob([bytes as Uint8Array<ArrayBuffer>], mime ? { type: mime } : undefined)
      const url = URL.createObjectURL(blob)
      entry.url = url
      entry.video.src = url
      entry.video.load()
      const wantedCount = filmstripWanted.get(entry.assetId)
      if (wantedCount !== undefined) startFilmstrip(entry.assetId, url, wantedCount)
    } catch {
      // Offline or unavailable asset falls back cleanly to posterAssetId / slate placeholder.
    } finally {
      entry.loading = false
    }
  }

  function uploadFrame(entry: VideoEntry) {
    if (isDead() || entry.video.readyState < 2 || entry.video.videoWidth === 0) return
    const currentTime = entry.video.currentTime
    if (entry.image && Math.abs(currentTime - entry.lastUploadedTime) < 1e-4) return
    const makeFromSource = (
      ck as unknown as { MakeImageFromCanvasImageSource?: (src: HTMLVideoElement) => Image | null }
    ).MakeImageFromCanvasImageSource
    if (typeof makeFromSource !== 'function') return
    const next = makeFromSource.call(ck, entry.video)
    if (!next) return
    entry.image?.delete()
    entry.image = next
    entry.lastUploadedTime = currentTime
    frameMap = new Map(frameMap)
    frameMap.set(entry.assetId, next)
  }

  function sync() {
    if (isDead()) return
    const active = findActiveVideoPaints()
    const mode = playback.mode()
    const t = playback.time()
    const speed = playback.speed()
    const activeFrame = playback.activeFrameId()
    const frameDur = resolveFrameTimeline(activeFrame ? design().frames[activeFrame]?.timeline : undefined).duration

    // Pause any loaded video no longer active on this frame.
    for (const [assetId, entry] of entries) {
      if (!active.has(assetId) && !entry.video.paused) entry.video.pause()
    }

    for (const [assetId, { paint, trimStart, trimEnd }] of active) {
      const entry = ensureEntry(assetId)
      const spanEnd = Math.min(frameDur, trimEnd)
      const clampedPlayhead = mode === 'edit' ? trimStart : Math.max(trimStart, Math.min(spanEnd, t))
      const targetTime = videoMediaTimeOf(paint, clampedPlayhead, trimStart, entry.video.duration)
      if (!entry.ready) continue
      const rate = Math.max(0.25, Math.min(4, (paint.playbackRate ?? 1) * speed))
      if (Math.abs(entry.video.playbackRate - rate) > 0.01) entry.video.playbackRate = rate

      const inActiveSpan = t >= trimStart - 0.02 && t <= trimEnd + 0.02
      const maxEnd =
        paint.sourceEnd !== undefined
          ? Math.min(paint.sourceEnd, Number.isFinite(entry.video.duration) ? entry.video.duration : paint.sourceEnd)
          : entry.video.duration
      const atNonLoopEnd = paint.loop === false && Number.isFinite(maxEnd) && targetTime >= maxEnd - 0.02

      if (mode === 'playing' && inActiveSpan && !atNonLoopEnd) {
        entry.lastSeekTarget = null
        if (Math.abs(entry.video.currentTime - targetTime) > DRIFT_TOLERANCE_SEC) {
          entry.video.currentTime = targetTime
        }
        if (entry.video.paused) void entry.video.play().catch(() => {})
        uploadFrame(entry)
      } else {
        if (!entry.video.paused) entry.video.pause()
        if (Math.abs(entry.video.currentTime - targetTime) > 0.02) {
          if (entry.lastSeekTarget === null || Math.abs(entry.lastSeekTarget - targetTime) > 0.02) {
            entry.lastSeekTarget = targetTime
            entry.video.currentTime = targetTime
          }
        } else {
          entry.lastSeekTarget = targetTime
          uploadFrame(entry)
        }
      }
    }
  }

  function startFilmstrip(assetId: string, url: string, count: number) {
    if (filmstrips.has(assetId) || filmstripPending.has(assetId) || isDead()) return
    filmstripPending.add(assetId)
    void generateFilmstrip(url, count)
      .then((thumbs) => {
        if (isDead() || thumbs.length === 0) return
        filmstrips.set(assetId, thumbs)
        filmstripWanted.delete(assetId)
        for (const fn of filmstripListeners) fn(assetId)
      })
      .finally(() => filmstripPending.delete(assetId))
  }

  function filmstrip(assetId: string, count = 8): readonly string[] | null {
    const cached = filmstrips.get(assetId)
    if (cached) return cached
    if (isDead()) return null
    filmstripWanted.set(assetId, count)
    const entry = ensureEntry(assetId)
    if (entry.url) startFilmstrip(assetId, entry.url, count)
    return null
  }

  async function generateFilmstrip(url: string, count: number): Promise<string[]> {
    if (isDead()) return []
    const probe = document.createElement('video')
    probe.muted = true
    probe.playsInline = true
    probe.preload = 'auto'
    const abortSig = lifecycle.signal
    const waitEvent = (events: readonly string[]) =>
      new Promise<void>((resolve) => {
        if (abortSig.aborted || isDead()) {
          resolve()
          return
        }
        const done = () => {
          for (const ev of events) probe.removeEventListener(ev, done)
          abortSig.removeEventListener('abort', done)
          resolve()
        }
        for (const ev of events) probe.addEventListener(ev, done, { once: true })
        abortSig.addEventListener('abort', done, { once: true })
      })
    try {
      const metadataReady = waitEvent(['loadedmetadata', 'error'])
      probe.src = url
      await metadataReady
      if (isDead()) return []
      const dur = Number.isFinite(probe.duration) && probe.duration > 0 ? probe.duration : 0
      if (dur <= 0 || probe.videoWidth <= 0) return []
      const canvas = document.createElement('canvas')
      canvas.width = 64
      canvas.height = 36
      const ctx = canvas.getContext('2d')
      if (!ctx) return []
      const out: string[] = []
      for (let i = 0; i < count; i++) {
        if (isDead()) break
        const seekAt = ((i + 0.5) / count) * dur
        const seekDone = waitEvent(['seeked', 'error'])
        probe.currentTime = seekAt
        await seekDone
        if (isDead()) break
        if (probe.readyState >= 2) {
          ctx.drawImage(probe, 0, 0, canvas.width, canvas.height)
          out.push(canvas.toDataURL('image/jpeg', 0.6))
        }
      }
      return out
    } finally {
      probe.pause()
      probe.onloadedmetadata = null
      probe.onerror = null
      probe.src = ''
      probe.removeAttribute('src')
      probe.load()
    }
  }

  const offChange = playback.onChange(sync)
  const offTick = playback.onTick(sync)

  function destroy() {
    if (destroyed) return
    destroyed = true
    signal.removeEventListener('abort', destroy)
    lifecycle.abort()
    offChange()
    offTick()
    for (const entry of entries.values()) {
      entry.video.pause()
      entry.video.removeAttribute('src')
      entry.video.load()
      if (entry.url) URL.revokeObjectURL(entry.url)
      entry.image?.delete()
      entry.image = null
    }
    entries.clear()
    frameMap = new Map()
    cachedActive = null
    filmstrips.clear()
    filmstripWanted.clear()
    filmstripListeners.clear()
  }

  signal.addEventListener('abort', destroy)
  if (signal.aborted) destroy()

  return {
    frames: () => frameMap,
    sync,
    filmstrip,
    onFilmstrip(listener) {
      filmstripListeners.add(listener)
      return () => {
        filmstripListeners.delete(listener)
      }
    },
    destroy,
  }
}
