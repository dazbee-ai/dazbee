// CanvasKit WebGL painter for the Board canvas (ADR-0026): everything on the board that follows the
// camera, in one pass per frame: the dot grid, sections and their names, connectors, pictures with an
// LRU GPU texture cache, a take's states and chips, sticky notes and their words, the picked items'
// outlines, handles and name, the marquee, comment pins and other people's cursors.
import type { CanvasKit, Color, GrDirectContext, Image as CkImage, Surface } from '@dazbee/canvaskit'
import { intersects } from '@dazbee/doc'
import type { RemoteBoardPresence } from '@dazbee/doc/board-sync'
import type { Resources } from '@dazbee/renderer'
import type { BoardContent, BoardPageId, Point } from '@dazbee/schema'

import { type Camera, toScreen, type Viewport, visibleRect } from '../canvas/camera.ts'
import type { GestureMode } from './board-gestures.ts'
import { dotGrid, itemsOnPage, sectionBoxes, stackOf } from './board-layout.ts'
import type { NoteTyping } from './board-note-field.ts'
import { boardText } from './board-text.ts'
import { drawBoardConnectors } from './draw/connectors.ts'
import { drawCursors } from './draw/cursors.ts'
import { dotGridPainter } from './draw/dot-grid.ts'
import type { BoardColours, DrawKit } from './draw/kit.ts'
import { drawNote } from './draw/notes.ts'
import { drawPicked } from './draw/picked.ts'
import { drawRef, drawTake } from './draw/pictures.ts'
import { drawPins } from './draw/pins.ts'
import { drawSectionNames, drawSections } from './draw/sections.ts'
import { drawTakeStates, type TakeWords } from './draw/take-states.ts'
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
}

/** What the board shows beside its content: other people, a take's progress, and what is open. */
export interface BoardShown {
  presences: readonly RemoteBoardPresence[]
  /** Each arriving take's percent, by take id. */
  arrivals: ReadonlyMap<string, number>
  retryingTakeId: string | null
  openCommentId: string | null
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
  dragOffset: { ids: ReadonlySet<string>; dx: number; dy: number } | null
  gesture: GestureMode
  shown: BoardShown
  /** The note being typed in, and what is typed; null when none is. */
  typing: NoteTyping | null
}

