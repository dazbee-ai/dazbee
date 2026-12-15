'use client'

// Reusable 2D `<canvas>` frame renderer backed by `@dazbee/editor`'s CPU `FramePainter` (0 WebGL
// contexts, 0 blob: URLs, 0-pixel export parity per ADR-0005). Works with `Editor`, `Viewer`, or
// any standalone `framePainter()` source.
import { type CSSProperties, memo, type ReactNode, useCallback, useEffect, useRef, useState } from 'react'

import type { FramePixels, PaintFrameRequest } from '@dazbee/editor'
import type { Design, Variables } from '@dazbee/schema'

import { cn } from '@/lib/cn.ts'

/** Minimal engine/painter interface required by `<FrameCanvas>`. */
export interface FrameCanvasSource {
  renderFramePixels(request: PaintFrameRequest): FramePixels | null
  /** Optional arrival hook fired when fonts or decoded images finish loading. */
  onResourcesArrive?: (listener: (fonts: boolean) => void) => () => boolean
}

/** Shared visibility observer callback returned by `useFrameVisibilityObserver`. */
export type ObserveFrameVisibility = (el: Element, onChange: (visible: boolean) => void) => () => void

export interface FrameCanvasProps {
  /** `Editor`, `Viewer`, or any standalone `framePainter`-backed source. */
  source: FrameCanvasSource
  /** Frame id to render; pass `undefined` to show the placeholder. */
  frameId: string | undefined
  /** Resolved variable overrides (e.g. a variant row). Omit for active editor/brand variables. */
  variables?: Variables | undefined
  /** Optional explicit design snapshot (e.g. version compare). Defaults to live design. */
  design?: Design | undefined
  /** Optional animation timestamp in seconds for live/video preview. */
  timeSec?: number | undefined
  /** Monotonic version trigger (e.g. from `useLiveDesign`) that repaints on design changes. */
  version?: number | undefined
  /**
   * Pass a shared observer from `useFrameVisibilityObserver()` or `true` to lazily render only
   * when near the viewport. Omit to render immediately (e.g. Export modal preview).
   */
  lazy?: boolean | ObserveFrameVisibility | undefined
  /** Content shown centered until the first successful paint. */
  placeholder?: ReactNode
  /** Accessible label for the rendered canvas (`role="img"` when provided). */
  label?: string | undefined
  /** Classes on the outer sizing wrapper (valid inside both `<div>` and `<button>`). */
  className?: string | undefined
  /** Inline style on the outer sizing wrapper (e.g. `aspectRatio`). */
  style?: CSSProperties | undefined
  /** Classes on the `<canvas>` element itself (e.g. `rounded-md`). */
  canvasClassName?: string | undefined
}

const MAX_DPR = 2

/**
 * Creates a single shared `IntersectionObserver` for grids of `<FrameCanvas>` cards so off-screen
 * cards defer rendering until they approach the viewport.
 */
export function useFrameVisibilityObserver(rootMargin = '200px'): ObserveFrameVisibility {
  const callbacksRef = useRef<Map<Element, (visible: boolean) => void>>(new Map())
  const observerRef = useRef<IntersectionObserver | null>(null)

  const observe = useCallback<ObserveFrameVisibility>(
    (el, onChange) => {
      callbacksRef.current.set(el, onChange)
      if (!observerRef.current && typeof IntersectionObserver !== 'undefined') {
        observerRef.current = new IntersectionObserver(
          (entries) => {
            for (const entry of entries) {
              callbacksRef.current.get(entry.target)?.(entry.isIntersecting)
            }
          },
          { rootMargin },
        )
      }
      observerRef.current?.observe(el)
      return () => {
        callbacksRef.current.delete(el)
        observerRef.current?.unobserve(el)
      }
    },
    [rootMargin],
  )

  useEffect(
    () => () => {
      observerRef.current?.disconnect()
      observerRef.current = null
    },
    [],
  )

  return observe
}

