// High-level Board canvas engine (`@dazbee/editor/board`): mounts CanvasKit WebGL painting on an
// HTMLCanvasElement, wires pointer/wheel gestures, keeps per-page camera memory, and emits
// lightweight React state snapshots for the thin DOM overlay.
import {
  type BoardContent,
  type BoardPageId,
  defaultBoardPageId,
  orderedBoardPages,
  type Point,
  type Rect,
} from '@dazbee/schema'

import { type Camera, fit, type Insets, toWorld, type Viewport, zoomAt, zoomStep } from '../canvas/camera.ts'
import { loadCanvasKit } from '../vendor.ts'
import { movableTargets } from './board-changes.ts'
import { createBoardPainter } from './board-draw.ts'
import { createBoardGestures, type GestureMode } from './board-gestures.ts'
import { type BoardTool, boardWorldBounds, itemsOnPage, sectionBoxes } from './board-layout.ts'

export interface BoardEngineSnapshot {
  pageId: BoardPageId
  camera: Camera
  viewport: Viewport
  tool: BoardTool
  selectedIds: readonly string[]
  ready: boolean
  error: string | null
  dragOffset: { ids: readonly string[]; dx: number; dy: number } | null
}

export interface BoardEngineOptions {
  canvas: HTMLCanvasElement
  initialContent: BoardContent
  initialPageId?: BoardPageId
  initialSectionId?: string | undefined
  canEdit: () => boolean
  assetUrl: (assetId: string) => string
  insets?: Insets
  onDragPreview?: (ids: readonly string[], dx: number, dy: number) => void
  onDragCommit?: (ids: readonly string[], dx: number, dy: number) => void
  onCreateNote?: (world: Point, zoom: number) => void
  onCreateSection?: (world: Point, selectedIds: readonly string[]) => void
  onCreateConnector?: (fromId: string, toId: string) => void
  onCreateComment?: (world: Point) => void
  onPickComment?: (commentId: string) => void
  onRequestRefUpload?: (world: Point) => void
  onPointerWorld?: (world: Point | null) => void
  onSelectionChange?: (ids: readonly string[]) => void
  onPageChange?: (pageId: BoardPageId) => void
}

export interface BoardEngine {
  snapshot(): BoardEngineSnapshot
  subscribe(listener: () => void): () => void
  setContent(content: BoardContent): void
  setTool(tool: BoardTool): void
  setSelected(ids: readonly string[]): void
  setPage(pageId: BoardPageId): void
  setCamera(camera: Camera): void
  fitPage(): void
  fitSection(sectionId: string): void
  fitRect(rect: Rect): void
  zoomIn(): void
  zoomOut(): void
  zoomTo(zoom: number): void
  worldFromClient(clientX: number, clientY: number): Point
  setSpaceHeld(held: boolean): void
  destroy(): void
}

const DEFAULT_INSETS: Insets = { top: 80, right: 48, bottom: 112, left: 96 }

