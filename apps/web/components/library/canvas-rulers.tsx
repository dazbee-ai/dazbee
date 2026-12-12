'use client'

// Studio canvas rulers along the top and start edges of a workspace-level stage (Welcome, Brands):
// ticks counted in mock px from a measured target's top-start corner, cobalt span highlights,
// dashed guides to the target's edges, and an optional cobalt connector curve to a linked slot.
import { type ReactNode, useId, useLayoutEffect, useState } from 'react'

import { cn } from '@/lib/cn.ts'
import { useMessages } from '@/lib/i18n/client.tsx'
import { format } from '@/lib/i18n/index.ts'

export interface CanvasRulerGeometry {
  hostW: number
  hostH: number
  boxLeft: number
  boxTop: number
  boxW: number
  boxH: number
  /** Top-centre anchor of the optional linked slot relative to `host`. */
  slotX: number | null
  slotTop: number | null
  /** Screen px per mock px (derived from root fontSize / 16). */
  scale: number
}

/** A ruler's ticks across 100 mock px: long at 0, half at 50, short every 10. */
const X_TICKS = 'M0.5 6v14M10.5 15v5M20.5 15v5M30.5 15v5M40.5 15v5M50.5 12v8M60.5 15v5M70.5 15v5M80.5 15v5M90.5 15v5'
const Y_TICKS = 'M6 0.5h14M15 10.5h5M15 20.5h5M15 30.5h5M15 40.5h5M12 50.5h8M15 60.5h5M15 70.5h5M15 80.5h5M15 90.5h5'

/**
 * Measures `targetSelector` (and optional `connectorTargetSelector`) relative to `host`, in whole
 * screen px, along with the root density scale. Returns null until the target element is mounted.
 */
export function canvasRulerGeometry(
  host: Pick<Element, 'getBoundingClientRect' | 'querySelector'>,
  targetSelector: string,
  fontSize: number,
  connectorTargetSelector?: string,
): CanvasRulerGeometry | null {
  const box = host.querySelector(targetSelector)
  if (!box) return null
  const hr = host.getBoundingClientRect()
  const br = box.getBoundingClientRect()
  const slot = connectorTargetSelector ? host.querySelector(connectorTargetSelector) : null
  const sr = slot?.getBoundingClientRect()
  return {
    hostW: Math.round(hr.width),
    hostH: Math.round(hr.height),
    boxLeft: Math.round(br.left - hr.left),
    boxTop: Math.round(br.top - hr.top),
    boxW: Math.round(br.width),
    boxH: Math.round(br.height),
    slotX: sr ? Math.round(sr.left - hr.left + sr.width / 2) : null,
    slotTop: sr ? Math.round(sr.top - hr.top) : null,
    scale: fontSize / 16 || 1,
  }
}

/** The mock-px values a ruler labels, every 100 from before its start to past its end. */
function ticks(origin: number, length: number, step: number): number[] {
  const out: number[] = []
  const first = Math.floor((20 - origin) / step) * 100
  const last = Math.ceil((length - origin) / step) * 100
  for (let v = first; v <= last; v += 100) out.push(v)
  return out
}

function sameGeometry(a: CanvasRulerGeometry | null, b: CanvasRulerGeometry | null): boolean {
  if (!a || !b) return a === b
  return (Object.keys(a) as (keyof CanvasRulerGeometry)[]).every((key) => a[key] === b[key])
}

/** A stage container that hosts `CanvasRulers` behind its content. */
export function RulerCanvas({
  targetSelector,
  connectorTargetSelector,
  observeSelector,
  showSizeBadge = false,
  extendGuides = false,
  className,
  children,
}: {
  targetSelector: string
  connectorTargetSelector?: string | undefined
  /** Extra container to watch for height changes (for example, a form whose layout grows). */
  observeSelector?: string | undefined
  /** Draw the live `{w} × {h}, hug` size pill below the target's bottom-end corner. */
  showSizeBadge?: boolean | undefined
  /** Extend dashed alignment guides past the target frame across the canvas. */
  extendGuides?: boolean | undefined
  className?: string | undefined
  children: ReactNode
}) {
  const [host, setHost] = useState<HTMLDivElement | null>(null)
  return (
    <div ref={setHost} className={cn('relative overflow-x-clip', className)}>
      <CanvasRulers
        host={host}
        targetSelector={targetSelector}
        connectorTargetSelector={connectorTargetSelector}
        observeSelector={observeSelector}
        showSizeBadge={showSizeBadge}
        extendGuides={extendGuides}
      />
      {children}
    </div>
  )
}

