// Reusable CPU-backed frame painter for any `<canvas>` in the app (Variants Grid, Export Preview,
// templates, version compare, etc.): draws on a single shared offscreen CPU Skia surface (0 WebGL
// contexts, 0 PNG encoding, 0 blob: URLs, 0-pixel export parity per ADR-0005) and blits directly
// to a 2D `<canvas>` context.
import type { CanvasKit, Surface } from '@dazbee/canvaskit'
import { drawFrame, evaluateFrame, type MeasureText, render, type Resources, type Scene } from '@dazbee/renderer'
import type { Design, Variables } from '@dazbee/schema'

import type { EditorResources } from '../resources.ts'
import { frameIn } from './frames.ts'

export interface PaintFrameRequest {
  frameId: string
  /** Target bounding box in device pixels (`CSS px × DPR`). Aspect ratio is preserved inside it. */
  width: number
  height: number
  /** Explicit resolved variables (e.g. a variant row). Omit to use active editor/brand variables. */
  variables?: Variables | undefined
  /** Optional explicit design snapshot (e.g. version preview). Defaults to the live design. */
  design?: Design | undefined
  /** Optional animation timestamp in seconds for live/video preview evaluation. */
  timeSec?: number | undefined
}

export interface FramePixels {
  readonly width: number
  readonly height: number
  /** Unpremultiplied RGBA_8888 bytes ready for Canvas2D `ImageData`. */
  readonly pixels: Uint8ClampedArray<ArrayBuffer>
}

export interface FramePainterDeps {
  ck: CanvasKit
  resources: Pick<EditorResources, 'screen' | 'resources' | 'bytes' | 'frameVariables'>
  measure: () => MeasureText
  current: () => Design
  /** Design change count (`Session.changes`) so static renders reuse cached pixels. */
  changes?: (() => number | null) | undefined
}

export interface FramePainter {
  /**
   * Renders `request` onto the shared CPU surface fitted to `width × height` device pixels,
   * returning unpremultiplied RGBA_8888 pixels. Null when the frame doesn't exist or target is empty.
   */
  renderPixels(request: PaintFrameRequest): FramePixels | null
  destroy(): void
}

interface CacheEntry {
  changes: number | null
  design: Design
  fonts: Resources['fonts']
  imagesSig: string
  result: FramePixels
  bytes: number
}

/** Cap per side so the reusable scratch CPU surface never balloons WASM heap (ADR-0005). */
export const MAX_PAINT_SIDE = 2048
/** Byte budget for the in-memory LRU pixel cache (~32 MB; auto-evicts without blob URLs). */
const MAX_CACHE_BYTES = 32 * 1024 * 1024

/**
 * Pure fitted pixel dimensions preserving `frameW × frameH` inside `maxW × maxH` (clamped to `MAX_PAINT_SIDE`).
 */
export function fitFrameSize(
  frameW: number,
  frameH: number,
  maxW: number,
  maxH: number,
): { width: number; height: number } | null {
  if (frameW <= 0 || frameH <= 0 || maxW <= 0 || maxH <= 0) return null
  const clampedW = Math.min(MAX_PAINT_SIDE, Math.max(1, Math.round(maxW)))
  const clampedH = Math.min(MAX_PAINT_SIDE, Math.max(1, Math.round(maxH)))
  const scale = Math.min(clampedW / frameW, clampedH / frameH)
  return {
    width: Math.max(1, Math.round(frameW * scale)),
    height: Math.max(1, Math.round(frameH * scale)),
  }
}