export function createBoardEngine(options: BoardEngineOptions): BoardEngine {
  const { canvas } = options
  const insets = options.insets ?? DEFAULT_INSETS

  let content = options.initialContent
  let activePageId: BoardPageId = options.initialPageId ?? defaultBoardPageId(content)
  let camera: Camera = { x: 120, y: 100, zoom: 0.7 }
  let viewport: Viewport = {
    width: Math.max(1, canvas.clientWidth || 1200),
    height: Math.max(1, canvas.clientHeight || 800),
  }
  let dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1
  let tool: BoardTool = 'select'
  let selectedIds: string[] = []
  let spaceHeld = false
  let ready = false
  let error: string | null = null
  let dragOffset: { ids: string[]; dx: number; dy: number } | null = null
  let rafId = 0
  let destroyed = false
  let hasFittedInitial = false

  const pageCameras = new Map<BoardPageId, Camera>()
  const listeners = new Set<() => void>()
  let painter: ReturnType<typeof createBoardPainter> | null = null
  let cachedSnapshot: BoardEngineSnapshot | null = null

  function emit() {
    cachedSnapshot = null
    for (const listener of listeners) listener()
  }

  let currentGestureMode: () => GestureMode = () => ({ kind: 'idle' })

  function scheduleDraw() {
    if (destroyed || rafId !== 0) return
    rafId = requestAnimationFrame(() => {
      rafId = 0
      if (destroyed || !painter) return
      painter.paint({
        content,
        pageId: activePageId,
        camera,
        viewport,
        dpr,
        selectedIds: new Set(selectedIds),
        dragOffset: dragOffset ? { ids: new Set(dragOffset.ids), dx: dragOffset.dx, dy: dragOffset.dy } : null,
        gesture: currentGestureMode(),
      })
    })
  }

  function fitRect(rect: Rect) {
    hasFittedInitial = true
    camera = fit(rect, viewport, 56, insets)
    pageCameras.set(activePageId, camera)
    scheduleDraw()
    emit()
  }

  function fitPage() {
    const page = itemsOnPage(content, activePageId)
    fitRect(boardWorldBounds(page))
  }

  function fitSection(sectionId: string): boolean {
    const page = itemsOnPage(content, activePageId)
    const sec = sectionBoxes(page).find((s) => s.id === sectionId)
    if (!sec) return false
    fitRect(sec.rect)
    return true
  }

  function fitInitial() {
    if (options.initialSectionId && fitSection(options.initialSectionId)) return
    fitPage()
  }

  const gestures = createBoardGestures({
    content: () => content,
    pageId: () => activePageId,
    camera: () => camera,
    tool: () => tool,
    selected: () => selectedIds,
    canEdit: options.canEdit,
    setCamera: (next) => {
      camera = next
      pageCameras.set(activePageId, camera)
      scheduleDraw()
      emit()
    },
    setSelected: (next) => {
      selectedIds = [...next]
      options.onSelectionChange?.(selectedIds)
      scheduleDraw()
      emit()
    },
    setTool: (next) => {
      tool = next
      emit()
    },
    onDragPreview: (ids, dx, dy) => {
      const expanded = movableTargets(content, ids).map((item) => item.id)
      dragOffset = expanded.length > 0 && (dx !== 0 || dy !== 0) ? { ids: expanded, dx, dy } : null
      options.onDragPreview?.(ids, dx, dy)
      scheduleDraw()
      emit()
    },
    onDragCommit: (ids, dx, dy) => {
      dragOffset = null
      options.onDragCommit?.(ids, dx, dy)
      scheduleDraw()
      emit()
    },
    onCreateNote: (world) => options.onCreateNote?.(world, camera.zoom),
    onCreateSection: (world, ids) => options.onCreateSection?.(world, ids),
    onCreateConnector: (from, to) => options.onCreateConnector?.(from, to),
    onCreateComment: (world) => options.onCreateComment?.(world),
    onPickComment: (id) => options.onPickComment?.(id),
    onRequestRefUpload: (world) => options.onRequestRefUpload?.(world),
    onGestureVisualChange: () => scheduleDraw(),
  })
  currentGestureMode = () => gestures.mode()

  function screenFromEvent(clientX: number, clientY: number): Point {
    const rect = canvas.getBoundingClientRect()
    return { x: clientX - rect.left, y: clientY - rect.top }
  }

  const onPointerDown = (event: PointerEvent) => {
    canvas.setPointerCapture(event.pointerId)
    gestures.pointerDown({
      screen: screenFromEvent(event.clientX, event.clientY),
      button: event.button,
      shiftKey: event.shiftKey,
      spaceKey: spaceHeld,
    })
  }

  const onPointerMove = (event: PointerEvent) => {
    const screen = screenFromEvent(event.clientX, event.clientY)
    gestures.pointerMove(screen)
    options.onPointerWorld?.(toWorld(camera, screen))
  }

  const onPointerUp = (event: PointerEvent) => {
    if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId)
    gestures.pointerUp(screenFromEvent(event.clientX, event.clientY))
  }

  const onPointerCancel = (event: PointerEvent) => {
    if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId)
    gestures.cancel()
  }

  const onPointerLeave = () => {
    options.onPointerWorld?.(null)
  }

  const onWheel = (event: WheelEvent) => {
    event.preventDefault()
    gestures.wheel(
      screenFromEvent(event.clientX, event.clientY),
      event.deltaX,
      event.deltaY,
      event.ctrlKey || event.metaKey,
    )
  }

  canvas.addEventListener('pointerdown', onPointerDown)
  canvas.addEventListener('pointermove', onPointerMove)
  canvas.addEventListener('pointerup', onPointerUp)
  canvas.addEventListener('pointercancel', onPointerCancel)
  canvas.addEventListener('pointerleave', onPointerLeave)
  canvas.addEventListener('wheel', onWheel, { passive: false })

  const resizeObserver = new ResizeObserver(() => {
    const width = Math.max(1, canvas.clientWidth)
    const height = Math.max(1, canvas.clientHeight)
    dpr = window.devicePixelRatio || 1
    viewport = { width, height }
    painter?.resize(width, height, dpr)
    if (!hasFittedInitial && width > 10 && height > 10) {
      fitInitial()
    } else {
      scheduleDraw()
      emit()
    }
  })
  resizeObserver.observe(canvas)

  // Observe theme changes (`data-theme` on <html>) so CanvasKit re-reads CSS tokens immediately
  const themeObserver = new MutationObserver(() => scheduleDraw())
  themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })

  void loadCanvasKit()
    .then((ck) => {
      if (destroyed) return
      painter = createBoardPainter({
        ck,
        canvas,
        assetUrl: options.assetUrl,
        onNeedsRedraw: scheduleDraw,
      })
      const width = Math.max(1, canvas.clientWidth)
      const height = Math.max(1, canvas.clientHeight)
      viewport = { width, height }
      painter.resize(width, height, dpr)
      ready = true
      if (!hasFittedInitial && width > 10 && height > 10) {
        fitInitial()
      } else {
        scheduleDraw()
        emit()
      }
    })
    .catch((err: unknown) => {
      if (destroyed) return
      error = err instanceof Error ? err.message : String(err)
      emit()
    })

  return {
    snapshot() {
      cachedSnapshot ??= {
        pageId: activePageId,
        camera,
        viewport,
        tool,
        selectedIds,
        ready,
        error,
        dragOffset,
      }
      return cachedSnapshot
    },

    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },

    setContent(next: BoardContent) {
      content = next
      const pages = orderedBoardPages(content)
      if (!pages.some((p) => p.id === activePageId)) {
        pageCameras.delete(activePageId)
        gestures.cancel()
        dragOffset = null
        activePageId = pages[0]?.id ?? defaultBoardPageId(content)
        selectedIds = []
        const remembered = pageCameras.get(activePageId)
        if (remembered) {
          camera = remembered
        } else {
          camera = fit(boardWorldBounds(itemsOnPage(content, activePageId)), viewport, 56, insets)
          pageCameras.set(activePageId, camera)
        }
        options.onSelectionChange?.([])
        options.onPageChange?.(activePageId)
      }
      scheduleDraw()
      emit()
    },

    setTool(next: BoardTool) {
      tool = next
      emit()
    },

    setSelected(ids: readonly string[]) {
      selectedIds = [...ids]
      options.onSelectionChange?.(selectedIds)
      scheduleDraw()
      emit()
    },

    setPage(pageId: BoardPageId) {
      if (pageId === activePageId) return
      pageCameras.set(activePageId, camera)
      activePageId = pageId
      selectedIds = []
      const remembered = pageCameras.get(pageId)
      if (remembered) {
        camera = remembered
      } else {
        const page = itemsOnPage(content, pageId)
        camera = fit(boardWorldBounds(page), viewport, 56, insets)
        pageCameras.set(pageId, camera)
      }
      options.onSelectionChange?.([])
      options.onPageChange?.(activePageId)
      scheduleDraw()
      emit()
    },

    setCamera(next: Camera) {
      hasFittedInitial = true
      camera = next
      pageCameras.set(activePageId, camera)
      scheduleDraw()
      emit()
    },

    fitPage,
    fitSection,
    fitRect,

    zoomIn() {
      const next = zoomStep(camera.zoom, 'in')
      if (next === null) return
      camera = zoomAt(camera, { x: viewport.width / 2, y: viewport.height / 2 }, next)
      pageCameras.set(activePageId, camera)
      scheduleDraw()
      emit()
    },

    zoomOut() {
      const next = zoomStep(camera.zoom, 'out')
      if (next === null) return
      camera = zoomAt(camera, { x: viewport.width / 2, y: viewport.height / 2 }, next)
      pageCameras.set(activePageId, camera)
      scheduleDraw()
      emit()
    },

    zoomTo(zoom: number) {
      camera = zoomAt(camera, { x: viewport.width / 2, y: viewport.height / 2 }, zoom)
      pageCameras.set(activePageId, camera)
      scheduleDraw()
      emit()
    },

    worldFromClient(clientX: number, clientY: number) {
      return toWorld(camera, screenFromEvent(clientX, clientY))
    },

    setSpaceHeld(held: boolean) {
      spaceHeld = held
    },

    destroy() {
      destroyed = true
      cancelAnimationFrame(rafId)
      resizeObserver.disconnect()
      themeObserver.disconnect()
      canvas.removeEventListener('pointerdown', onPointerDown)
      canvas.removeEventListener('pointermove', onPointerMove)
      canvas.removeEventListener('pointerup', onPointerUp)
      canvas.removeEventListener('pointercancel', onPointerCancel)
      canvas.removeEventListener('pointerleave', onPointerLeave)
      canvas.removeEventListener('wheel', onWheel)
      painter?.destroy()
      painter = null
      listeners.clear()
    },
  }
}
