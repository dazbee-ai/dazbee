// High-level Board canvas engine (`@dazbee/editor/board`): mounts CanvasKit WebGL painting on an
// HTMLCanvasElement, loads the Board's fonts, wires pointer/wheel gestures, presses on a take's
// chips and typing in a note, keeps per-page camera memory, and emits lightweight React state
// snapshots for the panels that stay HTML.
import {
  type BoardContent,
  type BoardNote,
  type BoardPageId,
  defaultBoardPageId,
  type Point,
  type Rect,
} from '@dazbee/schema'

import { type Camera, fit, type Insets, toScreen, toWorld, type Viewport, zoomAt, zoomStep } from '../canvas/camera.ts'
import { isStageField } from '../gestures/dom-input.ts'
import { editorStageField } from '../gestures/stage-field.ts'
import { loadCanvasKit } from '../vendor.ts'
import {
  canEditBoardNote,
  createBoardCameraMotion,
  hoveredSectionAt,
  reconcileContentUpdate,
} from './board-camera-glide.ts'
import { type BoardShown, createBoardPainter, NOTHING_SHOWN } from './board-draw.ts'
import type { BoardEngine, BoardEngineBaseOptions, BoardEngineSnapshot } from './board-engine-types.ts'
import { boardFonts } from './board-fonts.ts'
import { createBoardGestures, type GestureMode } from './board-gestures.ts'
import { type BoardTool, boardWorldBounds, itemsOnPage, sectionBoxes } from './board-layout.ts'
import { createBoardMotion } from './board-motion.ts'
import { movableTargets } from './board-moves.ts'
import { type BoardNoteField, boardNoteField } from './board-note-field.ts'
import { noteFitHeight, noteWords } from './board-text.ts'

export type { BoardEngine, BoardEngineSnapshot } from './board-engine-types.ts'

