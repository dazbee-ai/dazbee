// High-level Board canvas engine (`@dazbee/editor/board`): mounts CanvasKit WebGL painting on an
// HTMLCanvasElement, loads the Board's fonts, wires pointer/wheel gestures, presses on a take's
// chips and typing in a note, keeps per-page camera memory, and emits lightweight React state
// snapshots for the panels that stay HTML.
import {
  type BoardContent,
  type BoardNote,
  type BoardPageId,
  defaultBoardPageId,
  orderedBoardPages,
  type Point,
  type Rect,
} from '@dazbee/schema'

import { type Camera, fit, type Insets, toScreen, toWorld, type Viewport, zoomAt, zoomStep } from '../canvas/camera.ts'
import type { FontSources } from '../font-loads.ts'
import { isStageField } from '../gestures/dom-input.ts'
import { editorStageField } from '../gestures/stage-field.ts'
import { loadCanvasKit } from '../vendor.ts'
import { type BoardShown, createBoardPainter, NOTHING_SHOWN } from './board-draw.ts'
import { boardFonts } from './board-fonts.ts'
import { createBoardGestures, type GestureCallbacks, type GestureMode, type ResizablePart } from './board-gestures.ts'
import { type BoardTool, boardWorldBounds, idsOnBoard, itemsOnPage, sectionBoxes } from './board-layout.ts'
import { movableTargets } from './board-moves.ts'
import { type BoardNoteField, boardNoteField } from './board-note-field.ts'
import { noteFitHeight, noteWords } from './board-text.ts'

export interface BoardEngineSnapshot {
  pageId: BoardPageId
  camera: Camera
  viewport: Viewport
  tool: BoardTool
  selectedIds: readonly string[]
  ready: boolean
  error: string | null
  dragOffset: { ids: readonly string[]; dx: number; dy: number; copy: boolean } | null
}

export interface BoardEngineOptions {
  canvas: HTMLCanvasElement
  initialContent: BoardContent
  initialPageId?: BoardPageId
  initialSectionId?: string | undefined
  canEdit: () => boolean
  assetUrl: (assetId: string) => string
  /** Where the Board's font comes from: the brand's font catalog. */
  fontSources: FontSources
  insets?: Insets
  /** The picked items moving by `(dx, dy)`, or with `copy` a copy of them; no ids when the drag ends. */
  onDragPreview?: (ids: readonly string[], dx: number, dy: number, copy: boolean) => void
  onDragCommit?: (ids: readonly string[], dx: number, dy: number, copy: boolean) => void
  /** An item resizing to `rect`; null when the resize ends. */
  onResizePreview?: (part: ResizablePart, id: string, rect: Rect | null) => void
  onResizeCommit?: (part: ResizablePart, id: string, rect: Rect) => void
  /** Makes a sticky note, or with `text` a text item, at a world point. */
  onCreateNote?: (world: Point, zoom: number, kind: Parameters<GestureCallbacks['onCreateNote']>[1]) => void
  onCreateSection?: (world: Point, selectedIds: readonly string[], zoom: number) => void
  onCreateConnector?: (fromId: string, toId: string) => void
  onCreateComment?: (world: Point) => void
  onPickComment?: (commentId: string) => void
  onRequestPictureUpload?: (world: Point) => void
  /** A press on a failed take's Try again chip. */
  onTryAgain?: (takeId: string) => void
  /** A press on a take's Open design chip. */
  onOpenDesign?: (takeId: string) => void
  /** A typing session in a note, or a burst of it ended by a pause, left new words, to write as one undo step. */
  onNoteTyped?: (noteId: string, text: string, left: boolean) => void
  /** The name of the field a note is typed through, for a screen reader. */
  noteFieldLabel?: string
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
  /** Sets what the board shows beside its content: other people, a take's progress, what is open, and its words. */
  setShown(shown: Partial<BoardShown>): void
  setPage(pageId: BoardPageId): void
  setCamera(camera: Camera): void
  fitPage(): void
  fitSection(sectionId: string): void
  fitRect(rect: Rect): void
  /** The height `note` fits its words in, laid out in the Board's fonts; null while they load. */
  noteFit(note: BoardNote): number | null
  zoomIn(): void
  zoomOut(): void
  zoomTo(zoom: number): void
  worldFromClient(clientX: number, clientY: number): Point
  /**
   * Starts typing in a note on the canvas, with the caret at a client point in it; again in the
   * note typed in, selects the word there. With null, ends the typing session.
   */
  editNote(noteId: string | null, client?: Point): void
  /** Writes the words typed so far in a note and keeps typing, as a pause does: the tab was hidden. */
  pauseNote(): void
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
  let dragOffset: { ids: string[]; dx: number; dy: number; copy: boolean } | null = null
  let resizing: { id: string; rect: Rect } | null = null
  let rafId = 0
  let destroyed = false
  let hasFittedInitial = false
  let shown: BoardShown = NOTHING_SHOWN

