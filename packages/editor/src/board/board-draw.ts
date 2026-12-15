// CanvasKit WebGL painter for the Board canvas (ADR-0026): everything on the board that follows the
// camera, in one pass per frame: the dot grid, sections and their names, connectors, pictures with an
// LRU GPU texture cache, an AI picture's states and chips, sticky notes and their words, the picked items'
// outlines, handles and name, the snap lines of a move or resize, the marquee, comment pins and other people's cursors.
import type { CanvasKit, Color, GrDirectContext, Image as CkImage, Surface } from '@dazbee/canvaskit'
import { intersects } from '@dazbee/doc'
import type { RemoteBoardPresence } from '@dazbee/doc/board-sync'
import type { Resources } from '@dazbee/renderer'
import type { BoardContent, BoardPageId, Point, Rect } from '@dazbee/schema'

import { type Camera, toScreen, type Viewport, visibleRect } from '../canvas/camera.ts'
import type { GestureMode } from './board-gestures.ts'
import {
  boardItemBounds,
  type BoardSectionBox,
  connectableWorldBoxes,
  dotGrid,
  itemsOnPage,
  type PageItems,
  sectionBoxes,
  type StackedItem,
  stackOf,
  SWATCH_SIDE,
} from './board-layout.ts'
import type { BoardMotionFrame } from './board-motion.ts'
import type { NoteTyping } from './board-note-field.ts'
import { boardText, noteFitHeight, noteWords } from './board-text.ts'
import { drawBoardConnectors, drawConnectorLabels } from './draw/connectors.ts'
import { cursorArrowPath, drawCursors } from './draw/cursors.ts'
import { dotGridPainter } from './draw/dot-grid.ts'
import type { BoardColours, DrawKit } from './draw/kit.ts'
import { drawLink } from './draw/links.ts'
import { drawNote } from './draw/notes.ts'
import { drawPicked, drawSnapLines, pickedName } from './draw/picked.ts'
import { drawPicture } from './draw/pictures.ts'
import { drawPins } from './draw/pins.ts'
import { drawSectionNames, drawSections } from './draw/sections.ts'
import { drawTakeStates, takeStarPath, type TakeWords } from './draw/take-states.ts'
import { chipAt, type TakeChip } from './take-chips.ts'

export interface BoardDrawDeps {
  ck: CanvasKit
  canvas: HTMLCanvasElement
  assetUrl: (assetId: string) => string
  /** The Board's fonts registered with CanvasKit, or null while they load: no words are drawn until then. */
  fonts: () => Resources | null
  onNeedsRedraw: () => void
}

/** The words the board draws, in the person's language. */
export interface BoardMessages extends TakeWords {
  newNote: string
  /** An empty text item's placeholder. */
  newText: string
}

/** What the board shows beside its content: other people, a take's progress, and what is open. */
export interface BoardShown {
  presences: readonly RemoteBoardPresence[]
  /** Each arriving take's percent, by take id. */
  arrivals: ReadonlyMap<string, number>
  /** Takes whose live job failed even before boards.content wrote their failed state. */
  failedTakeIds?: ReadonlySet<string> | undefined
  retryingTakeId: string | null
  openCommentId: string | null
  pendingCommentAt: Point | null
  canEdit: boolean
  words: BoardMessages
}

export interface BoardPaintInput {
  content: BoardContent
  pageId: BoardPageId
  camera: Camera
  viewport: Viewport
  dpr: number
  selectedIds: ReadonlySet<string>
  /** The picked items moving by the drag, or with `copy` copies of them moving while they stay. */
  dragOffset: { ids: ReadonlySet<string>; dx: number; dy: number; copy: boolean } | null
  /** The item resizing, at its size (and optional text scale) so far. */
  resizing: { id: string; rect: Rect; scale?: number | undefined } | null
  /** The picture or note rotating, at its angle so far. */
  rotating: { id: string; rotation: number } | null
  gesture: GestureMode
  shown: BoardShown
  /** The note being typed in, and what is typed; null when none is. */
  typing: NoteTyping | null
  /** Per-frame motion choreography readout (Spec B, #493). */
  motion?: BoardMotionFrame | undefined
}

