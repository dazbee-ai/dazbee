// Pure Board camera glide, parent+child focus bounds, hovered-section hit testing, and gesture guards (#493).
import {
  type BoardContent,
  type BoardNote,
  type BoardPageId,
  boxAround,
  defaultBoardPageId,
  orderedBoardPages,
  type Point,
  type Rect,
} from '@dazbee/schema'

import { type Camera, fit, type Insets, type Viewport } from '../canvas/camera.ts'
import type { GestureMode } from './board-gestures.ts'
import { idsOnBoard, itemsOnPage, pageOfItem, sectionBoxes } from './board-layout.ts'
import { BOARD_MOTION, clamp01, easeInOutCubic } from './board-motion.ts'
import { movableTargets } from './board-moves.ts'

export interface CameraGlide {
  readonly startedAt: number
  readonly duration: number
  readonly from: Camera
  readonly to: Camera
}

export interface BoardCameraMotion {
  isGliding(): boolean
  markUserMove(now: number): void
  cancelGlide(): void
  snapIfGliding(): Camera | null
  step(now: number): Camera | null
  focusSection(
    content: BoardContent,
    pageId: BoardPageId,
    sectionId: string,
    camera: Camera,
    viewport: Viewport,
    insets: Insets,
    reason: 'arrival' | 'user',
    now: number,
    reduced: boolean,
  ): { status: 'glided'; snap?: Camera } | { status: 'deferred' | 'missing' }
}

/** Pure idle-gated camera glide controller (no DOM globals). */
export function createBoardCameraMotion(): BoardCameraMotion {
  let glide: CameraGlide | null = null
  let lastUserMoveAt = -1e9

  return {
    isGliding: () => glide !== null,
    markUserMove(now) {
      glide = null
      lastUserMoveAt = now
    },
    cancelGlide() {
      glide = null
    },
    snapIfGliding() {
      const target = glide?.to ?? null
      glide = null
      return target
    },
    step(now) {
      if (!glide) return null
      const p = clamp01((now - glide.startedAt) / Math.max(1, glide.duration))
      const e = easeInOutCubic(p)
      const next: Camera = {
        x: glide.from.x + (glide.to.x - glide.from.x) * e,
        y: glide.from.y + (glide.to.y - glide.from.y) * e,
        zoom: glide.from.zoom + (glide.to.zoom - glide.from.zoom) * e,
      }
      if (p >= 1) glide = null
      return next
    },
    focusSection(content, pageId, sectionId, camera, viewport, insets, reason, now, reduced) {
      const rect = focusRectForSection(content, pageId, sectionId)
      if (!rect) return { status: 'missing' }
      if (reason === 'arrival' && now - lastUserMoveAt <= BOARD_MOTION.idle) return { status: 'deferred' }
      const target = fit(rect, viewport, 56, insets)
      if (reduced) {
        glide = null
        return { status: 'glided', snap: target }
      }
      glide = { startedAt: now, duration: BOARD_MOTION.glide, from: { ...camera }, to: target }
      return { status: 'glided' }
    },
  }
}

/**
 * World bounding box to focus when landing on `sectionId`: includes its title room, and for a
 * child tree branch (with an incoming connector from a parent take or section on the same page),
 * unions the child section with its parent section so the branch relationship stays visible.
 */
export function focusRectForSection(content: BoardContent, pageId: BoardPageId, sectionId: string): Rect | null {
  const page = itemsOnPage(content, pageId)
  const boxes = sectionBoxes(page)
  const target = boxes.find((b) => b.id === sectionId)
  if (!target) return null

  const rects: Rect[] = [
    { x: target.rect.x, y: target.rect.y - 40, width: target.rect.width, height: target.rect.height + 40 },
  ]

  for (const [, conn] of page.connectors) {
    if (conn.to !== sectionId) continue
    const fromPic = content.pictures[conn.from]
    const parentSecId = fromPic?.sectionId ?? (content.sections[conn.from] ? conn.from : undefined)
    if (!parentSecId || parentSecId === sectionId) continue
    const parent = boxes.find((b) => b.id === parentSecId)
    if (parent) {
      rects.push({
        x: parent.rect.x,
        y: parent.rect.y - 40,
        width: parent.rect.width,
        height: parent.rect.height + 40,
      })
      break
    }
  }

  return boxAround(rects)
}

