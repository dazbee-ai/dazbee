// CanvasKit WebGL painter for the Board canvas (ADR-0026): renders the dot grid, section boxes,
// GPU-triangulated connectors (`connectorMeshes`), take & ref image cards with an LRU GPU texture
// cache, sticky notes, marquee selection, and live connector drag previews at 60fps.
import type { Canvas, CanvasKit, Color, GrDirectContext, Image as CkImage, Surface } from '@dazbee/canvaskit'
import type { BoardContent, BoardPageId, Rect } from '@dazbee/schema'

import { type Camera, toScreen, type Viewport } from '../canvas/camera.ts'
import { connectorMeshes } from '../canvas/connector-mesh.ts'
import { type ConnectorCurve, connectorCurve } from '../canvas/connectors.ts'
import type { GestureMode } from './board-gestures.ts'
import {
  boardConnectorsShown,
  connectableWorldBoxes,
  DEFAULT_NOTE_SIZE,
  itemsOnPage,
  sectionBoxes,
} from './board-layout.ts'

export interface BoardDrawDeps {
  ck: CanvasKit
  canvas: HTMLCanvasElement
  assetUrl: (assetId: string) => string
  onNeedsRedraw: () => void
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
}

const MAX_CACHED_IMAGES = 160
const SECTION_RADIUS = 14
const CARD_RADIUS = 10
const NOTE_RADIUS = 8

