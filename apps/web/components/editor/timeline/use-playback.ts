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

/**
 * Subscribes to structural playback changes (open/closed, playing/paused/edit, active frame, selected clip).
 * Deliberately excludes `time` so 60fps playback never triggers React re-renders.
 */
export function usePlayback(editor: Editor): PlaybackSnapshot {
  const [snap, setSnap] = useState<PlaybackSnapshot>(() => readSnapshot(editor))
  useEffect(() => {
    setSnap(readSnapshot(editor))
    return editor.playback.onChange(() => setSnap(readSnapshot(editor)))
  }, [editor])
  return snap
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
