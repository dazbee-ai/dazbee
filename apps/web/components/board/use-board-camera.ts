'use client'

// The Board's camera for the few panels that follow it, apart from the rest of the stage: a zoom or
// a pan re-renders only the panels that read it, not the whole stage, so it costs a frame no React work
// beyond them.
import { useState, useSyncExternalStore } from 'react'

import type { Camera } from '@dazbee/editor/camera'

/** The camera as last drawn, and who to tell when it moves. */
export interface BoardCameraStore {
  camera(): Camera
  set(camera: Camera): void
  subscribe(listener: () => void): () => void
}

/** A store of the camera, starting at `camera`, kept for the life of the component that makes it. */
export function useBoardCameraStore(camera: Camera): BoardCameraStore {
  const [store] = useState(() => cameraStore(camera))
  return store
}

/** The camera as last drawn, re-rendering the component as it moves. */
export function useBoardCamera(store: BoardCameraStore): Camera {
  return useSyncExternalStore(store.subscribe, store.camera, store.camera)
}

function cameraStore(start: Camera): BoardCameraStore {
  let camera = start
  const listeners = new Set<() => void>()
  return {
    camera: () => camera,
    set(next) {
      if (next === camera) return
      camera = next
      for (const listener of listeners) listener()
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
}
