'use client'

// The canvas touches around the Home brief (`mocks/02-home`), as a design tool draws them round a
// picked frame: rulers along the top and start edges counted in mock px from the prompt box's corner,
// the box's span lit on each, dashed guides along its edges, its size under it ("820 × 184, hug"),
// and spacing marks between parts. The rulers measure `#studio-prompt-frame` inside their host.
import { useLayoutEffect, useState } from 'react'

import { cn } from '@/lib/cn.ts'
import { useMessages } from '@/lib/i18n/client.tsx'
import { format } from '@/lib/i18n/index.ts'

export interface RulerGeometry {
  hostW: number
  hostH: number
  boxLeft: number
  boxTop: number
  boxW: number
  boxH: number
  /** Screen px per mock px: the density the root font size carries. */
  scale: number
}

/** A ruler's ticks across 100 mock px: a long one at 0, a middle one at 50, short ones every 10. */
const X_TICKS = 'M0.5 6v14M10.5 15v5M20.5 15v5M30.5 15v5M40.5 15v5M50.5 12v8M60.5 15v5M70.5 15v5M80.5 15v5M90.5 15v5'
const Y_TICKS = 'M6 0.5h14M15 10.5h5M15 20.5h5M15 30.5h5M15 40.5h5M12 50.5h8M15 60.5h5M15 70.5h5M15 80.5h5M15 90.5h5'

/** The prompt box the rulers measure. */
const PROMPT_BOX = '#studio-prompt-frame'

/**
 * Where the prompt box sits in `host`, in whole screen px, and the screen px per mock px that the
 * root's `fontSize` (16 mock px) gives; null while the host holds no prompt box.
 */
export function rulerGeometry(
  host: Pick<Element, 'getBoundingClientRect' | 'querySelector'>,
  fontSize: number,
): RulerGeometry | null {
  const box = host.querySelector(PROMPT_BOX)
  if (!box) return null
  const hr = host.getBoundingClientRect()
  const br = box.getBoundingClientRect()
  return {
    hostW: Math.round(hr.width),
    hostH: Math.round(hr.height),
    boxLeft: Math.round(br.left - hr.left),
    boxTop: Math.round(br.top - hr.top),
    boxW: Math.round(br.width),
    boxH: Math.round(br.height),
    scale: fontSize / 16 || 1,
  }
}

/**
 * `host` is the element itself, kept in its parent's state by a callback ref: a ref object is still
 * empty while this child's layout effect runs, since React attaches a parent's ref after its children's effects.
 */