export function createBoardPainter({ ck, canvas, assetUrl, onNeedsRedraw }: BoardDrawDeps) {
  const maybeGl = ck.MakeWebGLContext(ck.GetWebGLContext(canvas))
  if (!maybeGl) throw new Error('this browser has no WebGL')
  const gl: GrDirectContext = maybeGl

  let surface: Surface | null = null
  let destroyed = false

  // Reusable paints (freed on destroy)
  const fillPaint = new ck.Paint()
  fillPaint.setStyle(ck.PaintStyle.Fill)
  fillPaint.setAntiAlias(true)

  const strokePaint = new ck.Paint()
  strokePaint.setStyle(ck.PaintStyle.Stroke)
  strokePaint.setAntiAlias(true)

  const imgPaint = new ck.Paint()
  imgPaint.setAntiAlias(true)

  const vertexPaint = new ck.Paint()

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

  function drawConnectors(c: Canvas, curves: readonly ConnectorCurve[], colour: Color, width: number, dpr: number) {
    if (curves.length === 0) return
    const meshes = connectorMeshes(curves, width, 1 / Math.max(1, dpr))
    for (const mesh of meshes) {
      if (mesh.indices.length === 0) continue
      const cols = new Float32Array(mesh.alphas.length * 4)
      for (let i = 0; i < mesh.alphas.length; i += 1) {
        const a = mesh.alphas[i] ?? 1
        cols[i * 4] = colour[0] ?? 0
        cols[i * 4 + 1] = colour[1] ?? 0
        cols[i * 4 + 2] = colour[2] ?? 0
        cols[i * 4 + 3] = (colour[3] ?? 1) * a
      }
      const verts = ck.MakeVertices(ck.VertexMode.Triangles, mesh.positions, null, cols, mesh.indices, false)
      try {
        c.drawVertices(verts, ck.BlendMode.Dst, vertexPaint)
      } finally {
        verts.delete()
      }
    }
  }

  function paint(input: BoardPaintInput): boolean {
    if (!surface || destroyed) return false
    const { content, pageId, camera, viewport, dpr, selectedIds, dragOffset, gesture } = input
    const c = surface.getCanvas()
    c.clear(ck.TRANSPARENT)
    c.save()
    c.scale(dpr, dpr)

    const isDark = (canvas.ownerDocument?.documentElement.dataset.theme ?? '') === 'dark'
    const accent = themeColour('--accent', isDark ? '#4d6bff' : '#3355ff')
    const line = themeColour('--line-strong', isDark ? '#2c303a' : '#d5d9e2')
    const surfaceCol = themeColour('--surface', isDark ? '#16181d' : '#f7f8fb')
    const cardBg = themeColour('--raised', isDark ? '#1d2028' : '#eef0f5')
    const noteBg = themeColour('--note-fill', isDark ? '#202a52' : '#d3dbff')
    const noteBorder = themeColour('--note-line', isDark ? '#3a467a' : '#b7c2ff')
    const connectorCol = themeColour('--stage-connector', isDark ? '#6f7787' : '#959dad')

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

    // 1. Subtle world dot grid (skipped when zoomed way out to keep GPU light)
    const step = 28 * camera.zoom
    if (step >= 10) {
      fillPaint.setColor(themeColour('--line-strong', isDark ? '#2a2e38' : '#d5d9e2'))
      fillPaint.setAlphaf(isDark ? 0.5 : 0.7)
      const ox = ((camera.x % step) + step) % step
      const oy = ((camera.y % step) + step) % step
      for (let x = ox; x < viewport.width; x += step) {
        for (let y = oy; y < viewport.height; y += step) {
          c.drawCircle(x, y, 1, fillPaint)
        }
      }
      fillPaint.setAlphaf(1)
    }

    // 2. Section containers (screen space for crisp 1px borders)
    for (const sec of sections) {
      const tl = toScreen(camera, { x: sec.rect.x, y: sec.rect.y })
      const sw = sec.rect.width * camera.zoom
      const sh = sec.rect.height * camera.zoom
      const rr = ck.RRectXY(ck.XYWHRect(tl.x, tl.y, sw, sh), SECTION_RADIUS, SECTION_RADIUS)
      fillPaint.setColor(surfaceCol)
      fillPaint.setAlphaf(isDark ? 0.48 : 0.55)
      c.drawRRect(rr, fillPaint)
      fillPaint.setAlphaf(1)

      const picked = selectedIds.has(sec.id)
      strokePaint.setColor(picked ? accent : line)
      strokePaint.setStrokeWidth(picked ? 2 : 1)
      c.drawRRect(rr, strokePaint)
    }

    // 3. Connectors (WebGL triangle meshes reusing Editor's `connectorMeshes`)
    const shownConns = boardConnectorsShown(page, camera, sections)
    const restingCurves: ConnectorCurve[] = []
    const pickedCurves: ConnectorCurve[] = []
    for (const conn of shownConns) {
      if (selectedIds.has(conn.id)) pickedCurves.push(conn.curve)
      else restingCurves.push(conn.curve)
    }
    drawConnectors(c, restingCurves, connectorCol, 1.5, dpr)
    drawConnectors(c, pickedCurves, accent, 2.25, dpr)

    // In-progress connector drag preview
    if (gesture.kind === 'connect') {
      const worldBoxes = connectableWorldBoxes(page, sections)
      const fromRect = worldBoxes.get(gesture.fromId)
      if (fromRect) {
        const tl = toScreen(camera, { x: fromRect.x, y: fromRect.y })
        const fromScreen: Rect = {
          x: tl.x,
          y: tl.y,
          width: fromRect.width * camera.zoom,
          height: fromRect.height * camera.zoom,
        }
        const cursorBox: Rect = {
          x: gesture.currentScreen.x - 4,
          y: gesture.currentScreen.y - 4,
          width: 8,
          height: 8,
        }
        drawConnectors(c, [connectorCurve(fromScreen, cursorBox)], accent, 2, dpr)
      }
    }

    // 4. Takes & Refs (world space clipped to rounded cards)
    c.save()
    c.translate(camera.x, camera.y)
    c.scale(camera.zoom, camera.zoom)

    const drawCard = (id: string, rect: Rect, assetId: string | undefined, hasStack: boolean, isWaiting: boolean) => {
      const radius = CARD_RADIUS / Math.max(camera.zoom, 0.35)
      if (hasStack) {
        const offset = 6 / Math.max(camera.zoom, 0.4)
        const backRr = ck.RRectXY(
          ck.XYWHRect(rect.x + offset, rect.y - offset * 0.5, rect.width, rect.height),
          radius,
          radius,
        )
        fillPaint.setColor(cardBg)
        c.drawRRect(backRr, fillPaint)
        strokePaint.setColor(line)
        strokePaint.setStrokeWidth(1 / camera.zoom)
        c.drawRRect(backRr, strokePaint)
      }

      const cardRr = ck.RRectXY(ck.XYWHRect(rect.x, rect.y, rect.width, rect.height), radius, radius)
      fillPaint.setColor(cardBg)
      c.drawRRect(cardRr, fillPaint)

      const img = assetId && !isWaiting ? ensureImage(assetId) : null
      if (img) {
        c.save()
        c.clipRRect(cardRr, ck.ClipOp.Intersect, true)
        const src = ck.XYWHRect(0, 0, img.width(), img.height())
        const dst = ck.XYWHRect(rect.x, rect.y, rect.width, rect.height)
        c.drawImageRectOptions(img, src, dst, ck.FilterMode.Linear, ck.MipmapMode.Linear, imgPaint)
        c.restore()
      }

      const picked = selectedIds.has(id)
      strokePaint.setColor(picked ? accent : line)
      strokePaint.setStrokeWidth((picked ? 2.5 : 1) / camera.zoom)
      c.drawRRect(cardRr, strokePaint)
    }

    for (const [id, take] of page.takes) {
      drawCard(
        id,
        take,
        take.assetId,
        (take.versions?.length ?? 0) > 1,
        take.state === 'waiting' || take.state === 'running' || take.state === 'failed',
      )
    }

    for (const [id, ref] of page.refs) {
      drawCard(id, ref, ref.assetId, false, false)
    }

    // 5. Sticky notes (cards rendered on WebGL; text rendered crisply in thin DOM overlay)
    for (const [id, note] of page.notes) {
      // The corners scale with the note, as its words do, so a note keeps its shape at every zoom.
      const r = (NOTE_RADIUS * note.width) / DEFAULT_NOTE_SIZE.width
      const rr = ck.RRectXY(ck.XYWHRect(note.x, note.y, note.width, note.height), r, r)
      fillPaint.setColor(noteBg)
      c.drawRRect(rr, fillPaint)
      const picked = selectedIds.has(id)
      strokePaint.setColor(picked ? accent : noteBorder)
      strokePaint.setStrokeWidth((picked ? 2.2 : 1) / camera.zoom)
      c.drawRRect(rr, strokePaint)
    }

    c.restore()

    // 6. Marquee selection box (screen space)
    if (gesture.kind === 'marquee') {
      const a = toScreen(camera, gesture.startWorld)
      const b = toScreen(camera, gesture.currentWorld)
      const rect = ck.XYWHRect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(b.x - a.x), Math.abs(b.y - a.y))
      fillPaint.setColor(accent)
      fillPaint.setAlphaf(0.1)
      c.drawRect(rect, fillPaint)
      fillPaint.setAlphaf(1)
      strokePaint.setColor(accent)
      strokePaint.setStrokeWidth(1.5)
      c.drawRect(rect, strokePaint)
    }

    c.restore()
    surface.flush()
    return true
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
    gl.delete()
  }

  return { resize, paint, destroy }
}