  const pageCameras = new Map<BoardPageId, Camera>()
  const listeners = new Set<() => void>()
  let painter: ReturnType<typeof createBoardPainter> | null = null
  let fonts: ReturnType<typeof boardFonts> | null = null
  let noteField: BoardNoteField | null = null
  // Whether a press in the note being typed in is held: a drag selects its words.
  let selectingWords = false
  const fontsLoad = new AbortController()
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
        dragOffset: dragOffset && { ...dragOffset, ids: new Set(dragOffset.ids) },
        resizing,
        gesture: currentGestureMode(),
        shown,
        typing: noteField?.typing() ?? null,
      })
      if (noteField?.typing()) noteField.place()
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
    viewport: () => viewport,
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
    onDragPreview: (ids, dx, dy, copy) => {
      const expanded = movableTargets(content, ids).map((item) => item.id)
      dragOffset = expanded.length > 0 && (dx !== 0 || dy !== 0) ? { ids: expanded, dx, dy, copy } : null
      options.onDragPreview?.(ids, dx, dy, copy)
      scheduleDraw()
      emit()
    },
    // The drag's end clears its offset, by an empty preview.
    onDragCommit: (ids, dx, dy, copy) => options.onDragCommit?.(ids, dx, dy, copy),
    onResizePreview: (part, id, rect) => {
      resizing = rect && { id, rect }
      options.onResizePreview?.(part, id, rect)
      scheduleDraw()
    },
    onResizeCommit: (part, id, rect) => options.onResizeCommit?.(part, id, rect),
    onCreateNote: (world, kind) => options.onCreateNote?.(world, camera.zoom, kind),
    onCreateSection: (world, ids) => options.onCreateSection?.(world, ids, camera.zoom),
    onCreateConnector: (from, to) => options.onCreateConnector?.(from, to),
    onCreateComment: (world) => options.onCreateComment?.(world),
    onPickComment: (id) => options.onPickComment?.(id),
    onRequestPictureUpload: (world) => options.onRequestPictureUpload?.(world),
    onGestureVisualChange: () => scheduleDraw(),
  })
  currentGestureMode = () => gestures.mode()

  function screenFromEvent(clientX: number, clientY: number): Point {
    const rect = canvas.getBoundingClientRect()
    return { x: clientX - rect.left, y: clientY - rect.top }
  }

  const onPointerDown = (event: PointerEvent) => {
    const world = toWorld(camera, screenFromEvent(event.clientX, event.clientY))
    if (noteField?.typing() && event.button === 0 && !spaceHeld && noteField.holds(world)) {
      canvas.setPointerCapture(event.pointerId)
      selectingWords = true
      noteField.press(world, event.shiftKey)
      return
    }
    noteField?.stop()
    const chip =
      event.button === 0 && !spaceHeld ? painter?.chipUnder(screenFromEvent(event.clientX, event.clientY)) : null
    if (chip) {
      if (chip.kind === 'tryAgain') options.onTryAgain?.(chip.takeId)
      else options.onOpenDesign?.(chip.takeId)
      return
    }
    canvas.setPointerCapture(event.pointerId)
    gestures.pointerDown({
      screen: screenFromEvent(event.clientX, event.clientY),
      button: event.button,
      shiftKey: event.shiftKey,
      spaceKey: spaceHeld,
      altKey: event.altKey,
    })
  }

  const onPointerMove = (event: PointerEvent) => {
    const screen = screenFromEvent(event.clientX, event.clientY)
    if (selectingWords) noteField?.dragTo(toWorld(camera, screen))
    else gestures.pointerMove(screen, event)
    options.onPointerWorld?.(toWorld(camera, screen))
  }

  const onPointerUp = (event: PointerEvent) => {
    if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId)
    if (selectingWords) {
      selectingWords = false
      return
    }
    gestures.pointerUp(screenFromEvent(event.clientX, event.clientY), event)
  }

  const onPointerCancel = (event: PointerEvent) => {
    if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId)
    selectingWords = false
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
  // A key typed in a note's field that its typing takes: Escape, Up and Down.
  window.addEventListener(
    'keydown',
    (event) => {
      if (isStageField(event.target) && noteField?.key(event)) event.preventDefault()
    },
    { capture: true, signal: fontsLoad.signal },
  )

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
      const loaded = boardFonts({ ck, sources: options.fontSources, signal: fontsLoad.signal, arrived: scheduleDraw })
      fonts = loaded
      painter = createBoardPainter({
        ck,
        canvas,
        assetUrl: options.assetUrl,
        fonts: loaded.resources,
        onNeedsRedraw: scheduleDraw,
      })
      const drawn = painter
      noteField = boardNoteField({
        ck,
        layout: drawn.layout,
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
          const rect = canvas.getBoundingClientRect()
          return { x: rect.left + at.x, y: rect.top + at.y }
        },
        zoom: () => camera.zoom,
        changed: scheduleDraw,
        ended: (noteId, text, left) => options.onNoteTyped?.(noteId, text, left),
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
      const typed = noteField?.typing()
      if (typed && !content.notes[typed.noteId]) noteField?.stop()
      const pages = orderedBoardPages(content)
      const pageGone = !pages.some((p) => p.id === activePageId)
      if (pageGone) {
        pageCameras.delete(activePageId)
        gestures.cancel()
        dragOffset = null
        resizing = null
        activePageId = pages[0]?.id ?? defaultBoardPageId(content)
        const remembered = pageCameras.get(activePageId)
        if (remembered) {
          camera = remembered
        } else {
          camera = fit(boardWorldBounds(itemsOnPage(content, activePageId)), viewport, 56, insets)
          pageCameras.set(activePageId, camera)
        }
        options.onPageChange?.(activePageId)
      }
      const kept = pageGone ? [] : idsOnBoard(content, selectedIds)
      if (kept.length !== selectedIds.length || pageGone) options.onSelectionChange?.((selectedIds = kept))
      scheduleDraw()
      emit()
    },

    setTool(next: BoardTool) {
      noteField?.stop()
      tool = next
      emit()
    },

    setSelected(ids: readonly string[]) {
      selectedIds = [...ids]
      options.onSelectionChange?.(selectedIds)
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
    noteFit(note: BoardNote): number | null {
      if (note.kind === 'swatch') return note.width
      const words = noteWords(note, '#000000FF')
      const laid = fonts?.has(words.family ?? '') ? painter?.layout(words) : null
      return laid ? noteFitHeight(note, laid.height) : null
    },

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

    editNote(noteId: string | null, client?: Point) {
      if (!noteField || noteId === null || content.notes[noteId]?.kind === 'swatch') {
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
    },

    destroy() {
      noteField?.stop()
      noteField = null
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
      fontsLoad.abort()
      fonts?.destroy()
      fonts = null
      listeners.clear()
    },
  }
}
