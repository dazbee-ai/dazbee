'use client'

// Per-tab UI state for Variants in the editor: active variant row (persisted per design in
// sessionStorage), canvas view mode (Frames, All Variants Grid, Variant Sheet), Grid frame size,
// Sheet frame scope, and full-screen Export view toggle.
import { useSyncExternalStore } from 'react'

import type { Editor } from '@dazbee/editor'

export type VariantViewMode = 'frames' | 'grid' | 'sheet'

export interface VariantsUiState {
  designId: string | null
  activeVariantId: string | null
  viewMode: VariantViewMode
  /** Frame id previewed in the All Variants Grid; null picks the first frame on the current page. */
  gridFrameId: string | null
  /** Frame scope in Variant Sheet: null = All frames (Design override), frameId = Frame override. */
  sheetFrameId: string | null
  /** Whether the full-screen Sizes × Variants Export screen is open. */
  exportOpen: boolean
}

let state: VariantsUiState = {
  designId: null,
  activeVariantId: null,
  viewMode: 'frames',
  gridFrameId: null,
  sheetFrameId: null,
  exportOpen: false,
}

const listeners = new Set<() => void>()

/** Initializes or resets per-tab Variants UI state when opening a design. */
export function initVariantsUi(designId: string) {
  if (state.designId === designId) return
  let saved: string | null = null
  try {
    saved = sessionStorage.getItem(storageKey(designId))
  } catch {
    // sessionStorage can be unavailable in private browsing.
  }
  state = {
    designId,
    activeVariantId: saved,
    viewMode: 'frames',
    gridFrameId: null,
    sheetFrameId: null,
    exportOpen: false,
  }
  emit()
}

export function getVariantsUi(): VariantsUiState {
  return state
}

export function setActiveVariantId(variantId: string | null) {
  if (state.activeVariantId === variantId) return
  state = { ...state, activeVariantId: variantId }
  if (state.designId) {
    try {
      if (variantId) sessionStorage.setItem(storageKey(state.designId), variantId)
      else sessionStorage.removeItem(storageKey(state.designId))
    } catch {
      // Ignore storage errors.
    }
  }
  emit()
}

export function setVariantViewMode(viewMode: VariantViewMode) {
  if (state.viewMode === viewMode) return
  state = { ...state, viewMode }
  emit()
}

export function setGridFrameId(gridFrameId: string | null) {
  if (state.gridFrameId === gridFrameId) return
  state = { ...state, gridFrameId }
  emit()
}

export function setSheetFrameId(sheetFrameId: string | null) {
  if (state.sheetFrameId === sheetFrameId) return
  state = { ...state, sheetFrameId }
  emit()
}

export function setVariantExportOpen(exportOpen: boolean) {
  if (state.exportOpen === exportOpen) return
  state = { ...state, exportOpen }
  emit()
}

export function useVariantsUi(): VariantsUiState {
  return useSyncExternalStore(subscribe, getVariantsUi, getVariantsUi)
}

/** Detaches the Brand Feed from the current design and clears sheet/active-variant UI state. */
export function detachDesignFeed(editor: Editor, options?: { clearAll?: boolean }) {
  editor.session.run('variants.detachFeed', options?.clearAll ? { clearAll: true } : {})
  setSheetFrameId(null)
  setActiveVariantId(null)
}

function emit() {
  for (const fn of listeners) fn()
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

function storageKey(designId: string) {
  return `dazbee:active-variant:${designId}`
}