export const FrameCanvas = memo(function FrameCanvas({
  source,
  frameId,
  variables,
  design,
  timeSec,
  version,
  lazy,
  placeholder,
  label,
  className,
  style,
  canvasClassName,
}: FrameCanvasProps) {
  const wrapRef = useRef<HTMLSpanElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [box, setBox] = useState<{ w: number; h: number }>({ w: 0, h: 0 })
  const [visible, setVisible] = useState(() => !lazy)
  const [painted, setPainted] = useState(false)

  // Track viewport visibility when `lazy` is enabled.
  useEffect(() => {
    if (!lazy) {
      setVisible(true)
      return
    }
    const node = wrapRef.current
    if (!node) return
    if (typeof lazy === 'function') return lazy(node, setVisible)
    if (typeof IntersectionObserver === 'undefined') {
      setVisible(true)
      return
    }
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) setVisible(entry.isIntersecting)
      },
      { rootMargin: '200px' },
    )
    observer.observe(node)
    return () => observer.disconnect()
  }, [lazy])

  // Measure the outer wrapper so the canvas backing store matches exact CSS × DPR pixels.
  useEffect(() => {
    const node = wrapRef.current
    if (!node) return
    const update = (w: number, h: number) => {
      const nextW = Math.round(w)
      const nextH = Math.round(h)
      setBox((prev) => (prev.w === nextW && prev.h === nextH ? prev : { w: nextW, h: nextH }))
    }
    const rect = node.getBoundingClientRect()
    update(rect.width, rect.height)
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0]
      if (!entry) return
      update(entry.contentRect.width, entry.contentRect.height)
    })
    observer.observe(node)
    return () => observer.disconnect()
  }, [])

  const paintNow = useCallback(() => {
    const canvas = canvasRef.current
    if (!canvas || !frameId || box.w <= 0 || box.h <= 0) {
      setPainted(false)
      return
    }
    const dpr = Math.min(typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1, MAX_DPR)
    const rendered = source.renderFramePixels({
      frameId,
      width: Math.max(1, Math.round(box.w * dpr)),
      height: Math.max(1, Math.round(box.h * dpr)),
      variables,
      design,
      timeSec,
    })
    if (!rendered) {
      setPainted(false)
      return
    }
    const ctx = canvas.getContext('2d')
    if (!ctx) {
      setPainted(false)
      return
    }
    if (canvas.width !== rendered.width) canvas.width = rendered.width
    if (canvas.height !== rendered.height) canvas.height = rendered.height
    ctx.putImageData(new ImageData(rendered.pixels, rendered.width, rendered.height), 0, 0)
    canvas.style.width = `${rendered.width / dpr}px`
    canvas.style.height = `${rendered.height / dpr}px`
    setPainted(true)
  }, [source, frameId, box.w, box.h, variables, design, timeSec])

  // Paint synchronously on input/size changes, and coalesce resource-arrival bursts via rAF.
  useEffect(() => {
    void version
    if (!visible) return
    paintNow()
    if (!frameId || !source.onResourcesArrive) return
    let raf = 0
    const off = source.onResourcesArrive(() => {
      if (raf !== 0) return
      raf = requestAnimationFrame(() => {
        raf = 0
        paintNow()
      })
    })
    return () => {
      off()
      if (raf !== 0) cancelAnimationFrame(raf)
    }
  }, [visible, frameId, version, source, paintNow])

  return (
    <span ref={wrapRef} style={style} className={cn('relative grid place-items-center overflow-hidden', className)}>
      <canvas
        ref={canvasRef}
        role={label ? 'img' : undefined}
        aria-label={label}
        aria-hidden={label ? undefined : true}
        className={cn('block max-h-full max-w-full', !painted && 'opacity-0', canvasClassName)}
      />
      {!painted && placeholder && (
        <span className="pointer-events-none absolute inset-0 grid place-items-center text-tiny text-muted">
          {placeholder}
        </span>
      )}
    </span>
  )
})