export function framePainter({ ck, resources, measure, current, changes }: FramePainterDeps): FramePainter {
  let surface: Surface | null = null
  let surfaceW = 0
  let surfaceH = 0
  let destroyed = false

  const cache = new Map<string, CacheEntry>()
  let cacheBytes = 0

  function ensureSurface(width: number, height: number): Surface | null {
    if (destroyed) return null
    if (surface && surfaceW >= width && surfaceH >= height) return surface
    const nextW = Math.max(surfaceW, width)
    const nextH = Math.max(surfaceH, height)
    const next = ck.MakeSurface(nextW, nextH)
    if (!next) return null
    surface?.dispose()
    surface = next
    surfaceW = nextW
    surfaceH = nextH
    return surface
  }

  function imagesSignature(drawWith: Resources): string {
    const decoded = resources.resources().images
    const parts: string[] = []
    for (const id of drawWith.images.keys()) parts.push(decoded.has(id) ? `${id}:1` : `${id}:0`)
    return parts.join('\n')
  }

  function evictIfNeeded() {
    while (cacheBytes > MAX_CACHE_BYTES && cache.size > 0) {
      const oldest = cache.entries().next().value
      if (!oldest) break
      cacheBytes -= oldest[1].bytes
      cache.delete(oldest[0])
    }
  }

  function renderPixels(request: PaintFrameRequest): FramePixels | null {
    if (destroyed) return null
    const design = request.design ?? current()
    const frame = frameIn(design, request.frameId)
    if (!frame) return null
    const fitted = fitFrameSize(frame.width, frame.height, request.width, request.height)
    if (!fitted) return null

    const explicitDesign = request.design !== undefined
    const vars = request.variables ?? resources.frameVariables?.[request.frameId] ?? resources.bytes().variables
    const drawWith = resources.screen(design, [request.frameId], request.variables)
    const imagesSig = imagesSignature(drawWith)
    const changeCount = explicitDesign ? null : (changes?.() ?? null)
    const canCache = request.timeSec === undefined && (explicitDesign || changeCount !== null)
    const key = canCache ? `${request.frameId}@${fitted.width}x${fitted.height}:${variablesKey(vars)}` : ''

    if (canCache) {
      const kept = cache.get(key)
      if (
        kept &&
        kept.changes === changeCount &&
        kept.design === design &&
        kept.fonts === drawWith.fonts &&
        kept.imagesSig === imagesSig
      ) {
        // Refresh LRU order.
        cache.delete(key)
        cache.set(key, kept)
        return kept.result
      }
    }

    const target = ensureSurface(fitted.width, fitted.height)
    if (!target) return null

    const scene: Scene = render(design, request.frameId, undefined, measure(), vars)
    const pose =
      request.timeSec !== undefined
        ? evaluateFrame(scene, design.frames[request.frameId]?.timeline, request.timeSec, 'live')
        : undefined

    const canvas = target.getCanvas()
    canvas.save()
    canvas.clipRect(ck.XYWHRect(0, 0, fitted.width, fitted.height), ck.ClipOp.Intersect, false)
    canvas.clear(ck.TRANSPARENT)
    canvas.scale(fitted.width / frame.width, fitted.height / frame.height)
    drawFrame(ck, canvas, scene, drawWith, pose)
    canvas.restore()
    target.flush()

    const raw = canvas.readPixels(0, 0, {
      width: fitted.width,
      height: fitted.height,
      colorType: ck.ColorType.RGBA_8888,
      alphaType: ck.AlphaType.Unpremul,
      colorSpace: ck.ColorSpace.SRGB,
    })
    if (!(raw instanceof Uint8Array)) return null

    const pixels = new Uint8ClampedArray(raw)
    const result: FramePixels = { width: fitted.width, height: fitted.height, pixels }

    if (canCache) {
      const old = cache.get(key)
      if (old) {
        cacheBytes -= old.bytes
        cache.delete(key)
      }
      const bytes = pixels.byteLength
      if (bytes <= MAX_CACHE_BYTES) {
        cache.set(key, {
          changes: changeCount,
          design,
          fonts: drawWith.fonts,
          imagesSig,
          result,
          bytes,
        })
        cacheBytes += bytes
        evictIfNeeded()
      }
    }

    return result
  }

  function destroy() {
    destroyed = true
    surface?.dispose()
    surface = null
    surfaceW = 0
    surfaceH = 0
    cache.clear()
    cacheBytes = 0
  }

  return { renderPixels, destroy }
}

/** Stable cache key for a resolved variables map. */
function variablesKey(variables: Variables | undefined): string {
  if (!variables) return ''
  const keys = Object.keys(variables).sort()
  return JSON.stringify(keys.map((k) => [k, variables[k]]))
}
