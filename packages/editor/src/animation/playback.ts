// Ephemeral timeline playback, sequential Play All, hover-to-preview, and active-span auto-jump (ADR-0027).
import {
  evaluateClipPreview,
  evaluateFrame,
  type FramePose,
  isActiveAt,
  type LayerPose,
  settledTimeOf,
  type TextSplitCache,
} from '@dazbee/renderer'
import { type Design, isFrameAnimated, type MotionClip, resolveFrameTimeline } from '@dazbee/schema'

import type { Scene } from '../canvas/scene-types.ts'
import type { EditorView, Motion } from '../canvas/view.ts'
import { listenerSet } from '../listener-set.ts'

/** Playback state machine: 'edit' settles presets; 'playing'/'scrubbing'/'pausedLive' show live motion. */
export type PlaybackMode = 'edit' | 'playing' | 'scrubbing' | 'pausedLive'

/** Whether Play loops the active frame or plays every animated frame on the page sequentially. */
export type PlayScope = 'frame' | 'all'

/** Supported playback speed multipliers. */
export type PlaybackSpeed = 0.25 | 0.5 | 1 | 2

/** Stateless hover-to-preview descriptor (evaluated without touching the document store). */
export interface HoverPreview {
  frameId: string
  layerId: string
  clip: MotionClip
  startedAt: number
}

export interface PlaybackDeps {
  view: Pick<EditorView, 'design' | 'frames' | 'frameOf' | 'camera' | 'viewport' | 'insets' | 'showArea' | 'redraw'>
  /** How many times the design has changed (`Session.changes`): lets `poseFor` cache `isFrameAnimated` checks. */
  changes?: (() => number | null) | undefined
  motion?: Motion | undefined
  signal: AbortSignal
  /** Optional clock override in ms for deterministic tests (defaults to monotonic rAF timestamps). */
  now?: () => number
}

export interface EditorPlayback {
  timelineOpen(): boolean
  mode(): PlaybackMode
  time(): number
  playScope(): PlayScope
  speed(): PlaybackSpeed
  activeFrameId(): string | null
  selectedClipId(): string | null
  hoverPreview(): HoverPreview | null
  isPlaying(): boolean
  isLive(): boolean
  duration(frameId?: string | null): number
  fps(frameId?: string | null): 24 | 30 | 60
  loop(frameId?: string | null): boolean
  /** Evaluated pose map for `frameId` given its `scene`; undefined when static / settled identity. */
  poseFor(frameId: string, scene: Scene): FramePose | undefined
  setTimelineOpen(open: boolean): void
  toggleTimeline(): void
  setActiveFrame(frameId: string | null): void
  setSelectedClip(clipId: string | null): void
  setPlayScope(scope: PlayScope): void
  setSpeed(speed: PlaybackSpeed): void
  play(scope?: PlayScope): void
  pause(): void
  stop(): void
  togglePlay(): void
  /** Returns from 'pausedLive' to settled 'edit' mode before a user edits a layer on canvas. */
  returnToEdit(): void
  seek(timeSec: number, nextMode?: 'scrubbing' | 'pausedLive' | 'edit'): void
  endScrub(): void
  stepFrame(delta: -1 | 1): void
  jumpStart(): void
  /** Selects the layer's frame and jumps the playhead into its active span if currently outside. */
  focusLayer(frameId: string, layerId: string): void
  startHoverPreview(frameId: string, layerId: string, clip: MotionClip): void
  stopHoverPreview(): void
  /** Fires on structural state changes (mode, open, activeFrameId, selectedClipId, scope, speed). */
  onChange(listener: () => void): () => void
  /** Fires at 60fps on every playhead tick so rulers & playheads update via refs without React re-renders. */
  onTick(listener: (timeSec: number, frameId: string | null) => void): () => void
  destroy(): void
}

interface PoseCacheEntry {
  scene: Scene
  timeline: unknown
  evalTime: number
  evalMode: 'live' | 'edit'
  hover: HoverPreview | null
  hoverElapsed: number
  pose: FramePose | undefined
}

/**
 * Owns all ephemeral timeline and animation playback state (never persisted, never recorded in undo).
 * Pure core module: steps animation frames exclusively through `CoreStart.motion`.
 */