interface CachedImage {
  image: CkImage
  bytes: number
}

interface PageLayout {
  content: BoardContent
  pageId: BoardPageId
  page: PageItems
  sections: BoardSectionBox[]
  stack: StackedItem[]
  worldBoxes: Map<string, Rect>
}

/** What the board shows before it is told: no one else, no progress, nothing open, no words. */
export const NOTHING_SHOWN: BoardShown = {
  presences: [],
  arrivals: new Map(),
  retryingTakeId: null,
  openCommentId: null,
  pendingCommentAt: null,
  canEdit: false,
  words: {
    waiting: '',
    failed: '',
    tryAgain: '',
    retrying: '',
    openDesign: '',
    newNote: '',
    newText: '',
    version: String,
  },
}
const MAX_CACHED_IMAGES = 160
const MAX_CACHED_BYTES = 128 * 1024 * 1024
/** The most a take's stack card and an outline reach past a picture, in screen pixels. */
const STACK_ROOM = 8
/** Vertical and horizontal margin for a colour swatch's label lines below its square, at `SWATCH_SIDE`. */
const SWATCH_LABEL_ROOM = 40
/** Synthetic id prefix for Alt-copy drag previews so copies draw on top without detaching originals' connectors/pins. */
const COPY_PREVIEW_PREFIX = '\uffffcopy:'

