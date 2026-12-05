// Pure gesture state machine for the Board canvas (ADR-0026): handles pan, zoom, select, Shift
// multi-select, marquee selection, item dragging with live preview deltas, connector creation, and
// one-click creation for sticky notes, sections, and comment pins.
import type { BoardContent, BoardPageId, Point, Rect } from '@dazbee/schema'

import { type Camera, toWorld, zoomAt } from '../canvas/camera.ts'
import {
  type BoardHit,
  type BoardTool,
  hitTestBoard,
  itemsInMarquee,
  itemsOnPage,
  sectionBoxes,
} from './board-layout.ts'

export type GestureMode =
  | { kind: 'idle' }
  | { kind: 'pan'; startScreen: Point; startCamera: Camera }
  | {
      kind: 'drag'
      startWorld: Point
      currentWorld: Point
      ids: string[]
      clickedId: string
      shiftKey: boolean
      moved: boolean
    }
  | {
      kind: 'marquee'
      startWorld: Point
      currentWorld: Point
      additive: boolean
      baseSelected: string[]
    }
  | { kind: 'connect'; fromId: string; currentScreen: Point }

export interface BoardPointerEvent {
  screen: Point
  button: number
  shiftKey: boolean
  spaceKey: boolean
}

export interface GestureCallbacks {
  content(): BoardContent
  pageId(): BoardPageId
  camera(): Camera
  tool(): BoardTool
  selected(): readonly string[]
  canEdit(): boolean
  setCamera(camera: Camera): void
  setSelected(ids: string[]): void
  setTool(tool: BoardTool): void
  onDragPreview(ids: readonly string[], dx: number, dy: number): void
  onDragCommit(ids: readonly string[], dx: number, dy: number): void
  onCreateNote(world: Point): void
  onCreateSection(world: Point, selectedIds: readonly string[]): void
  onCreateConnector(fromId: string, toId: string): void
  onCreateComment(world: Point): void
  onPickComment(commentId: string): void
  onRequestRefUpload(world: Point): void
  onGestureVisualChange(): void
}

const DRAG_THRESHOLD_WORLD = 3

/** Normalizes two corner points into a non-negative width/height rect. */
export function rectFromPoints(a: Point, b: Point): Rect {
  const x = Math.min(a.x, b.x)
  const y = Math.min(a.y, b.y)
  return { x, y, width: Math.abs(b.x - a.x), height: Math.abs(b.y - a.y) }
}