/** Returns the section id directly under `world` (either via a picture inside it or its box/header). */
export function hoveredSectionAt(content: BoardContent, pageId: BoardPageId, world: Point): string | null {
  const page = itemsOnPage(content, pageId)
  for (let i = page.pictures.length - 1; i >= 0; i -= 1) {
    const entry = page.pictures[i]
    if (!entry) continue
    const [, pic] = entry
    if (!pic.sectionId) continue
    if (world.x >= pic.x && world.x <= pic.x + pic.width && world.y >= pic.y && world.y <= pic.y + pic.height) {
      return pic.sectionId
    }
  }
  const boxes = sectionBoxes(page)
  for (let i = boxes.length - 1; i >= 0; i -= 1) {
    const sec = boxes[i]
    if (!sec) continue
    const r = sec.rect
    if (world.x >= r.x && world.x <= r.x + r.width && world.y >= r.y - 36 && world.y <= r.y + r.height) {
      return sec.id
    }
  }
  return null
}

/** Whether an active board gesture's target left the page or became locked after a content update. */
export function gestureInvalidated(
  content: BoardContent,
  activePageId: BoardPageId,
  active: GestureMode,
  dragIds: readonly string[] | undefined,
): boolean {
  const fallback = defaultBoardPageId(content)
  const onPage = (item: { pageId?: BoardPageId | undefined } | undefined) =>
    item !== undefined && pageOfItem(item.pageId, fallback) === activePageId
  const recordOf = (id: string) => content.pictures[id] ?? content.notes[id] ?? content.sections[id]
  const badTarget = (id: string) => {
    const rec = recordOf(id)
    return !onPage(rec) || Boolean(rec?.locked)
  }
  return (
    (active.kind === 'resize' && badTarget(active.id)) ||
    (active.kind === 'rotate' && badTarget(active.id)) ||
    (active.kind === 'connect' && !onPage(recordOf(active.fromId))) ||
    (active.kind === 'drag' &&
      (movableTargets(content, active.ids).every((t) => !onPage(recordOf(t.id))) ||
        Boolean(dragIds?.some((id) => badTarget(id)))))
  )
}

/** Pure content-change reconciliation for `createBoardEngine.setContent`. */
export function reconcileContentUpdate(
  content: BoardContent,
  activePageId: BoardPageId,
  selectedIds: readonly string[],
  typingNoteId: string | null,
  activeGesture: GestureMode,
  dragIds: readonly string[] | undefined,
): {
  pageGone: boolean
  nextPageId: BoardPageId
  stopTyping: boolean
  cancelGesture: boolean
  nextSelectedIds: string[]
  selectionChanged: boolean
} {
  const pages = orderedBoardPages(content)
  const fallback = defaultBoardPageId(content)
  const pageGone = !pages.some((p) => p.id === activePageId)
  const nextPageId = pageGone ? (pages[0]?.id ?? fallback) : activePageId
  const note = typingNoteId ? content.notes[typingNoteId] : undefined
  const noteOnPage = note !== undefined && pageOfItem(note.pageId, fallback) === activePageId
  const stopTyping = Boolean(typingNoteId && (pageGone || !noteOnPage || note?.locked))
  const cancelGesture = pageGone || gestureInvalidated(content, activePageId, activeGesture, dragIds)
  const nextSelectedIds = pageGone ? [] : idsOnBoard(content, selectedIds)
  const selectionChanged = pageGone || nextSelectedIds.length !== selectedIds.length
  return { pageGone, nextPageId, stopTyping, cancelGesture, nextSelectedIds, selectionChanged }
}
export function canEditBoardNote(
  content: BoardContent,
  activePageId: BoardPageId,
  note: BoardNote | undefined,
  canEdit: boolean,
): note is BoardNote {
  if (!note || !canEdit || note.locked || note.kind === 'swatch' || note.kind === 'link') return false
  return pageOfItem(note.pageId, defaultBoardPageId(content)) === activePageId
}