export interface BoardEngineOptions extends BoardEngineBaseOptions {
  canvas: HTMLCanvasElement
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
  let dragOffset: { ids: string[]; dx: number; dy: number; copy: boolean } | null = null
  let resizing: { id: string; rect: Rect; scale?: number | undefined } | null = null
  let rotating: { id: string; rotation: number } | null = null
  let lastScreen: Point | null = null
  let rafId = 0
  let destroyed = false
  let hasFittedInitial = false
  let shown: BoardShown = NOTHING_SHOWN
  const motion = createBoardMotion(content)
  const camMotion = createBoardCameraMotion()
  let hoveredSectionId: string | null = null
  const reducedMq =
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-reduced-motion: reduce)')
      : null
  let reducedMotion = reducedMq?.matches ?? false

  const pageCameras = new Map<BoardPageId, Camera>()
  const listeners = new Set<() => void>()
  let painter: ReturnType<typeof createBoardPainter> | null = null
  let fonts: ReturnType<typeof boardFonts> | null = null
  let noteField: BoardNoteField | null = null
  // Whether a press in the note being typed in is held: a drag selects its words.
  let selectingWords = false
  const fontsLoad = new AbortController()
  let cachedSnapshot: BoardEngineSnapshot | null = null
  let cachedRect: DOMRect | null = null
  const invalidateRect = () => void (cachedRect = null)
  const canvasRect = () => (cachedRect ??= canvas.getBoundingClientRect())

  function emit() {
    cachedSnapshot = null
    for (const listener of listeners) listener()
  }

  let currentGestureMode: () => GestureMode = () => ({ kind: 'idle' })

  function applyCamera(next: Camera, userMove = false) {
    if (userMove) camMotion.markUserMove(performance.now())
    camera = next
    pageCameras.set(activePageId, camera)
    scheduleDraw()
    emit()
  }

  reducedMq?.addEventListener(
    'change',
    () => {
      reducedMotion = reducedMq.matches
      const snap = reducedMotion ? camMotion.snapIfGliding() : null
      if (snap) applyCamera(snap)
      else scheduleDraw()
    },
    { signal: fontsLoad.signal },
  )

  function scheduleDraw() {
    if (destroyed || rafId !== 0) return
    rafId = requestAnimationFrame(() => {
      rafId = 0
      if (destroyed || !painter) return
      const now = performance.now()
      const glided = camMotion.step(now)
      if (glided) {
        camera = glided
        pageCameras.set(activePageId, camera)
        emit()
      }
      const motionFrame = motion.step(content, activePageId, now, reducedMotion, shown.failedTakeIds)
      painter.paint({
        content,
        pageId: activePageId,
        camera,
        viewport,
        dpr,
        selectedIds: new Set(selectedIds),
        dragOffset: dragOffset && { ...dragOffset, ids: new Set(dragOffset.ids) },
        resizing,
        rotating,
        gesture: currentGestureMode(),
        shown,
        typing: noteField?.typing() ?? null,
        motion: motionFrame,
      })
      if (noteField?.typing()) noteField.place()
      if (camMotion.isGliding() || motionFrame.active) scheduleDraw()
    })
  }

  function fitRect(rect: Rect) {
    hasFittedInitial = true
    camMotion.cancelGlide()
    applyCamera(fit(rect, viewport, 56, insets))
  }

  const fitPage = () => fitRect(boardWorldBounds(itemsOnPage(content, activePageId)))
  const fitSection = (sectionId: string): boolean => {
    const sec = sectionBoxes(itemsOnPage(content, activePageId)).find((s) => s.id === sectionId)
    if (!sec) return false
    fitRect(sec.rect)
    return true
  }
  const focusSection = (sectionId: string, opts?: { reason?: 'arrival' | 'user' }) => {
    const res = camMotion.focusSection(
      content,
      activePageId,
      sectionId,
      camera,
      viewport,
      insets,
      opts?.reason ?? 'user',
      performance.now(),
      reducedMotion,
    )
    if (res.status !== 'glided') return res.status
    hasFittedInitial = true
    if (res.snap) applyCamera(res.snap)
    else scheduleDraw()
    return 'glided' as const
  }
  const fitInitial = () => {
    if (!options.initialSectionId || !fitSection(options.initialSectionId)) fitPage()
  }

  const gestures = createBoardGestures({
    content: () => content,
    pageId: () => activePageId,
    camera: () => camera,
    viewport: () => viewport,
    tool: () => tool,
    selected: () => selectedIds,
    canEdit: options.canEdit,
    setCamera: (next) => applyCamera(next, true),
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
    onDragPreview: (ids, dx, dy, copy) => {
      const expanded = movableTargets(content, ids).map((item) => item.id)
      dragOffset = expanded.length > 0 && (dx !== 0 || dy !== 0) ? { ids: expanded, dx, dy, copy } : null
      options.onDragPreview?.(ids, dx, dy, copy)
      scheduleDraw()
      emit()
    },
    // The drag's end clears its offset, by an empty preview.
    onDragCommit: (ids, dx, dy, copy) => options.onDragCommit?.(ids, dx, dy, copy),
    onResizePreview: (part, id, rect, scale) => {
      resizing = rect && { id, rect, scale }
      options.onResizePreview?.(part, id, rect, scale)
      scheduleDraw()
    },
    onResizeCommit: (part, id, rect, scale) => options.onResizeCommit?.(part, id, rect, scale),
    onRotatePreview: (part, id, rotation) => {
      rotating = rotation !== null ? { id, rotation } : null
      options.onRotatePreview?.(part, id, rotation)
      scheduleDraw()
    },
    onRotateCommit: (part, id, rotation) => options.onRotateCommit?.(part, id, rotation),
    onCreateNote: (world, kind) => options.onCreateNote?.(world, camera.zoom, kind),
    onCreateSection: (world, ids) => options.onCreateSection?.(world, ids, camera.zoom),
    onCreateConnector: (from, to) => options.onCreateConnector?.(from, to),
    onCreateComment: (world) => options.onCreateComment?.(world),
    onPickComment: (id) => options.onPickComment?.(id),
    openCommentId: () => shown.openCommentId,
    onDismissComment: () => options.onDismissComment?.(),
    onGestureVisualChange: () => scheduleDraw(),
  })
  currentGestureMode = () => gestures.mode()

  const screenFromEvent = (clientX: number, clientY: number): Point => {
    const rect = canvasRect()
    return { x: clientX - rect.left, y: clientY - rect.top }
  }
  const updateHover = (next: string | null) => {
    if (next === hoveredSectionId) return
    hoveredSectionId = next
    motion.setHighlight(next, 'board')
    options.onHoverSection?.(next)
    scheduleDraw()
  }

  function updateCursor(screen: Point | null = lastScreen) {
    const mode = gestures.mode()
    if (mode.kind === 'pan') canvas.style.cursor = 'grabbing'
    else if (spaceHeld || tool === 'hand') canvas.style.cursor = 'grab'
    else if (tool !== 'select') canvas.style.cursor = 'crosshair'
    else canvas.style.cursor = (screen && gestures.cursorAt(screen)) || 'default'
  }

  const onPointerDown = (event: PointerEvent) => {
    const screen = screenFromEvent(event.clientX, event.clientY)
    lastScreen = screen
    const world = toWorld(camera, screen)
    if (noteField?.typing() && event.button === 0 && !spaceHeld && noteField.holds(world)) {
      canvas.setPointerCapture(event.pointerId)
      selectingWords = true
      noteField.press(world, event.shiftKey)
      return
    }
    noteField?.stop()
    const chip = event.button === 0 && !spaceHeld ? painter?.chipUnder(screen) : null
    if (chip) {
      if (chip.kind === 'tryAgain') options.onTryAgain?.(chip.takeId)
      else options.onOpenDesign?.(chip.takeId)
      return
    }
    canvas.setPointerCapture(event.pointerId)
    gestures.pointerDown({
      screen,
      button: event.button,
      shiftKey: event.shiftKey,
      spaceKey: spaceHeld,
      altKey: event.altKey,
    })
    updateCursor(screen)
  }

  const onPointerMove = (event: PointerEvent) => {
    const screen = screenFromEvent(event.clientX, event.clientY)
    lastScreen = screen
    const world = toWorld(camera, screen)
    if (selectingWords) noteField?.dragTo(world)
    else gestures.pointerMove(screen, event)
    updateCursor(screen)
    options.onPointerWorld?.(world)
    updateHover(gestures.mode().kind === 'idle' ? hoveredSectionAt(content, activePageId, world) : null)
  }

  const onPointerUp = (event: PointerEvent) => {
    if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId)
    if (selectingWords) {
      selectingWords = false
      return
    }
    const screen = screenFromEvent(event.clientX, event.clientY)
    lastScreen = screen
    gestures.pointerUp(screen, event)
    updateCursor(screen)
  }

  const onPointerCancel = (event: PointerEvent) => {
    if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId)
    selectingWords = false
    gestures.cancel()
    updateCursor()
  }

  const onPointerLeave = () => {
    lastScreen = null
    options.onPointerWorld?.(null)
    updateHover(null)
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

  for (const [ev, fn] of [
    ['pointerdown', onPointerDown],
    ['pointermove', onPointerMove],
    ['pointerup', onPointerUp],
    ['pointercancel', onPointerCancel],
    ['pointerleave', onPointerLeave],
  ] as const) {
    canvas.addEventListener(ev, fn as EventListener, { signal: fontsLoad.signal })
  }
  canvas.addEventListener('wheel', onWheel, { passive: false, signal: fontsLoad.signal })
  window.addEventListener(
    'keydown',
    (e) => {
      if (isStageField(e.target) && noteField?.key(e)) e.preventDefault()
    },
    { capture: true, signal: fontsLoad.signal },
  )
  window.addEventListener('resize', invalidateRect, { passive: true, signal: fontsLoad.signal })
  window.addEventListener('scroll', invalidateRect, { passive: true, capture: true, signal: fontsLoad.signal })

  const syncViewport = () => {
    viewport = { width: Math.max(1, canvas.clientWidth), height: Math.max(1, canvas.clientHeight) }
    painter?.resize(viewport.width, viewport.height, dpr)
    if (!hasFittedInitial && viewport.width > 10 && viewport.height > 10) fitInitial()
    else {
      scheduleDraw()
      emit()
    }
  }

  const resizeObserver = new ResizeObserver(() => {
    invalidateRect()
    dpr = window.devicePixelRatio || 1
    syncViewport()
  })
  resizeObserver.observe(canvas)
  const themeObserver = new MutationObserver(scheduleDraw)
  themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })

  void loadCanvasKit()
    .then((ck) => {
      if (destroyed) return
      const loaded = boardFonts({ ck, sources: options.fontSources, signal: fontsLoad.signal, arrived: scheduleDraw })
      fonts = loaded
      painter = createBoardPainter({
        ck,
        canvas,
        assetUrl: options.assetUrl,
        fonts: loaded.resources,
        onNeedsRedraw: scheduleDraw,
      })
      noteField = boardNoteField({
        ck,
        layout: painter.layout,
        note: (id) => content.notes[id],
        openField: (field) =>
          editorStageField({
            ...field,
            overlay: canvas,
            label: options.noteFieldLabel ?? '',
            signal: fontsLoad.signal,
          }),
        clientOf: (world) => {
          const at = toScreen(camera, world)
          const rect = canvasRect()
          return { x: rect.left + at.x, y: rect.top + at.y }
        },
        zoom: () => camera.zoom,
        changed: scheduleDraw,
        ended: (noteId, text, left) => options.onNoteTyped?.(noteId, text, left),
      })
      ready = true
      syncViewport()
    })
    .catch((err: unknown) => {
      if (destroyed) return
      error = err instanceof Error ? err.message : String(err)
      emit()
    })

  const zoomTo = (zoom: number) =>
    applyCamera(zoomAt(camera, { x: viewport.width / 2, y: viewport.height / 2 }, zoom), true)

  return {
    snapshot: () =>
      (cachedSnapshot ??= { pageId: activePageId, camera, viewport, tool, selectedIds, ready, error, dragOffset }),
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    setContent(next: BoardContent) {
      content = next
      motion.syncContent(next, performance.now())
      const r = reconcileContentUpdate(
        content,
        activePageId,
        selectedIds,
        noteField?.typing()?.noteId ?? null,
        gestures.mode(),
        dragOffset?.ids,
      )
      if (r.stopTyping) noteField?.stop()
      if (r.cancelGesture) gestures.cancel()
      if (r.pageGone) {
        pageCameras.delete(activePageId)
        dragOffset = resizing = rotating = null
        activePageId = r.nextPageId
        camera =
          pageCameras.get(activePageId) ??
          fit(boardWorldBounds(itemsOnPage(content, activePageId)), viewport, 56, insets)
        pageCameras.set(activePageId, camera)
        options.onPageChange?.(activePageId)
      }
      if (r.selectionChanged) options.onSelectionChange?.((selectedIds = r.nextSelectedIds))
      scheduleDraw()
      emit()
    },
    setTool(next: BoardTool) {
      noteField?.stop()
      tool = next
      updateCursor()
      emit()
    },
    setSelected(ids: readonly string[]) {
      selectedIds = [...ids]
      options.onSelectionChange?.(selectedIds)
      updateCursor()
      scheduleDraw()
      emit()
    },
    setShown(next: Partial<BoardShown>) {
      shown = { ...shown, ...next }
      scheduleDraw()
    },
    setPage(pageId: BoardPageId) {
      if (pageId === activePageId) return
      noteField?.stop()
      camMotion.cancelGlide()
      pageCameras.set(activePageId, camera)
      activePageId = pageId
      selectedIds = []
      camera = pageCameras.get(pageId) ?? fit(boardWorldBounds(itemsOnPage(content, pageId)), viewport, 56, insets)
      pageCameras.set(pageId, camera)
      options.onSelectionChange?.([])
      options.onPageChange?.(activePageId)
      scheduleDraw()
      emit()
    },
    setCamera(next: Camera) {
      hasFittedInitial = true
      applyCamera(next, true)
    },
    fitPage,
    fitSection,
    focusSection,
    setHighlightedSection(sectionId: string | null) {
      motion.setHighlight(sectionId, 'chat')
      scheduleDraw()
    },
    fitRect,
    noteFit(note: BoardNote): number | null {
      if (note.kind === 'swatch') return note.width
      const words = noteWords(note, '#000000FF')
      const laid = fonts?.has(words.family ?? '') ? painter?.layout(words) : null
      return laid ? noteFitHeight(note, laid.height) : null
    },
    zoomIn() {
      const next = zoomStep(camera.zoom, 'in')
      if (next !== null) zoomTo(next)
    },
    zoomOut() {
      const next = zoomStep(camera.zoom, 'out')
      if (next !== null) zoomTo(next)
    },
    zoomTo,
    worldFromClient: (clientX: number, clientY: number) => toWorld(camera, screenFromEvent(clientX, clientY)),
    editNote(noteId: string | null, client?: Point) {
      const note = noteId !== null ? content.notes[noteId] : undefined
      if (!noteField || noteId === null || !canEditBoardNote(content, activePageId, note, options.canEdit())) {
        noteField?.stop()
        return
      }
      const world = client && toWorld(camera, screenFromEvent(client.x, client.y))
      if (noteField.typing()?.noteId === noteId) {
        if (world) noteField.selectWord(world)
      } else noteField.start(noteId, world)
    },
    pauseNote: () => noteField?.pause(),
    setSpaceHeld(held: boolean) {
      spaceHeld = held
      updateCursor()
    },
    destroy() {
      destroyed = true
      cancelAnimationFrame(rafId)
      rafId = 0
      camMotion.cancelGlide()
      noteField?.stop()
      fontsLoad.abort()
      resizeObserver.disconnect()
      themeObserver.disconnect()
      painter?.destroy()
      fonts?.destroy()
      noteField = painter = fonts = null
      listeners.clear()
    },
  }
}