export function HomeRulers({ host }: { host: HTMLDivElement | null }) {
  const hug = useMessages().home.studio.hugSize
  const [geo, setGeo] = useState<RulerGeometry | null>(null)

  // The prompt box may not be in the host yet as this first runs, or may come and go: observe DOM
  // mutations only until `#studio-prompt-frame` is found (re-attaching if it later disconnects), and
  // coalesce measurements through requestAnimationFrame to avoid forced-layout thrashing.
  useLayoutEffect(() => {
    if (!host) return
    const root: HTMLDivElement = host
    let watched: Element | null = null
    let observingChildren = false
    let rafId: number | null = null
    const resize = new ResizeObserver(scheduleMeasure)
    const children = new MutationObserver(scheduleMeasure)

    function measure() {
      const box = root.querySelector(PROMPT_BOX)
      if (watched && (!watched.isConnected || watched !== box)) {
        resize.unobserve(watched)
        watched = null
      }
      if (box && box !== watched) {
        resize.observe(box)
        watched = box
      }
      if (box && observingChildren) {
        children.disconnect()
        observingChildren = false
      } else if (!box && !observingChildren) {
        children.observe(root, { childList: true, subtree: true })
        observingChildren = true
      }
      const next = rulerGeometry(root, Number.parseFloat(getComputedStyle(document.documentElement).fontSize))
      setGeo((prev) => (sameGeometry(prev, next) ? prev : next))
    }

    function scheduleMeasure() {
      if (rafId !== null) return
      rafId = requestAnimationFrame(() => {
        rafId = null
        measure()
      })
    }

    resize.observe(root)
    measure()
    return () => {
      if (rafId !== null) cancelAnimationFrame(rafId)
      resize.disconnect()
      children.disconnect()
    }
  }, [host])

  if (!geo || geo.hostW < 640) return null

  const { scale } = geo
  const step = 100 * scale
  const edge = 20 * scale
  const xTicks = ticks(geo.boxLeft, geo.hostW, step)
  const yTicks = ticks(geo.boxTop, geo.hostH, step)
  const guideBottom = Math.min(geo.hostH - edge, geo.boxTop + geo.boxH + 212 * scale)
  const label = { fontFamily: 'var(--font-mono)', fontSize: 9 * scale }

  return (
    <div dir="ltr" aria-hidden className="pointer-events-none absolute inset-0 hidden overflow-hidden md:block">
      <svg className="absolute inset-x-0 top-0 z-[8] h-5 w-full border-b border-side-edge bg-[var(--ruler-bg)] opacity-35">
        <defs>
          <pattern
            id="studio-rtx"
            x={geo.boxLeft % step}
            y="0"
            width={step}
            height={edge}
            patternUnits="userSpaceOnUse"
          >
            <path d={X_TICKS} transform={`scale(${scale})`} stroke="var(--line-strong)" strokeWidth={1 / scale} />
          </pattern>
        </defs>
        <rect x={geo.boxLeft} y="0" width={geo.boxW} height={edge} fill="var(--accent)" opacity="0.14" />
        <rect width="100%" height={edge} fill="url(#studio-rtx)" />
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

      <svg className="absolute inset-y-0 inset-s-0 z-[8] h-full w-5 border-e border-side-edge bg-[var(--ruler-bg)] opacity-35">
        <defs>
          <pattern id="studio-rty" x="0" y={geo.boxTop % step} width={edge} height={step} patternUnits="userSpaceOnUse">
            <path d={Y_TICKS} transform={`scale(${scale})`} stroke="var(--line-strong)" strokeWidth={1 / scale} />
          </pattern>
        </defs>
        <rect x="0" y={geo.boxTop} width={edge} height={geo.boxH} fill="var(--accent)" opacity="0.14" />
        <rect width={edge} height="100%" fill="url(#studio-rty)" />
        {yTicks.map((v) => {
          const y = geo.boxTop + v * scale - 3
          if (y < 36 || y > geo.hostH - edge) return null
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

      <span className="absolute inset-s-0 top-0 z-[9] grid size-5 place-items-center border-e border-b border-side-edge bg-bg opacity-35">
        <span className="size-1.5 rounded-[0.0625rem] border border-accent" />
      </span>

      <span
        className="absolute top-5 z-[1] border-s border-dashed border-accent opacity-20"
        style={{ left: geo.boxLeft, height: guideBottom }}
      />
      <span
        className="absolute top-5 z-[1] border-s border-dashed border-accent opacity-20"
        style={{ left: geo.boxLeft + geo.boxW - 1, height: guideBottom }}
      />
      <span
        className="absolute inset-e-0 inset-s-5 z-[1] border-t border-dashed border-accent opacity-20"
        style={{ top: geo.boxTop }}
      />
      <span
        className="absolute inset-e-0 inset-s-5 z-[1] border-t border-dashed border-accent opacity-20"
        style={{ top: geo.boxTop + geo.boxH - 1 }}
      />

      <span
        className="absolute z-[6] -translate-x-full rounded-[0.25rem] bg-accent-solid px-2 py-0.75 font-mono text-micro whitespace-nowrap text-on-accent opacity-40"
        style={{ left: geo.boxLeft + geo.boxW, top: geo.boxTop + geo.boxH + 10 * scale }}
      >
        {format(hug, { w: Math.round(geo.boxW / scale), h: Math.round(geo.boxH / scale) })}
      </span>
    </div>
  )
}

/**
 * A spacing mark, as a design tool measures the gap between two parts: a vertical line capped top
 * and bottom, its length in mock px on a cobalt tag beside it. `className` gives its height and place.
 */
export function SpaceMark({ label, className }: { label: string; className?: string }) {
  return (
    <span
      aria-hidden
      dir="ltr"
      className={cn('pointer-events-none relative z-[6] w-2.25 border-y border-accent opacity-35', className)}
    >
      <span className="absolute inset-y-0 start-1 border-s border-accent" />
      <span className="absolute start-2.5 top-1/2 -translate-y-1/2 rounded-[0.1875rem] bg-accent-solid px-1.25 py-0.25 font-mono text-[0.625rem] leading-[0.875rem] text-on-accent">
        {label}
      </span>
    </span>
  )
}

/** The mock-px values a ruler labels, every 100 from before its start to past its end. */
function ticks(origin: number, length: number, step: number): number[] {
  const out: number[] = []
  const first = Math.floor((20 - origin) / step) * 100
  const last = Math.ceil((length - origin) / step) * 100
  for (let v = first; v <= last; v += 100) out.push(v)
  return out
}

/** Whether two measures are the same, so a measure that changed nothing draws nothing again. */
function sameGeometry(a: RulerGeometry | null, b: RulerGeometry | null): boolean {
  if (!a || !b) return a === b
  return (Object.keys(a) as (keyof RulerGeometry)[]).every((key) => a[key] === b[key])
}