export function editorPlayback({ view, changes: designChanges, motion, signal, now }: PlaybackDeps): EditorPlayback {
  // Whether the bottom timeline drawer is expanded.
  let timelineOpen = false
  // Current playback evaluation mode.
  let mode: PlaybackMode = 'edit'
  // Current playhead timestamp in seconds on the active frame.
  let time = 0
  // Single-frame or sequential multi-frame playback scope.
  let playScope: PlayScope = 'frame'
  // Playback rate multiplier.
  let speed: PlaybackSpeed = 1
  // The frame the timeline and transport currently follow.
  let activeFrameId: string | null = null
  // Currently inspected clip id (drives on-canvas Transform/Slide ghost handles).
  let selectedClipId: string | null = null
  // Active hover-to-preview descriptor from the Animate tab picker.
  let hoverPreview: HoverPreview | null = null
  // Latest timestamp in ms seen by the rAF loop (for delta-time integration).
  let lastTickAt: number | null = null
  // Elapsed hover-preview time in seconds.
  let hoverElapsed = 0
  // Canceller for the active animation frame callback, if scheduled.
  let cancelFrame: (() => void) | null = null
  // Cached text unit splits per frame scene to keep kinetic typography O(1) during scrubbing.
  const splitCache: TextSplitCache = new Map()
  // Cached `isFrameAnimated` checks keyed by design reference and change count.
  let animatedCache = { design: null as Design | null, changes: null as number | null, map: new Map<string, boolean>() }
  // Memoized evaluated `FramePose` per frame so pan/zoom while paused at t > 0 keeps identity.
  const poseCache = new Map<string, PoseCacheEntry>()
  const changes = listenerSet<[]>()
  const ticks = listenerSet<[timeSec: number, frameId: string | null]>()

  function frameAnimated(design: Design, frameId: string): boolean {
    const c = designChanges?.() ?? null
    if (c === null) return isFrameAnimated(design, frameId)
    if (animatedCache.changes !== c || animatedCache.design !== design)
      animatedCache = { design, changes: c, map: new Map() }
    let animated = animatedCache.map.get(frameId)
    if (animated === undefined) animatedCache.map.set(frameId, (animated = isFrameAnimated(design, frameId)))
    return animated
  }

  const stopLoop = () => {
    cancelFrame?.()
    cancelFrame = null
    lastTickAt = null
  }

  function resolveActiveFrame(): string | null {
    const pageFrames = view.frames()
    if (activeFrameId && pageFrames.some((f) => f.id === activeFrameId)) return activeFrameId
    const design = view.design()
    const animated = pageFrames.find((f) => frameAnimated(design, f.id))
    return animated?.id ?? pageFrames[0]?.id ?? null
  }

  function timelineOf(frameId?: string | null) {
    const id = frameId ?? resolveActiveFrame()
    const frame = id ? view.design().frames[id] : undefined
    return resolveFrameTimeline(frame?.timeline)
  }

  const duration = (frameId?: string | null): number => timelineOf(frameId).duration
  const fps = (frameId?: string | null): 24 | 30 | 60 => timelineOf(frameId).fps
  const loop = (frameId?: string | null): boolean => timelineOf(frameId).loop
  const isPlaying = (): boolean => mode === 'playing'
  const isLive = (): boolean => mode !== 'edit'

  function poseFor(frameId: string, scene: Scene): FramePose | undefined {
    const design = view.design()
    const frame = design.frames[frameId]
    if (!frame) return undefined
    const activeHover = hoverPreview && hoverPreview.frameId === frameId ? hoverPreview : null
    if (!activeHover && mode === 'edit' && time === 0 && !frameAnimated(design, frameId)) return undefined
    const isActive = (mode !== 'edit' || time > 0) && frameId === resolveActiveFrame()
    const evalTime = isActive ? Math.max(0, Math.min(duration(frameId), time)) : 0
    const evalMode: 'live' | 'edit' = isActive && mode !== 'edit' ? 'live' : 'edit'
    const cached = poseCache.get(frameId)
    if (
      cached &&
      cached.scene === scene &&
      cached.timeline === frame.timeline &&
      cached.evalTime === evalTime &&
      cached.evalMode === evalMode &&
      cached.hover === activeHover &&
      (activeHover === null || cached.hoverElapsed === hoverElapsed)
    )
      return cached.pose
    const base = evaluateFrame(scene, frame.timeline, evalTime, evalMode, splitCache)
    let pose: FramePose | undefined = base.size > 0 ? base : undefined
    const target = activeHover ? findSceneLayer(scene.layers, activeHover.layerId) : undefined
    if (activeHover && target) {
      const previewPose: LayerPose = evaluateClipPreview(
        target,
        activeHover.clip,
        { width: scene.width, height: scene.height },
        hoverElapsed,
        splitCache,
      )
      pose = new Map(base).set(target.id, previewPose)
    }
    poseCache.set(frameId, {
      scene,
      timeline: frame.timeline,
      evalTime,
      evalMode,
      hover: activeHover,
      hoverElapsed: activeHover ? hoverElapsed : 0,
      pose,
    })
    return pose
  }

  function scheduleLoop() {
    if (cancelFrame || signal.aborted || (mode !== 'playing' && !hoverPreview) || !motion) return
    cancelFrame = motion.nextFrame((at) => {
      cancelFrame = null
      if (signal.aborted) return
      const currentAt = now ? now() : at
      const dt = lastTickAt === null ? 0 : Math.max(0, Math.min(0.1, (currentAt - lastTickAt) / 1000))
      lastTickAt = currentAt
      if (hoverPreview) {
        hoverElapsed += dt
        const limit =
          hoverPreview.clip.kind === 'loop'
            ? Math.max(0.05, hoverPreview.clip.duration)
            : hoverPreview.clip.duration + 0.2
        if (hoverElapsed >= limit) {
          hoverPreview = null
          hoverElapsed = 0
          changes.emit()
        }
        view.redraw()
      }
      if (mode === 'playing') advancePlayhead(dt * speed)
      if (mode === 'playing' || hoverPreview) scheduleLoop()
    })
  }

  function settleToEdit(id: string) {
    time = 0
    mode = 'edit'
    stopLoop()
    ticks.emit(0, id)
    changes.emit()
    view.redraw()
  }

  function advancePlayhead(deltaSec: number) {
    const id = resolveActiveFrame()
    if (!id) {
      activeFrameId = null
      return stop()
    }
    if (activeFrameId !== id) {
      const switchedFromDeleted = activeFrameId !== null
      activeFrameId = id
      if (switchedFromDeleted) {
        time = 0
        ticks.emit(0, id)
        changes.emit()
        return view.redraw()
      }
      changes.emit()
    }
    const tl = timelineOf(id)
    const next = time + deltaSec
    if (next < tl.duration) {
      time = next
      ticks.emit(time, id)
      return view.redraw()
    }
    if (playScope === 'all') return advanceSequentialFrame(id, tl.loop)
    if (tl.loop) {
      time = tl.duration > 0 ? next % tl.duration : 0
      ticks.emit(time, id)
      view.redraw()
    } else settleToEdit(id)
  }

  function advanceSequentialFrame(currentId: string, shouldLoop: boolean) {
    const design = view.design()
    const allFrames = view.frames()
    const animated = allFrames.filter((f) => frameAnimated(design, f.id))
    const queue = animated.length > 0 ? animated : allFrames
    const nextIdx = queue.findIndex((f) => f.id === currentId) + 1
    if (nextIdx >= queue.length) {
      if (!shouldLoop) return settleToEdit(currentId)
      return switchSequentialTarget(queue[0]?.id ?? currentId)
    }
    switchSequentialTarget(queue[nextIdx]?.id ?? currentId)
  }

  function switchSequentialTarget(nextId: string) {
    activeFrameId = nextId
    time = 0
    glideIfOffScreen(nextId)
    ticks.emit(time, nextId)
    changes.emit()
    view.redraw()
  }

  function glideIfOffScreen(frameId: string) {
    const f = view.frameOf(frameId)
    const vp = view.viewport()
    if (!f || vp.width <= 0 || vp.height <= 0) return
    const cam = view.camera()
    const ins = view.insets()
    const inView =
      f.x * cam.zoom + cam.x >= ins.left + 16 &&
      f.y * cam.zoom + cam.y >= ins.top + 16 &&
      (f.x + f.width) * cam.zoom + cam.x <= vp.width - ins.right - 16 &&
      (f.y + f.height) * cam.zoom + cam.y <= vp.height - ins.bottom - 16
    if (!inView) view.showArea({ x: f.x, y: f.y, width: f.width, height: f.height })
  }

  function setTimelineOpen(open: boolean) {
    if (timelineOpen === open) return
    timelineOpen = open
    if (open && !activeFrameId) activeFrameId = resolveActiveFrame()
    changes.emit()
  }

  const toggleTimeline = () => setTimelineOpen(!timelineOpen)
  const setSelectedClip = (clipId: string | null) => {
    if (selectedClipId === clipId) return
    selectedClipId = clipId
    changes.emit()
    view.redraw()
  }
  const setPlayScope = (scope: PlayScope) => {
    if (playScope === scope) return
    playScope = scope
    changes.emit()
  }
  const setSpeed = (nextSpeed: PlaybackSpeed) => {
    if (speed === nextSpeed) return
    speed = nextSpeed
    changes.emit()
  }

  function clearHoverPreviewQuiet(): boolean {
    if (!hoverPreview) return false
    hoverPreview = null
    hoverElapsed = 0
    return true
  }

  function setActiveFrame(frameId: string | null) {
    if (activeFrameId === frameId) return
    const wasLive = mode !== 'edit' || time > 0
    const hoverCleared = clearHoverPreviewQuiet()
    stopLoop()
    activeFrameId = frameId
    mode = 'edit'
    time = 0
    ticks.emit(0, activeFrameId)
    changes.emit()
    if (wasLive || hoverCleared) view.redraw()
  }

  function play(scope?: PlayScope) {
    if (scope) playScope = scope
    const id = resolveActiveFrame()
    if (!id) return
    clearHoverPreviewQuiet()
    activeFrameId = id
    const dur = duration(id)
    if (time >= dur - 1e-4) time = 0
    mode = 'playing'
    lastTickAt = null
    changes.emit()
    ticks.emit(time, id)
    view.redraw()
    scheduleLoop()
  }

  function pause() {
    if (mode !== 'playing') return
    const id = resolveActiveFrame()
    if (!id) {
      activeFrameId = null
      return stop()
    }
    clearHoverPreviewQuiet()
    const atStart = time <= 1e-3
    if (atStart) time = 0
    mode = atStart ? 'edit' : 'pausedLive'
    stopLoop()
    ticks.emit(time, id)
    changes.emit()
    view.redraw()
  }

  function stop() {
    const hoverCleared = clearHoverPreviewQuiet()
    const resolved = resolveActiveFrame()
    const frameCleared = activeFrameId !== null && resolved === null
    if (frameCleared) activeFrameId = null
    const changed = mode !== 'edit' || time !== 0 || hoverCleared || frameCleared
    mode = 'edit'
    time = 0
    stopLoop()
    if (!changed) return
    ticks.emit(time, resolved)
    changes.emit()
    view.redraw()
  }

  const togglePlay = () => (mode === 'playing' ? pause() : play())
  const jumpStart = () => seek(0, 'edit')

  function returnToEdit() {
    const hoverCleared = clearHoverPreviewQuiet()
    if (mode === 'edit' && !hoverCleared) return
    mode = 'edit'
    stopLoop()
    changes.emit()
    view.redraw()
  }

  function seek(timeSec: number, nextMode: 'scrubbing' | 'pausedLive' | 'edit' = 'scrubbing') {
    if (!Number.isFinite(timeSec)) return
    const hoverCleared = clearHoverPreviewQuiet()
    const id = resolveActiveFrame()
    if (!id) return stop()
    const frameChanged = activeFrameId !== id
    if (frameChanged) activeFrameId = id
    const clamped = Math.max(0, Math.min(duration(id), timeSec))
    // Never leave the playhead paused in 'pausedLive' at t=0.00 (enter clips evaluate to opacity=0 there).
    const settleZero = nextMode === 'pausedLive' && clamped <= 1e-3
    const resolvedMode: PlaybackMode = settleZero ? 'edit' : nextMode
    const modeChanged = mode !== resolvedMode
    time = settleZero ? 0 : clamped
    mode = resolvedMode
    stopLoop()
    ticks.emit(time, activeFrameId)
    if (modeChanged || frameChanged || hoverCleared) changes.emit()
    view.redraw()
  }

  function endScrub() {
    if (mode !== 'scrubbing') return
    const id = resolveActiveFrame()
    if (!id || time <= 1e-3) {
      if (!id) activeFrameId = null
      time = 0
      mode = 'edit'
      ticks.emit(0, id)
    } else mode = 'pausedLive'
    changes.emit()
    view.redraw()
  }

  function stepFrame(delta: -1 | 1) {
    const id = resolveActiveFrame()
    if (!id) return
    const dur = duration(id)
    const next = Math.max(0, Math.min(dur, Math.max(0, Math.min(dur, time)) + delta / fps(id)))
    if (next <= 1e-3) {
      if (time !== 0 || mode !== 'edit') seek(0, 'edit')
      return
    }
    if (next !== time || mode !== 'pausedLive') seek(next, 'pausedLive')
  }

  function focusLayer(frameId: string, layerId: string) {
    const layer = view.design().nodes[layerId]
    if (!layer) return
    const hoverCleared = clearHoverPreviewQuiet()
    const frameChanged = activeFrameId !== frameId
    activeFrameId = frameId
    const dur = duration(frameId)
    let jumped = false
    if (!isActiveAt(layer.props.motion, time, dur)) {
      time = Math.max(0, Math.min(dur, settledTimeOf(layer.props.motion, dur)))
      jumped = true
    } else if (time > dur) {
      time = dur
      jumped = true
    }
    const modeChanged = mode !== 'edit'
    mode = 'edit'
    stopLoop()
    if (jumped || frameChanged) ticks.emit(time, activeFrameId)
    if (frameChanged || modeChanged || hoverCleared) changes.emit()
    if (jumped || frameChanged || modeChanged || hoverCleared) view.redraw()
  }

  function startHoverPreview(frameId: string, layerId: string, clip: MotionClip) {
    hoverPreview = { frameId, layerId, clip, startedAt: now ? now() : 0 }
    hoverElapsed = 0
    if (mode !== 'playing') lastTickAt = null
    changes.emit()
    view.redraw()
    scheduleLoop()
  }

  function stopHoverPreview() {
    if (!hoverPreview) return
    hoverPreview = null
    hoverElapsed = 0
    if (mode !== 'playing') stopLoop()
    changes.emit()
    view.redraw()
  }

  function destroy() {
    signal.removeEventListener('abort', destroy)
    stopLoop()
    changes.clear()
    ticks.clear()
    splitCache.clear()
    poseCache.clear()
    animatedCache.map.clear()
  }

  signal.addEventListener('abort', destroy)

  return {
    timelineOpen: () => timelineOpen,
    mode: () => mode,
    time: () => Math.max(0, Math.min(duration(), time)),
    playScope: () => playScope,
    speed: () => speed,
    activeFrameId: () => resolveActiveFrame(),
    selectedClipId: () => selectedClipId,
    hoverPreview: () => hoverPreview,
    isPlaying,
    isLive,
    duration,
    fps,
    loop,
    poseFor,
    setTimelineOpen,
    toggleTimeline,
    setActiveFrame,
    setSelectedClip,
    setPlayScope,
    setSpeed,
    play,
    pause,
    stop,
    togglePlay,
    returnToEdit,
    seek,
    endScrub,
    stepFrame,
    jumpStart,
    focusLayer,
    startHoverPreview,
    stopHoverPreview,
    onChange: changes.on,
    onTick: ticks.on,
    destroy,
  }
}

function findSceneLayer(layers: readonly Scene['layers'][number][], id: string): Scene['layers'][number] | undefined {
  for (const layer of layers) {
    if (layer.id === id) return layer
    if (layer.children.length > 0) {
      const found = findSceneLayer(layer.children, id)
      if (found) return found
    }
  }
  return undefined
}
