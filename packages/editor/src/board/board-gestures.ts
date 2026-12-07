// Pure gesture state machine for the Board canvas (ADR-0026): handles pan, zoom, select, Shift
// multi-select, marquee selection, item dragging with live preview deltas (snapped to the items
// round them, Shift in a straight line, Alt to copy), resizing from corners and side width handles,
// rotating pictures and notes from outside their corners (Shift snaps to 15°), hover cursors,
// connector creation, and one-click creation for sticky notes, sections, and comment pins.
import {
  type BoardContent,
  type BoardPageId,
  boxAround,
  defaultBoardPageId,
  type Point,
  type Rect,
} from '@dazbee/schema'

import { type Camera, toWorld, type Viewport, visibleRect, zoomAt } from '../canvas/camera.ts'
import { grabCursor, resizeCursor, rotateCursor } from '../canvas/cursors.ts'
import type { Grab } from '../gestures/hit-zones.ts'
import type { Targets } from '../layers/snap.ts'
import { angleOf, type Box, centreOf, type Handle, normalAngle, snapAngle } from '../layers/transform.ts'
import {
  type BoardHit,
  boardItemBox,
  type BoardTool,
  hitTestBoard,
  itemsInMarquee,
  itemsOnPage,
  type NoteKind,
  sectionBoxes,
} from './board-layout.ts'
import { movableTargets } from './board-moves.ts'
import {
  boardGrabAt,
  boardSnapTargets,
  handlesForBoardItem,
  resizeBoardBox,
  snapBoardMove,
  type SnapLine,
} from './board-snap.ts'

/** A part of the board that resizes from handles. */
export type ResizablePart = 'picture' | 'note' | 'section'
/** A part of the board that rotates from outside its corners. */
export type RotatablePart = 'picture' | 'note'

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
      /** Shift was held on an item already picked: a click without a move unpicks it. */
      unpickOnClick: boolean
      moved: boolean
      /** The move so far, snapped. */
      dx: number
      dy: number
      /** Alt is held: the drop copies what moves. */
      copy: boolean
      /** The box round everything the drag moves, where it started. */
      box: Rect
      targets: Targets
      snapLines: SnapLine[]
    }
  | {
      kind: 'resize'
      part: ResizablePart
      id: string
      handle: Handle
      start: Box
      rect: Rect
      keepRatio: boolean
      isText: boolean
      startScale: number
      scale?: number | undefined
      targets: Targets
      snapLines: SnapLine[]
    }
  | {
      kind: 'rotate'
      part: RotatablePart
      id: string
      centre: Point
      startRotation: number
      startAngle: number
      rotation: number
      cursorAngle: number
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
  altKey?: boolean
}

/** The keys held as the pointer moves or lifts. */
export interface HeldKeys {
  shiftKey: boolean
  altKey: boolean
}

export interface GestureCallbacks {
  content(): BoardContent
  pageId(): BoardPageId
  camera(): Camera
  viewport(): Viewport
  tool(): BoardTool
  selected(): readonly string[]
  canEdit(): boolean
  setCamera(camera: Camera): void
  setSelected(ids: string[]): void
  setTool(tool: BoardTool): void
  /** The picked items moving by `(dx, dy)`, or with `copy` a copy of them; no ids when the drag ends. */
  onDragPreview(ids: readonly string[], dx: number, dy: number, copy: boolean): void
  onDragCommit(ids: readonly string[], dx: number, dy: number, copy: boolean): void
  /** An item resizing to `rect` (and optional text `scale`); null when the resize ends. */
  onResizePreview(part: ResizablePart, id: string, rect: Rect | null, scale?: number): void
  onResizeCommit(part: ResizablePart, id: string, rect: Rect, scale?: number): void
  /** A picture or note rotating to `rotation` degrees; null when the rotation ends. */
  onRotatePreview?: (part: RotatablePart, id: string, rotation: number | null) => void
  onRotateCommit?: (part: RotatablePart, id: string, rotation: number) => void
  onCreateNote(world: Point, kind: NoteKind): void
  onCreateSection(world: Point, selectedIds: readonly string[]): void
  onCreateConnector(fromId: string, toId: string): void
  onCreateComment(world: Point): void
  onPickComment(commentId: string): void
  openCommentId?: () => string | null
  onDismissComment?: () => void
  onGestureVisualChange(): void
}

