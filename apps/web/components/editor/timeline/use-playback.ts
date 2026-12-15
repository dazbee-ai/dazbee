'use client'

// React bindings over `editor.playback`: structural state via `onChange`, 60fps imperative ticks via `onTick`.
import { useEffect, useRef, useState } from 'react'

import type { Editor, PlaybackMode, PlaybackSpeed, PlayScope } from '@dazbee/editor'

export interface PlaybackSnapshot {
  timelineOpen: boolean
  mode: PlaybackMode
  activeFrameId: string | null
  selectedClipId: string | null
  playScope: PlayScope
  speed: PlaybackSpeed
  isPlaying: boolean
  isLive: boolean
}

function readSnapshot(editor: Editor): PlaybackSnapshot {
  const p = editor.playback
  return {
    timelineOpen: p.timelineOpen(),
    mode: p.mode(),
    activeFrameId: p.activeFrameId(),
    selectedClipId: p.selectedClipId(),
    playScope: p.playScope(),
    speed: p.speed(),
    isPlaying: p.isPlaying(),
    isLive: p.isLive(),
  }
}

function sameSnapshot(a: PlaybackSnapshot, b: PlaybackSnapshot): boolean {
  return (
    a.timelineOpen === b.timelineOpen &&
    a.mode === b.mode &&
    a.activeFrameId === b.activeFrameId &&
    a.selectedClipId === b.selectedClipId &&
    a.playScope === b.playScope &&
    a.speed === b.speed &&
    a.isPlaying === b.isPlaying &&
    a.isLive === b.isLive
  )
}

/**
 * Subscribes to structural playback changes (open/closed, playing/paused/edit, active frame, selected clip),
 * optionally narrowed by `selector` so callers skip re-renders on unrelated playback state changes.
 * Deliberately excludes `time` so 60fps playback never triggers React re-renders.
 */
export function usePlayback(editor: Editor): PlaybackSnapshot
export function usePlayback<T>(editor: Editor, selector: (snap: PlaybackSnapshot) => T): T
export function usePlayback<T = PlaybackSnapshot>(editor: Editor, selector?: (snap: PlaybackSnapshot) => T): T {
  const selectorRef = useRef(selector)
  selectorRef.current = selector
  const [value, setValue] = useState<T>(() => {
    const snap = readSnapshot(editor)
    return selector ? selector(snap) : (snap as unknown as T)
  })
  useEffect(() => {
    const sync = () => {
      const snap = readSnapshot(editor)
      const select = selectorRef.current
      if (select) {
        const next = select(snap)
        setValue((prev) => (Object.is(prev, next) ? prev : next))
      } else {
        setValue((prev) => (sameSnapshot(prev as unknown as PlaybackSnapshot, snap) ? prev : (snap as unknown as T)))
      }
    }
    sync()
    return editor.playback.onChange(sync)
  }, [editor])
  return value
}

/**
 * Invokes `onTick` immediately with the current timestamp and on every 60fps playhead tick so
 * needles and timecode labels update imperatively via DOM refs without re-rendering React trees.
 */
export function usePlayheadTick(editor: Editor, onTick: (timeSec: number, frameId: string | null) => void) {
  const latest = useRef(onTick)
  latest.current = onTick
  useEffect(() => {
    latest.current(editor.playback.time(), editor.playback.activeFrameId())
    return editor.playback.onTick((t, frameId) => latest.current(t, frameId))
  }, [editor])
}