const MAX_CACHED_IMAGES = 160
/** The most a take's stack card and an outline reach past a picture, in screen pixels. */
const STACK_ROOM = 8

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

  // Laid-out words, kept between frames (freed on destroy)
  const text = boardText(ck, fonts)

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
    if (raw) colourCache.set(varName, parsed)
    return parsed
  }

  // LRU decoded CanvasKit image cache keyed by assetId + bounded retry cooldown for transient errors
  const images = new Map<string, CkImage>()
  const loading = new Set<string>()
  const retryAfter = new Map<string, number>()
  const abortController = new AbortController()
  const RETRY_COOLDOWN_MS = 10_000

  function ensureImage(assetId: string): CkImage | null {
    const hit = images.get(assetId)
    if (hit) {
      // Refresh LRU position
      images.delete(assetId)
      images.set(assetId, hit)
      return hit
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
        while (images.size >= MAX_CACHED_IMAGES) {
          const oldest = images.keys().next().value
          if (!oldest) break
          images.get(oldest)?.delete()
          images.delete(oldest)
        }
        images.set(assetId, decoded)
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
    const { content, pageId, camera, viewport, dpr, selectedIds, dragOffset, gesture, shown, typing } = input
    const c = surface.getCanvas()
    c.clear(ck.TRANSPARENT)
    c.save()
    c.scale(dpr, dpr)

    const dark = (canvas.ownerDocument?.documentElement.dataset.theme ?? '') === 'dark'
    const kit: DrawKit = {
      ck,
      c,
      fill: fillPaint,
      stroke: strokePaint,
      colours: colours(dark),
      text,
      camera,
      dark,
    }

    // Apply local drag offset in O(N) for smooth 60fps dragging
    const page = itemsOnPage(content, pageId)
    if (dragOffset && dragOffset.ids.size > 0) {
      for (let i = 0; i < page.takes.length; i += 1) {
        const entry = page.takes[i]
        if (entry && dragOffset.ids.has(entry[0])) {
          page.takes[i] = [entry[0], { ...entry[1], x: entry[1].x + dragOffset.dx, y: entry[1].y + dragOffset.dy }]
        }
      }
      for (let i = 0; i < page.refs.length; i += 1) {
        const entry = page.refs[i]
        if (entry && dragOffset.ids.has(entry[0])) {
          page.refs[i] = [entry[0], { ...entry[1], x: entry[1].x + dragOffset.dx, y: entry[1].y + dragOffset.dy }]
        }
      }
      for (let i = 0; i < page.notes.length; i += 1) {
        const entry = page.notes[i]
        if (entry && dragOffset.ids.has(entry[0])) {
          page.notes[i] = [entry[0], { ...entry[1], x: entry[1].x + dragOffset.dx, y: entry[1].y + dragOffset.dy }]
        }
      }
    }

    const sections = sectionBoxes(page)

    // 1. Subtle world dot grid, drawn by one shader over the viewport (skipped when zoomed way out)
    const grid = dotGrid(camera)
    if (grid) dots?.draw(c, grid, kit.colours.line, dark ? 0.5 : 0.7, viewport.width, viewport.height)

    // 2. Sections and connectors, on screen for crisp lines
    drawSections(kit, sections)
    drawBoardConnectors(kit, vertexPaint, page, sections, selectedIds, gesture, dpr)

    // 3. Pictures and notes, in world units
    c.save()
    c.translate(camera.x, camera.y)
    c.scale(camera.zoom, camera.zoom)
    // In their stacking order across kinds, so the newest item sits on top; only those the viewport
    // shows, with room for a take's stack card beside it.
    const margin = STACK_ROOM / camera.zoom
    const view = visibleRect(camera, viewport)
    const shownWorld = {
      x: view.x - margin,
      y: view.y - margin,
      width: view.width + margin * 2,
      height: view.height + margin * 2,
    }
    for (const item of stackOf(page)) {
      if (!intersects(item.value, shownWorld)) continue
      if (item.kind === 'take') drawTake(kit, item.value, ensureImage, imgPaint)
      else if (item.kind === 'ref') drawRef(kit, item.value, ensureImage, imgPaint)
      else drawNote(kit, item.value, typing?.noteId === item.id ? typing : null, shown.words.newNote)
    }
    c.restore()

    // 4. What sits over them on screen at a fixed size
    chips = drawTakeStates(kit, {
      page,
      words: shown.words,
      arrivals: shown.arrivals,
      retryingTakeId: shown.retryingTakeId,
      canEdit: shown.canEdit,
    })
    drawSectionNames(kit, sections, selectedIds)
    drawPicked(kit, page, sections, selectedIds)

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

    drawPins(kit, page, shown.openCommentId)
    drawCursors(kit, shown.presences, pageId)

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
      noteFill: themeColour('--note-fill', dark ? '#202a52' : '#d3dbff'),
      noteLine: themeColour('--note-line', dark ? '#3a467a' : '#b7c2ff'),
      connector: themeColour('--stage-connector', dark ? '#6f7787' : '#959dad'),
    }
  }

  /** The chip drawn under a point on screen in the last frame, which a press there runs; null when none. */
  function chipUnder(point: Point): TakeChip | null {
    return chipAt(chips, point)
  }

  function destroy() {
    destroyed = true
    abortController.abort()
    for (const img of images.values()) img.delete()
    images.clear()
    retryAfter.clear()
    surface?.delete()
    surface = null
    fillPaint.delete()
    strokePaint.delete()
    imgPaint.delete()
    vertexPaint.delete()
    dots?.delete()
    text.delete()
    gl.delete()
  }

  return { resize, paint, chipUnder, layout: text.layout, destroy }
}