const DRAG_THRESHOLD_WORLD = 3
const NO_KEYS: HeldKeys = { shiftKey: false, altKey: false }

export function createBoardGestures(cb: GestureCallbacks) {
  let mode: GestureMode = { kind: 'idle' }

  const isConnectable = (hit: BoardHit | null): hit is { kind: 'picture' | 'note' | 'section'; id: string } =>
    hit !== null && (hit.kind === 'picture' || hit.kind === 'note' || hit.kind === 'section')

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
    const hit = hitTestBoard(page, world, event.screen, camera, sections, cb.openCommentId?.() ?? null)

    // Tool-specific creation (editors only)
    if (cb.canEdit()) {
      if (tool === 'note' || tool === 'text' || tool === 'swatch') {
        cb.onCreateNote(world, tool)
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
    cb.onDismissComment?.()

    // The one picked item's resize handles or outside-corner rotate ring
    const grabbed = cb.canEdit() ? grabUnder(content, cb.pageId(), cb.selected(), camera, event.screen) : null
    if (grabbed?.grab.kind === 'resize') {
      const view = visibleRect(camera, cb.viewport())
      const isCorner = grabbed.grab.handle.length === 2
      const keepRatio =
        grabbed.part === 'picture' || grabbed.noteKind === 'swatch' || (grabbed.noteKind === 'text' && isCorner)
      mode = {
        kind: 'resize',
        part: grabbed.part,
        id: grabbed.id,
        handle: grabbed.grab.handle,
        start: grabbed.start,
        rect: {
          x: grabbed.start.x,
          y: grabbed.start.y,
          width: grabbed.start.width,
          height: grabbed.start.height,
        },
        keepRatio,
        isText: grabbed.noteKind === 'text',
        startScale: grabbed.startScale,
        scale: grabbed.noteKind === 'text' ? grabbed.startScale : undefined,
        targets: boardSnapTargets(page, sections, new Set([grabbed.id]), view),
        snapLines: [],
      }
      cb.onGestureVisualChange()
      return
    }
    if (grabbed?.grab.kind === 'rotate' && grabbed.part !== 'section') {
      const centre = centreOf(grabbed.start)
      mode = {
        kind: 'rotate',
        part: grabbed.part,
        id: grabbed.id,
        centre,
        startRotation: grabbed.start.rotation,
        startAngle: angleOf(world, centre),
        rotation: grabbed.start.rotation,
        cursorAngle: grabbed.grab.angle,
      }
      cb.onGestureVisualChange()
      return
    }

    // Select / multi-select / drag / marquee
    if (hit) {
      const current = cb.selected()
      let nextSelected: string[]
      const unpickOnClick = event.shiftKey === true && current.includes(hit.id)
      if (unpickOnClick) {
        nextSelected = [...current]
      } else if (event.shiftKey) {
        nextSelected = [...current, hit.id]
        cb.setSelected(nextSelected)
      } else if (!current.includes(hit.id)) {
        nextSelected = [hit.id]
        cb.setSelected(nextSelected)
      } else {
        nextSelected = [...current]
      }

      const moving =
        cb.canEdit() && hit.kind !== 'connector' && nextSelected.length > 0 ? movableTargets(content, nextSelected) : []
      const box = moving.length > 0 ? boxAround(moving) : null
      if (box) {
        mode = {
          kind: 'drag',
          startWorld: world,
          currentWorld: world,
          ids: nextSelected,
          clickedId: hit.id,
          shiftKey: event.shiftKey,
          unpickOnClick,
          moved: false,
          dx: 0,
          dy: 0,
          copy: event.altKey === true,
          box,
          targets: boardSnapTargets(
            page,
            sections,
            new Set(moving.map((item) => item.id)),
            visibleRect(camera, cb.viewport()),
          ),
          snapLines: [],
        }
        cb.onGestureVisualChange()
      } else if (unpickOnClick) {
        cb.setSelected(current.filter((id) => id !== hit.id))
      } else if (!event.shiftKey && current.length > 1 && current.includes(hit.id)) {
        cb.setSelected([hit.id])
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

  function pointerMove(screen: Point, keys: HeldKeys = NO_KEYS): void {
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
      mode = dragTo(mode, world, camera, keys)
      if (mode.moved) cb.onDragPreview(mode.ids, mode.dx, mode.dy, mode.copy)
      cb.onGestureVisualChange()
      return
    }

    if (mode.kind === 'resize') {
      const sized = resizeBoardBox(
        mode.start,
        mode.handle,
        toWorld(camera, screen),
        mode.keepRatio,
        mode.targets,
        camera.zoom,
      )
      const scale =
        mode.isText && mode.handle.length === 2
          ? clampScale(mode.startScale * (sized.rect.width / Math.max(1, mode.start.width)))
          : mode.isText
            ? mode.startScale
            : undefined
      mode = { ...mode, rect: sized.rect, scale, snapLines: sized.snapLines }
      cb.onResizePreview(mode.part, mode.id, sized.rect, scale)
      cb.onGestureVisualChange()
      return
    }

    if (mode.kind === 'rotate') {
      const world = toWorld(camera, screen)
      const nowAngle = angleOf(world, mode.centre)
      const raw = normalAngle(mode.startRotation + (nowAngle - mode.startAngle))
      const rotation = keys.shiftKey ? normalAngle(snapAngle(raw)) : Math.round(raw * 10) / 10
      mode = { ...mode, rotation, cursorAngle: nowAngle }
      cb.onRotatePreview?.(mode.part, mode.id, rotation)
      cb.onGestureVisualChange()
      return
    }

    if (mode.kind === 'marquee') {
      const world = toWorld(camera, screen)
      mode = { ...mode, currentWorld: world }
      const page = itemsOnPage(cb.content(), cb.pageId())
      const inside = itemsInMarquee(page, rectFromPoints(mode.startWorld, world))
      const next = mode.additive ? [...new Set([...mode.baseSelected, ...inside])] : inside
      if (!sameIds(cb.selected(), next)) cb.setSelected(next)
      cb.onGestureVisualChange()
      return
    }

    if (mode.kind === 'connect') {
      mode = { ...mode, currentScreen: screen }
      cb.onGestureVisualChange()
    }
  }

  function pointerUp(screen: Point, keys: HeldKeys = NO_KEYS): void {
    const active = mode
    mode = { kind: 'idle' }

    if (active.kind === 'drag') {
      const camera = cb.camera()
      const done = active.moved ? dragTo(active, toWorld(camera, screen), camera, keys) : active
      if (done.moved && (done.dx !== 0 || done.dy !== 0)) {
        cb.onDragCommit(done.ids, done.dx, done.dy, done.copy)
      } else if (!done.moved && done.unpickOnClick) {
        cb.setSelected(done.ids.filter((id) => id !== done.clickedId))
      } else if (!done.moved && !done.shiftKey && done.ids.length > 1) {
        cb.setSelected([done.clickedId])
      }
      cb.onDragPreview([], 0, 0, false)
    } else if (active.kind === 'resize') {
      const { start, rect, scale } = active
      const same =
        rect.x === start.x &&
        rect.y === start.y &&
        rect.width === start.width &&
        rect.height === start.height &&
        (!active.isText || scale === active.startScale)
      if (!same) {
        if (scale !== undefined) cb.onResizeCommit(active.part, active.id, rect, scale)
        else cb.onResizeCommit(active.part, active.id, rect)
      }
      cb.onResizePreview(active.part, active.id, null)
    } else if (active.kind === 'rotate') {
      if (active.rotation !== active.startRotation) cb.onRotateCommit?.(active.part, active.id, active.rotation)
      cb.onRotatePreview?.(active.part, active.id, null)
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
    if (mode.kind === 'drag') cb.onDragPreview([], 0, 0, false)
    if (mode.kind === 'resize') cb.onResizePreview(mode.part, mode.id, null)
    if (mode.kind === 'rotate') cb.onRotatePreview?.(mode.part, mode.id, null)
    mode = { kind: 'idle' }
    cb.onGestureVisualChange()
  }

  /** The CSS cursor over `screen`, matching the design editor's resize and rotate cursors; empty for tool default. */
  function cursorAt(screen: Point): string {
    if (mode.kind === 'pan') return 'grabbing'
    if (mode.kind === 'resize') return resizeCursor(mode.handle, mode.start.rotation)
    if (mode.kind === 'rotate') return rotateCursor(mode.cursorAngle)
    if (mode.kind !== 'idle' || cb.tool() !== 'select' || !cb.canEdit()) return ''
    const selected = cb.selected()
    if (selected.length !== 1) return ''
    const grabbed = grabUnder(cb.content(), cb.pageId(), selected, cb.camera(), screen)
    return grabbed ? grabCursor(grabbed.grab, grabbed.start.rotation) : ''
  }

  return {
    mode: () => mode,
    pointerDown,
    pointerMove,
    pointerUp,
    wheel,
    cancel,
    cursorAt,
  }
}

type DragMode = Extract<GestureMode, { kind: 'drag' }>

/** Rounds and clamps a text item's font scale inside the schema bounds. */
function clampScale(scale: number): number {
  return Math.min(20, Math.max(0.05, Math.round(scale * 1000) / 1000))
}

/**
 * A drag with the pointer at `world`: moved once past the threshold, its move snapped to the items
 * round it, kept to one axis while Shift is held, and copying while Alt is.
 */
function dragTo(mode: DragMode, world: Point, camera: Camera, keys: HeldKeys): DragMode {
  const rawX = world.x - mode.startWorld.x
  const rawY = world.y - mode.startWorld.y
  const moved = mode.moved || Math.hypot(rawX, rawY) >= DRAG_THRESHOLD_WORLD / Math.max(camera.zoom, 0.1)
  if (!moved) return { ...mode, currentWorld: world }
  const snapped = snapBoardMove(mode.box, rawX, rawY, mode.targets, camera.zoom, keys.shiftKey)
  return {
    ...mode,
    currentWorld: world,
    moved,
    dx: snapped.dx,
    dy: snapped.dy,
    snapLines: snapped.snapLines,
    copy: keys.altKey,
  }
}

/** The handle or rotate zone of the one picked, unlocked picture, note or section under a point on screen; null when none. */
function grabUnder(
  content: BoardContent,
  pageId: BoardPageId,
  selected: readonly string[],
  camera: Camera,
  screen: Point,
): {
  part: ResizablePart
  id: string
  grab: Grab
  start: Box
  noteKind?: 'text' | 'swatch' | 'link' | undefined
  startScale: number
} | null {
  const [id] = selected
  if (id === undefined || selected.length !== 1) return null
  const sec = content.sections[id]
  const pic = content.pictures[id]
  const note = content.notes[id]
  const item = sec ?? pic ?? note
  if (!item || item.locked) return null
  const onPage = item.pageId !== undefined ? item.pageId === pageId : defaultBoardPageId(content) === pageId
  if (!onPage) return null
  const part: ResizablePart = sec ? 'section' : pic ? 'picture' : 'note'
  const start = boardItemBox(item)
  const { handles, rotate } = handlesForBoardItem(part, note?.kind)
  const grab = boardGrabAt(start, handles, rotate, camera, screen)
  if (!grab) return null
  return { part, id, grab, start, noteKind: note?.kind, startScale: note?.scale ?? 1 }
}

/** Normalizes two corner points into a non-negative width/height rect. */
function rectFromPoints(a: Point, b: Point): Rect {
  const x = Math.min(a.x, b.x)
  const y = Math.min(a.y, b.y)
  return { x, y, width: Math.abs(b.x - a.x), height: Math.abs(b.y - a.y) }
}

/** Whether two selection id lists hold the exact same ids in the same order. */
function sameIds(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((id, i) => id === b[i])
}