export function createBoardGestures(cb: GestureCallbacks) {
  let mode: GestureMode = { kind: 'idle' }

  const isConnectable = (hit: BoardHit | null): hit is { kind: 'take' | 'ref' | 'note' | 'section'; id: string } =>
    hit !== null && (hit.kind === 'take' || hit.kind === 'ref' || hit.kind === 'note' || hit.kind === 'section')

  function pointerDown(event: BoardPointerEvent): void {
    const camera = cb.camera()
    const tool = cb.tool()
    const world = toWorld(camera, event.screen)

    // Middle mouse, Space+drag, or Hand tool always pans (even for Reviewers)
    if (event.button === 1 || event.spaceKey || tool === 'hand') {
      mode = { kind: 'pan', startScreen: event.screen, startCamera: camera }
      cb.onGestureVisualChange()
      return
    }
    if (event.button !== 0) return

    const content = cb.content()
    const page = itemsOnPage(content, cb.pageId())
    const sections = sectionBoxes(page)
    const hit = hitTestBoard(page, world, event.screen, camera, sections)

    // Tool-specific creation (editors only)
    if (cb.canEdit()) {
      if (tool === 'note') {
        cb.onCreateNote(world)
        cb.setTool('select')
        return
      }
      if (tool === 'comment') {
        cb.onCreateComment(world)
        cb.setTool('select')
        return
      }
      if (tool === 'section') {
        cb.onCreateSection(world, cb.selected())
        cb.setTool('select')
        return
      }
      if (tool === 'ref') {
        cb.onRequestRefUpload(world)
        cb.setTool('select')
        return
      }
      if (tool === 'connector') {
        if (isConnectable(hit)) {
          mode = { kind: 'connect', fromId: hit.id, currentScreen: event.screen }
          cb.onGestureVisualChange()
        }
        return
      }
    }

    // Comment pin click always opens its thread (even for Reviewers)
    if (hit?.kind === 'comment') {
      cb.onPickComment(hit.id)
      return
    }

    // Select / multi-select / drag / marquee
    if (hit) {
      const current = cb.selected()
      let nextSelected: string[]
      if (event.shiftKey) {
        nextSelected = current.includes(hit.id) ? current.filter((id) => id !== hit.id) : [...current, hit.id]
        cb.setSelected(nextSelected)
      } else if (!current.includes(hit.id)) {
        nextSelected = [hit.id]
        cb.setSelected(nextSelected)
      } else {
        nextSelected = [...current]
      }

      if (cb.canEdit() && hit.kind !== 'connector' && nextSelected.length > 0) {
        mode = {
          kind: 'drag',
          startWorld: world,
          currentWorld: world,
          ids: nextSelected,
          clickedId: hit.id,
          shiftKey: event.shiftKey,
          moved: false,
        }
        cb.onGestureVisualChange()
      }
      return
    }

    // Clicked empty canvas: start marquee (or clear selection)
    const baseSelected = event.shiftKey ? [...cb.selected()] : []
    if (!event.shiftKey) cb.setSelected([])
    mode = {
      kind: 'marquee',
      startWorld: world,
      currentWorld: world,
      additive: event.shiftKey,
      baseSelected,
    }
    cb.onGestureVisualChange()
  }

  function pointerMove(screen: Point): void {
    if (mode.kind === 'idle') return
    const camera = cb.camera()

    if (mode.kind === 'pan') {
      cb.setCamera({
        ...mode.startCamera,
        x: mode.startCamera.x + (screen.x - mode.startScreen.x),
        y: mode.startCamera.y + (screen.y - mode.startScreen.y),
      })
      return
    }

    if (mode.kind === 'drag') {
      const world = toWorld(camera, screen)
      const dx = world.x - mode.startWorld.x
      const dy = world.y - mode.startWorld.y
      const moved = mode.moved || Math.hypot(dx, dy) >= DRAG_THRESHOLD_WORLD / Math.max(camera.zoom, 0.1)
      mode = { ...mode, currentWorld: world, moved }
      if (moved) cb.onDragPreview(mode.ids, dx, dy)
      cb.onGestureVisualChange()
      return
    }

    if (mode.kind === 'marquee') {
      const world = toWorld(camera, screen)
      mode = { ...mode, currentWorld: world }
      const page = itemsOnPage(cb.content(), cb.pageId())
      const inside = itemsInMarquee(page, rectFromPoints(mode.startWorld, world))
      const next = mode.additive ? [...new Set([...mode.baseSelected, ...inside])] : inside
      cb.setSelected(next)
      cb.onGestureVisualChange()
      return
    }

    if (mode.kind === 'connect') {
      mode = { ...mode, currentScreen: screen }
      cb.onGestureVisualChange()
    }
  }

  function pointerUp(screen: Point): void {
    const active = mode
    mode = { kind: 'idle' }

    if (active.kind === 'drag') {
      const world = toWorld(cb.camera(), screen)
      const dx = world.x - active.startWorld.x
      const dy = world.y - active.startWorld.y
      if (active.moved && (dx !== 0 || dy !== 0)) {
        cb.onDragCommit(active.ids, dx, dy)
      } else if (!active.moved && !active.shiftKey && active.ids.length > 1) {
        cb.setSelected([active.clickedId])
      }
      cb.onDragPreview([], 0, 0)
    } else if (active.kind === 'connect') {
      const camera = cb.camera()
      const world = toWorld(camera, screen)
      const page = itemsOnPage(cb.content(), cb.pageId())
      const hit = hitTestBoard(page, world, screen, camera, sectionBoxes(page))
      if (isConnectable(hit) && hit.id !== active.fromId) {
        cb.onCreateConnector(active.fromId, hit.id)
        cb.setTool('select')
      }
    }

    cb.onGestureVisualChange()
  }

  function wheel(screen: Point, deltaX: number, deltaY: number, zoomGesture: boolean): void {
    const camera = cb.camera()
    if (zoomGesture) {
      const factor = Math.exp(-deltaY * 0.004)
      cb.setCamera(zoomAt(camera, screen, camera.zoom * factor))
      return
    }
    cb.setCamera({
      ...camera,
      x: camera.x - deltaX,
      y: camera.y - deltaY,
    })
  }

  function cancel(): void {
    if (mode.kind === 'drag') cb.onDragPreview([], 0, 0)
    mode = { kind: 'idle' }
    cb.onGestureVisualChange()
  }

  return {
    mode: () => mode,
    pointerDown,
    pointerMove,
    pointerUp,
    wheel,
    cancel,
  }
}
