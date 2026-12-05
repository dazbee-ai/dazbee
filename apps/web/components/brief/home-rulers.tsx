'use client'

// Architectural drafting rulers & cobalt prompt alignment guides on Studio Home (`mocks/01-home`):
// dynamically measures `#studio-prompt-frame` inside its host container so tick origins, cobalt
// highlight bands, and dashed guide lines stay pixel-locked from tablet through 4K screens.
import { type RefObject, useLayoutEffect, useState } from 'react'

interface RulerGeometry {
  hostW: number
  hostH: number
  boxLeft: number
  boxTop: number
  boxW: number
  boxH: number
}

export function HomeRulers({ hostRef }: { hostRef: RefObject<HTMLDivElement | null> }) {
  const [geo, setGeo] = useState<RulerGeometry | null>(null)

  useLayoutEffect(() => {
    const measure = () => {
      const host = hostRef.current
      const box = document.getElementById('studio-prompt-frame')
      if (!host || !box) return
      const hr = host.getBoundingClientRect()
      const br = box.getBoundingClientRect()
      setGeo({
        hostW: Math.round(hr.width),
        hostH: Math.round(hr.height),
        boxLeft: Math.round(br.left - hr.left),
        boxTop: Math.round(br.top - hr.top),
        boxW: Math.round(br.width),
        boxH: Math.round(br.height),
      })
    }
    measure()
    const obs = new ResizeObserver(measure)
    if (hostRef.current) obs.observe(hostRef.current)
    const box = document.getElementById('studio-prompt-frame')
    if (box) obs.observe(box)
    window.addEventListener('resize', measure)
    return () => {
      obs.disconnect()
      window.removeEventListener('resize', measure)
    }
  }, [hostRef])

  if (!geo || geo.hostW < 640) return null

  const xTicks: number[] = []
  const minXTick = Math.floor((20 - geo.boxLeft) / 100) * 100
  const maxXTick = Math.ceil((geo.hostW - geo.boxLeft) / 100) * 100
  for (let v = minXTick; v <= maxXTick; v += 100) xTicks.push(v)

  const yTicks: number[] = []
  const minYTick = Math.floor((20 - geo.boxTop) / 100) * 100
  const maxYTick = Math.ceil((geo.hostH - geo.boxTop) / 100) * 100
  for (let v = minYTick; v <= maxYTick; v += 100) yTicks.push(v)

  const guideBottomH = Math.min(geo.hostH - 20, geo.boxTop + geo.boxH + 220)

  return (
    <div dir="ltr" aria-hidden className="pointer-events-none absolute inset-0 hidden overflow-hidden md:block">
      {/* Top horizontal ruler */}
      <svg
        className="absolute inset-x-0 top-0 z-[8] h-[20px] w-full border-b border-side-edge"
        style={{ background: 'var(--ruler-bg)' }}
      >
        <defs>
          <pattern
            id="studio-rtx"
            x={((geo.boxLeft % 100) + 100) % 100}
            y="0"
            width="100"
            height="20"
            patternUnits="userSpaceOnUse"
          >
            <path
              d="M0.5 6v14M10.5 15v5M20.5 15v5M30.5 15v5M40.5 15v5M50.5 12v8M60.5 15v5M70.5 15v5M80.5 15v5M90.5 15v5"
              stroke="var(--line-strong)"
              strokeWidth="1"
            />
          </pattern>
        </defs>
        <rect x={geo.boxLeft} y="0" width={geo.boxW} height="20" fill="var(--accent)" opacity="0.18" />
        <rect width="100%" height="20" fill="url(#studio-rtx)" />
        <path
          d={`M${geo.boxLeft + 0.5} 0v20M${geo.boxLeft + geo.boxW} 0v20`}
          stroke="var(--accent)"
          strokeWidth="1.5"
        />
        {xTicks.map((v) => {
          const x = geo.boxLeft + v + 3
          if (x < 24 || x > geo.hostW - 24) return null
          return (
            <text
              key={v}
              x={x}
              y="10"
              fontFamily="var(--font-mono)"
              fontSize="9"
              fill={v === 0 ? 'var(--accent-text)' : 'var(--text-muted)'}
            >
              {v}
            </text>
          )
        })}
      </svg>

      {/* Start vertical ruler */}
      <svg
        className="absolute inset-y-0 inset-s-0 z-[8] h-full w-[20px] border-e border-side-edge"
        style={{ background: 'var(--ruler-bg)' }}
      >
        <defs>
          <pattern
            id="studio-rty"
            x="0"
            y={((geo.boxTop % 100) + 100) % 100}
            width="20"
            height="100"
            patternUnits="userSpaceOnUse"
          >
            <path
              d="M6 0.5h14M15 10.5h5M15 20.5h5M15 30.5h5M15 40.5h5M12 50.5h8M15 60.5h5M15 70.5h5M15 80.5h5M15 90.5h5"
              stroke="var(--line-strong)"
              strokeWidth="1"
            />
          </pattern>
        </defs>
        <rect x="0" y={geo.boxTop} width="20" height={geo.boxH} fill="var(--accent)" opacity="0.18" />
        <rect width="20" height="100%" fill="url(#studio-rty)" />
        <path d={`M0 ${geo.boxTop + 0.5}h20M0 ${geo.boxTop + geo.boxH}h20`} stroke="var(--accent)" strokeWidth="1.5" />
        {yTicks.map((v) => {
          const y = geo.boxTop + v - 3
          if (y < 36 || y > geo.hostH - 20) return null
          return (
            <text
              key={v}
              x="0"
              y="0"
              transform={`translate(10 ${y}) rotate(-90)`}
              fontFamily="var(--font-mono)"
              fontSize="9"
              fill={v === 0 ? 'var(--accent-text)' : 'var(--text-muted)'}
            >
              {v}
            </text>
          )
        })}
      </svg>

      {/* Top-start 20×20 origin box */}
      <span className="absolute inset-s-0 top-0 z-[9] grid size-[20px] place-items-center border-e border-b border-side-edge bg-bg">
        <span className="size-[6px] rounded-[1px] border border-accent" />
      </span>

      {/* Dashed cobalt alignment guides locked to the prompt box */}
      <span
        className="absolute top-[20px] z-[1] border-s border-dashed border-accent opacity-50"
        style={{ insetInlineStart: geo.boxLeft, height: guideBottomH }}
      />
      <span
        className="absolute top-[20px] z-[1] border-s border-dashed border-accent opacity-50"
        style={{ insetInlineStart: geo.boxLeft + geo.boxW, height: guideBottomH }}
      />
      <span
        className="absolute inset-e-0 inset-s-[20px] z-[1] border-t border-dashed border-accent opacity-50"
        style={{ top: geo.boxTop }}
      />
      <span
        className="absolute inset-e-0 inset-s-[20px] z-[1] border-t border-dashed border-accent opacity-50"
        style={{ top: geo.boxTop + geo.boxH }}
      />
    </div>
  )
}