export function createBoardPainter({ ck, canvas, assetUrl, fonts, onNeedsRedraw }: BoardDrawDeps) {
  const maybeGl = ck.MakeWebGLContext(ck.GetWebGLContext(canvas))
  if (!maybeGl) throw new Error('this browser has no WebGL')
  const gl: GrDirectContext = maybeGl

  let surface: Surface | null = null
  let destroyed = false
  // The chips drawn in the last frame, on screen.
  let chips: TakeChip[] = []

  // Reusable paints (freed on destroy)
  const fillPaint = new ck.Paint()
  fillPaint.setStyle(ck.PaintStyle.Fill)
  fillPaint.setAntiAlias(true)

  const strokePaint = new ck.Paint()
  strokePaint.setStyle(ck.PaintStyle.Stroke)
  strokePaint.setAntiAlias(true)

  const imgPaint = new ck.Paint()
  imgPaint.setAntiAlias(true)

  const dots = dotGridPainter(ck)
  const vertexPaint = new ck.Paint()
  const cursorArrow = cursorArrowPath(ck)
  const takeStar = takeStarPath(ck)

  // Laid-out words, kept between frames (freed on destroy)
  const text = boardText(ck, fonts)

  // Derived page layout cached by (content, pageId) so pan/zoom/hover never re-sort the board
  let cachedLayout: PageLayout | null = null

  function layoutFor(content: BoardContent, pageId: BoardPageId): PageLayout {
    if (cachedLayout && cachedLayout.content === content && cachedLayout.pageId === pageId) return cachedLayout
    const page = itemsOnPage(content, pageId)
    const sections = sectionBoxes(page)
    const stack = stackOf(page)
    const worldBoxes = connectableWorldBoxes(page, sections)
    cachedLayout = { content, pageId, page, sections, stack, worldBoxes }
    return cachedLayout
  }

  // Theme token cache (refreshed whenever `data-theme` changes)
  let cachedTheme: string | undefined
  const colourCache = new Map<string, Color>()

  function themeColour(varName: string, fallback: string): Color {
    const theme = canvas.ownerDocument?.documentElement.dataset.theme ?? ''
    if (theme !== cachedTheme) {
      colourCache.clear()
      cachedTheme = theme
    }
    const existing = colourCache.get(varName)
    if (existing) return existing
    const raw = getComputedStyle(canvas).getPropertyValue(varName).trim()
    const parsed = ck.parseColorString(raw || fallback)
    colourCache.set(varName, parsed)
    return parsed
  }

  // LRU decoded CanvasKit image cache keyed by assetId + byte budget + visible-frame pin + bounded retry cooldown
  const images = new Map<string, CachedImage>()
  let cachedBytes = 0
  const usedThisFrame = new Set<string>()
  const loading = new Set<string>()
  const retryAfter = new Map<string, number>()
  const abortController = new AbortController()
  const RETRY_COOLDOWN_MS = 10_000

  function ensureImage(assetId: string): CkImage | null {
    usedThisFrame.add(assetId)
    const hit = images.get(assetId)
    if (hit) {
      // Refresh LRU position
      images.delete(assetId)
      images.set(assetId, hit)
      return hit.image
    }
    if (loading.has(assetId) || destroyed) return null
    const blockedUntil = retryAfter.get(assetId)
    if (blockedUntil !== undefined && Date.now() < blockedUntil) return null
    retryAfter.delete(assetId)
    loading.add(assetId)
    void fetch(assetUrl(assetId), { signal: abortController.signal })
      .then((res) => {
        if (!res.ok) throw new Error(`asset ${res.status}`)
        return res.arrayBuffer()
      })
      .then((buf) => {
        loading.delete(assetId)
        if (destroyed) return
        const decoded = ck.MakeImageFromEncoded(buf)
        if (!decoded) {
          retryAfter.set(assetId, Date.now() + RETRY_COOLDOWN_MS)
          return
        }
        const bytes = decoded.width() * decoded.height() * 4
        const prev = images.get(assetId)
        if (prev) {
          prev.image.delete()
          cachedBytes -= prev.bytes
          images.delete(assetId)
        }
        for (const [key, entry] of images) {
          if (images.size < MAX_CACHED_IMAGES && cachedBytes + bytes <= MAX_CACHED_BYTES) break
          if (usedThisFrame.has(key)) continue
          entry.image.delete()
          cachedBytes -= entry.bytes
          images.delete(key)
        }
        images.set(assetId, { image: decoded, bytes })
        cachedBytes += bytes
        onNeedsRedraw()
      })
      .catch(() => {
        loading.delete(assetId)
        if (!destroyed) retryAfter.set(assetId, Date.now() + RETRY_COOLDOWN_MS)
      })
    return null
  }

  function resize(width: number, height: number, dpr: number) {
    if (destroyed) return
    const pw = Math.max(1, Math.round(width * dpr))
    const ph = Math.max(1, Math.round(height * dpr))
    if (surface && canvas.width === pw && canvas.height === ph) return
    canvas.width = pw
    canvas.height = ph
    surface?.delete()
    surface = ck.MakeOnScreenGLSurface(gl, pw, ph, ck.ColorSpace.SRGB)
  }

  function paint(input: BoardPaintInput): boolean {
    if (!surface || destroyed) return false
    const {
      content,
      pageId,
      camera,
      viewport,
      dpr,
      selectedIds,
      dragOffset,
      resizing,
      rotating,
      gesture,
      shown,
      typing,
      motion,
    } = input
    usedThisFrame.clear()
    const c = surface.getCanvas()
    c.clear(ck.TRANSPARENT)
    c.save()
    c.scale(dpr, dpr)

    const view = visibleRect(camera, viewport)
    const dark = (canvas.ownerDocument?.documentElement.dataset.theme ?? '') === 'dark'
    const kit: DrawKit = {
      ck,
      c,
      fill: fillPaint,
      stroke: strokePaint,
      colours: colours(dark),
      text,
      camera,
      viewport,
      view,
      dark,
      motion,
    }

    const base = layoutFor(content, pageId)
    const hasPreview = Boolean((dragOffset && dragOffset.ids.size > 0) || resizing || rotating)
    let page = base.page
    let sections = base.sections
    let stack = base.stack
    let worldBoxes = base.worldBoxes
    if (hasPreview) {
      page = { ...base.page }
      if (dragOffset && dragOffset.ids.size > 0) {
        page.pictures = withDragged(page.pictures, dragOffset)
        page.notes = withDragged(page.notes, dragOffset)
        page.sections = withDragged(page.sections, dragOffset)
      }
      if (resizing) {
        const sized = <T extends Rect>(entry: [string, T]): [string, T] =>
          entry[0] === resizing.id ? [entry[0], { ...entry[1], ...resizing.rect }] : entry
        page.pictures = page.pictures.map(sized)
        page.notes = page.notes.map(([id, note]) => {
          if (id !== resizing.id) return [id, note]
          const next = {
            ...note,
            ...resizing.rect,
            ...(resizing.scale !== undefined ? { scale: resizing.scale } : {}),
          }
          const laid = next.kind === 'swatch' ? null : text.layout(noteWords(next, '#000000FF'))
          return [id, laid ? { ...next, height: noteFitHeight(next, laid.height) } : next]
        })
        page.sections = page.sections.map(sized)
      }
      if (rotating) {
        const turned = <T extends { rotation?: number | undefined }>(entry: [string, T]): [string, T] =>
          entry[0] === rotating.id ? [entry[0], { ...entry[1], rotation: rotating.rotation }] : entry
        page.pictures = page.pictures.map(turned)
        page.notes = page.notes.map(turned)
      }
      sections = sectionBoxes(page)
      stack = stackOf(page)
      worldBoxes = connectableWorldBoxes(page, sections)
    }

    // 1. Subtle world dot grid, drawn by one shader over the viewport (skipped when zoomed way out)
    const grid = dotGrid(camera)
    if (grid) dots?.draw(c, grid, kit.colours.line, dark ? 0.5 : 0.7, viewport.width, viewport.height)

    // 2. Sections and connectors, on screen for crisp lines
    drawSections(kit, sections)
    const connectorLabels = drawBoardConnectors(kit, vertexPaint, page, worldBoxes, selectedIds, gesture, dpr)

    // 3. Pictures and notes, in world units
    c.save()
    c.translate(camera.x, camera.y)
    c.scale(camera.zoom, camera.zoom)
    // In their stacking order across kinds, so the newest item sits on top; only those the viewport
    // shows, with room for a take's stack card beside it (and a swatch's label lines below it).
    const margin = STACK_ROOM / camera.zoom
    const shownWorld = {
      x: view.x - margin,
      y: view.y - margin,
      width: view.width + margin * 2,
      height: view.height + margin * 2,
    }
    for (const item of stack) {
      const bounds = boardItemBounds(item.value)
      const cullBounds =
        item.kind === 'note' && item.value.kind === 'swatch'
          ? {
              x: bounds.x,
              y: bounds.y,
              width: bounds.width + SWATCH_LABEL_ROOM * (item.value.width / SWATCH_SIDE),
              height: bounds.height + SWATCH_LABEL_ROOM * (item.value.width / SWATCH_SIDE),
            }
          : bounds
      if (!intersects(cullBounds, shownWorld)) continue
      const rot = item.value.rotation
      if (rot) {
        c.save()
        c.rotate(rot, item.value.x + item.value.width / 2, item.value.y + item.value.height / 2)
      }
      if (item.kind === 'picture')
        drawPicture(kit, item.id, item.value, ensureImage, imgPaint, shown.failedTakeIds?.has(item.id) ?? false)
      else if (item.value.kind === 'link') drawLink(kit, item.value, ensureImage, imgPaint)
      else
        drawNote(kit, item.value, typing?.noteId === item.id ? typing : null, {
          note: shown.words.newNote,
          text: shown.words.newText,
        })
      if (rot) c.restore()
    }
    c.restore()

    // 4. What sits over them on screen at a fixed size
    chips = drawTakeStates(kit, {
      page,
      words: shown.words,
      arrivals: shown.arrivals,
      failedTakeIds: shown.failedTakeIds,
      retryingTakeId: shown.retryingTakeId,
      canEdit: shown.canEdit,
      star: takeStar,
    })
    const named = pickedName(kit, page, selectedIds)
    drawSectionNames(kit, sections, selectedIds, named?.box ?? null)
    drawConnectorLabels(kit, connectorLabels)
    drawPicked(kit, page, sections, selectedIds, named)

    if (gesture.kind === 'marquee') {
      const a = toScreen(camera, gesture.startWorld)
      const b = toScreen(camera, gesture.currentWorld)
      const rect = ck.XYWHRect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(b.x - a.x), Math.abs(b.y - a.y))
      fillPaint.setColor(kit.colours.accent)
      fillPaint.setAlphaf(0.1)
      c.drawRect(rect, fillPaint)
      fillPaint.setAlphaf(1)
      strokePaint.setColor(kit.colours.accent)
      strokePaint.setStrokeWidth(1.5)
      c.drawRect(rect, strokePaint)
    }

    if (gesture.kind === 'drag' || gesture.kind === 'resize') drawSnapLines(kit, gesture.snapLines)

    drawPins(kit, page, worldBoxes, shown.openCommentId, shown.pendingCommentAt)
    drawCursors(kit, shown.presences, pageId, cursorArrow)

    c.restore()
    surface.flush()
    return true
  }

  /** The theme's colours, read from its tokens. */
  function colours(dark: boolean): BoardColours {
    return {
      accent: themeColour('--accent', dark ? '#4d6bff' : '#3355ff'),
      accentText: themeColour('--accent-text', dark ? '#93a7ff' : '#2440e0'),
      onAccent: themeColour('--on-accent', '#ffffff'),
      line: themeColour('--line-strong', dark ? '#2c303a' : '#d5d9e2'),
      surface: themeColour('--surface', dark ? '#16181d' : '#f7f8fb'),
      card: themeColour('--raised', dark ? '#1d2028' : '#eef0f5'),
      bg: themeColour('--bg', dark ? '#0e100f' : '#ffffff'),
      text: themeColour('--text', dark ? '#ecefed' : '#1b1e1c'),
      muted: themeColour('--text-muted', dark ? '#8f9792' : '#636a66'),
      connector: themeColour('--stage-connector', dark ? '#6f7787' : '#959dad'),
      board: {
        yellow: themeColour('--board-yellow', dark ? '#5b5122' : '#ffefa3'),
        pink: themeColour('--board-pink', dark ? '#5c3140' : '#ffd3de'),
        green: themeColour('--board-green', dark ? '#244a31' : '#cdefd4'),
        blue: themeColour('--board-blue', dark ? '#24375c' : '#d2e1ff'),
        purple: themeColour('--board-purple', dark ? '#3b2f5e' : '#e3d7ff'),
        grey: themeColour('--board-grey', dark ? '#383c3a' : '#e6e9e7'),
      },
    }
  }

  /** The chip drawn under a point on screen in the last frame, which a press there runs; null when none. */
  function chipUnder(point: Point): TakeChip | null {
    return chipAt(chips, point)
  }

  function destroy() {
    destroyed = true
    abortController.abort()
    for (const entry of images.values()) entry.image.delete()
    images.clear()
    cachedBytes = 0
    usedThisFrame.clear()
    retryAfter.clear()
    cachedLayout = null
    surface?.delete()
    surface = null
    fillPaint.delete()
    strokePaint.delete()
    imgPaint.delete()
    vertexPaint.delete()
    cursorArrow.delete()
    takeStar.delete()
    dots?.delete()
    text.delete()
    gl.delete()
  }

  return { resize, paint, chipUnder, layout: text.layout, destroy }
}

/**
 * A page's items with those the local drag carries moved by its offset; while it copies, the items
 * stay at their ids (so connectors and comment pins stay anchored) and their moved copies are added
 * on top with synthetic ids.
 */
function withDragged<T extends { x: number; y: number }>(
  entries: [string, T][],
  offset: { ids: ReadonlySet<string>; dx: number; dy: number; copy: boolean },
): [string, T][] {
  if (!offset.copy) {
    return entries.map((entry) => {
      const [id, item] = entry
      return offset.ids.has(id) ? [id, { ...item, x: item.x + offset.dx, y: item.y + offset.dy }] : entry
    })
  }
  const copies: [string, T][] = []
  for (const [id, item] of entries) {
    if (offset.ids.has(id)) {
      copies.push([`${COPY_PREVIEW_PREFIX}${id}`, { ...item, x: item.x + offset.dx, y: item.y + offset.dy }])
    }
  }
  return [...entries, ...copies]
}