/**
 * Dynamic canvas rulers, dashed alignment guides, and an optional cobalt connector curve linking
 * the target's bottom-centre handle to `connectorTargetSelector`.
 */
export function CanvasRulers({
  host,
  targetSelector,
  connectorTargetSelector,
  observeSelector,
  showSizeBadge = false,
  extendGuides = false,
}: {
  host: HTMLDivElement | null
  targetSelector: string
  connectorTargetSelector?: string | undefined
  observeSelector?: string | undefined
  showSizeBadge?: boolean | undefined
  extendGuides?: boolean | undefined
}) {
  const id = useId()
  const hug = useMessages().home.studio.hugSize
  const [geo, setGeo] = useState<CanvasRulerGeometry | null>(null)

  useLayoutEffect(() => {
    if (!host) return
    const root: HTMLDivElement = host
    let rafId: number | null = null
    const resize = new ResizeObserver(scheduleMeasure)

    function measure() {
      const next = canvasRulerGeometry(
        root,
        targetSelector,
        Number.parseFloat(getComputedStyle(document.documentElement).fontSize),
        connectorTargetSelector,
      )
      setGeo((prev) => (sameGeometry(prev, next) ? prev : next))
    }

    function scheduleMeasure() {
      if (rafId !== null) return
      rafId = requestAnimationFrame(() => {
        rafId = null
        measure()
      })
    }

    let live = true
    resize.observe(root)
    const box = root.querySelector(targetSelector)
    const slot = connectorTargetSelector ? root.querySelector(connectorTargetSelector) : null
    const extra = observeSelector ? root.querySelector(observeSelector) : null
    if (box) resize.observe(box)
    if (slot) resize.observe(slot)
    if (extra && extra !== box && extra !== slot) resize.observe(extra)
    window.addEventListener('resize', scheduleMeasure, { passive: true })
    void document.fonts?.ready.then(() => {
      if (live) scheduleMeasure()
    })
    measure()

    return () => {
      live = false
      if (rafId !== null) cancelAnimationFrame(rafId)
      window.removeEventListener('resize', scheduleMeasure)
      resize.disconnect()
    }
  }, [host, targetSelector, connectorTargetSelector, observeSelector])

  if (!geo || geo.hostW < 768) return null

  const { scale } = geo
  const step = 100 * scale
  const edge = 20 * scale
  const xTicks = ticks(geo.boxLeft, geo.hostW, step)
  const yTicks = ticks(geo.boxTop, geo.hostH, step)
  const label = { fontFamily: 'var(--font-mono)', fontSize: 9 * scale }
  const startX = geo.boxLeft + geo.boxW / 2
  const startY = geo.boxTop + geo.boxH
  const hasCurve = geo.slotX !== null && geo.slotTop !== null && geo.slotTop > startY + 8
  const endX = geo.slotX ?? startX
  const endY = (geo.slotTop ?? startY) - 1
  const dy = endY - startY
  const patternX = `${id}-rtx`
  const patternY = `${id}-rty`

  return (
    <div dir="ltr" aria-hidden className="pointer-events-none absolute inset-0 hidden overflow-hidden lg:block">
      <svg className="absolute inset-x-0 top-0 z-8 h-5 w-full border-b border-side-edge bg-ruler-bg opacity-40">
        <defs>
          <pattern id={patternX} x={geo.boxLeft % step} y="0" width={step} height={edge} patternUnits="userSpaceOnUse">
            <path d={X_TICKS} transform={`scale(${scale})`} stroke="var(--line-strong)" strokeWidth={1 / scale} />
          </pattern>
        </defs>
        <rect x={geo.boxLeft} y="0" width={geo.boxW} height={edge} fill="var(--accent)" opacity="0.16" />
        <rect width="100%" height={edge} fill={`url(#${patternX})`} />
        <path
          d={`M${geo.boxLeft + 0.5} 0v${edge}M${geo.boxLeft + geo.boxW - 0.5} 0v${edge}`}
          stroke="var(--accent)"
          strokeWidth="1.5"
        />
        {xTicks.map((v) => {
          const x = geo.boxLeft + v * scale + 3
          if (x < edge + 4 || x > geo.hostW - 24) return null
          return (
            <text key={v} x={x} y={10 * scale} {...label} fill={v === 0 ? 'var(--accent-text)' : 'var(--text-muted)'}>
              {v}
            </text>
          )
        })}
      </svg>

      <svg className="absolute inset-y-0 start-0 z-8 h-full w-5 border-e border-side-edge bg-ruler-bg opacity-40">
        <defs>
          <pattern id={patternY} x="0" y={geo.boxTop % step} width={edge} height={step} patternUnits="userSpaceOnUse">
            <path d={Y_TICKS} transform={`scale(${scale})`} stroke="var(--line-strong)" strokeWidth={1 / scale} />
          </pattern>
        </defs>
        <rect x="0" y={geo.boxTop} width={edge} height={geo.boxH} fill="var(--accent)" opacity="0.16" />
        <rect width={edge} height="100%" fill={`url(#${patternY})`} />
        <path
          d={`M0 ${geo.boxTop + 0.5}h${edge}M0 ${geo.boxTop + geo.boxH - 0.5}h${edge}`}
          stroke="var(--accent)"
          strokeWidth="1.5"
        />
        {yTicks.map((v) => {
          const y = geo.boxTop + v * scale - 3
          if (y < 32 || y > geo.hostH - edge) return null
          return (
            <text
              key={v}
              x="0"
              y="0"
              transform={`translate(${10 * scale} ${y}) rotate(-90)`}
              {...label}
              fill={v === 0 ? 'var(--accent-text)' : 'var(--text-muted)'}
            >
              {v}
            </text>
          )
        })}
      </svg>

      <span className="absolute start-0 top-0 z-9 grid size-5 place-items-center border-e border-b border-side-edge bg-bg opacity-40">
        <span className="size-1.5 rounded-[0.0625rem] border border-accent" />
      </span>

      <span
        className="absolute top-5 z-1 border-s border-dashed border-accent opacity-20"
        style={{
          left: geo.boxLeft,
          height: extendGuides
            ? Math.min(geo.hostH - edge, geo.boxTop + geo.boxH + 200 * scale)
            : Math.max(0, geo.boxTop - edge),
        }}
      />
      <span
        className="absolute top-5 z-1 border-s border-dashed border-accent opacity-20"
        style={{
          left: geo.boxLeft + geo.boxW - 1,
          height: extendGuides
            ? Math.min(geo.hostH - edge, geo.boxTop + geo.boxH + 200 * scale)
            : Math.max(0, geo.boxTop - edge),
        }}
      />
      <span
        className={cn('absolute start-5 z-1 border-t border-dashed border-accent opacity-20', extendGuides && 'end-0')}
        style={{ top: geo.boxTop, ...(extendGuides ? {} : { width: Math.max(0, geo.boxLeft - edge) }) }}
      />
      <span
        className={cn('absolute start-5 z-1 border-t border-dashed border-accent opacity-20', extendGuides && 'end-0')}
        style={{ top: geo.boxTop + geo.boxH - 1, ...(extendGuides ? {} : { width: Math.max(0, geo.boxLeft - edge) }) }}
      />

      {showSizeBadge && (
        <span
          className="absolute z-6 -translate-x-full rounded-[0.25rem] bg-accent-solid px-2 py-0.75 font-mono text-micro whitespace-nowrap text-on-accent opacity-50"
          style={{ left: geo.boxLeft + geo.boxW, top: geo.boxTop + geo.boxH + 10 * scale }}
        >
          {format(hug, { w: Math.round(geo.boxW / scale), h: Math.round(geo.boxH / scale) })}
        </span>
      )}

      {hasCurve && (
        <svg className="absolute inset-0 z-4 size-full overflow-visible opacity-45">
          <path
            d={`M ${startX} ${startY} C ${startX} ${startY + dy * 0.6}, ${endX} ${startY + dy * 0.3}, ${endX} ${endY}`}
            fill="none"
            stroke="var(--accent)"
            strokeWidth={1.5}
          />
          <circle cx={endX} cy={endY} r={3.5} fill="var(--bg)" stroke="var(--accent)" strokeWidth={1.5} />
        </svg>
      )}
    </div>
  )
}

/**
 * A spacing caliper, as a design tool measures the gap between two parts: a vertical line capped
 * top and bottom with its length in mock px on a small cobalt pill beside it.
 */
export function SpaceMark({ label, className }: { label: string; className?: string }) {
  return (
    <span
      aria-hidden
      dir="ltr"
      className={cn('pointer-events-none relative z-6 w-2.25 border-y border-accent opacity-40', className)}
    >
      <span className="absolute inset-y-0 start-1 border-s border-accent" />
      <span className="absolute start-2.5 top-1/2 -translate-y-1/2 rounded-[0.1875rem] bg-accent-solid px-1.25 py-0.25 font-mono text-micro leading-[0.875rem] text-on-accent">
        {label}
      </span>
    </span>
  )
}
