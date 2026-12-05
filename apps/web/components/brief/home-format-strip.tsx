'use client'

// The 8 proportional format slots rendered underneath the Studio Home prompt frame (`mocks/01-home`):
// exact mock frame sizes (80×100, 100×100, 116×65, 56×100, 56×100, 116×38, 116×65, 71×100),
// 4 corner handles on active frame, inner art-block + skeleton text bars, and live cobalt bezier curve.
import { useLayoutEffect, useRef, useState } from 'react'

import { STUDIO_FORMATS, type StudioFormatId } from '@/lib/brief.ts'
import { cn } from '@/lib/cn.ts'
import { useMessages } from '@/lib/i18n/client.tsx'

export function HomeFormatStrip({
  selectedId,
  onSelect,
}: {
  selectedId: StudioFormatId | 'custom'
  onSelect: (id: StudioFormatId) => void
}) {
  const t = useMessages()
  const s = t.home.studio
  const wrapRef = useRef<HTMLDivElement>(null)
  const slotRefs = useRef<Record<string, HTMLButtonElement | null>>({})
  const [curve, setCurve] = useState<{ startX: number; endX: number; width: number } | null>(null)

  useLayoutEffect(() => {
    const measure = () => {
      const wrap = wrapRef.current
      const slot = selectedId === 'custom' ? null : slotRefs.current[selectedId]
      if (!wrap || !slot) {
        setCurve(null)
        return
      }
      const wr = wrap.getBoundingClientRect()
      const sr = slot.getBoundingClientRect()
      setCurve({
        startX: wr.width / 2,
        endX: sr.left - wr.left + sr.width / 2,
        width: wr.width,
      })
    }
    measure()
    const observer = new ResizeObserver(measure)
    if (wrapRef.current) observer.observe(wrapRef.current)
    window.addEventListener('resize', measure)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', measure)
    }
  }, [selectedId])

  return (
    <div ref={wrapRef} className="relative mx-auto w-full max-w-[960px] pt-[40px]">
      {/* Cobalt cubic bezier pointer from the prompt box's bottom handle to the active format */}
      {curve && curve.width > 0 && (
        <svg
          aria-hidden
          width={curve.width}
          height={40}
          viewBox={`0 0 ${curve.width} 40`}
          className="pointer-events-none absolute inset-x-0 top-0 z-[3] hidden overflow-visible lg:block"
        >
          <path
            d={`M ${curve.startX} 0 C ${curve.startX} 26, ${curve.endX} 14, ${curve.endX} 36`}
            fill="none"
            stroke="var(--accent)"
            strokeWidth={1.5}
          />
          <circle cx={curve.endX} cy={36} r={3} fill="var(--bg)" stroke="var(--accent)" strokeWidth={1.5} />
          <circle cx={curve.startX} cy={0} r={4.5} fill="var(--accent)" stroke="var(--bg)" strokeWidth={2} />
        </svg>
      )}

      <div
        role="radiogroup"
        aria-label={s.sizeHeading}
        className="grid grid-cols-2 justify-items-center gap-x-3 gap-y-5 sm:grid-cols-4 lg:grid-cols-8 lg:justify-between"
      >
        {STUDIO_FORMATS.map((fmt) => {
          const active = selectedId === fmt.id
          const dimText = fmt.id === 'print' ? s.printMeta : `${fmt.width}×${fmt.height}`
          const artHeight = Math.max(7, Math.round(fmt.previewH * 0.55))
          return (
            <button
              key={fmt.id}
              ref={(el) => {
                slotRefs.current[fmt.id] = el
              }}
              type="button"
              role="radio"
              aria-checked={active}
              data-testid={`studio-format-${fmt.id}`}
              onClick={() => onSelect(fmt.id)}
              className="group relative flex cursor-pointer flex-col items-center border-0 bg-transparent p-0 text-start text-text focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
            >
              <span className="flex flex-col gap-[5px]" style={{ width: fmt.previewW }}>
                <span className="flex flex-col text-[11px] leading-[13px] whitespace-nowrap">
                  <span
                    className={cn(
                      'transition-colors duration-150',
                      active ? 'font-semibold text-accent-text' : 'font-medium text-text group-hover:text-accent-text',
                    )}
                  >
                    {s.formats[fmt.id]}
                  </span>
                  <span className="font-mono text-[9.5px] text-muted tabular-nums">{dimText}</span>
                </span>

                <span
                  className={cn(
                    'relative flex flex-col gap-[3px] rounded-[2px] bg-art-frame p-[4px] transition-colors duration-150',
                    active ? 'border-[1.5px] border-accent' : 'border border-line-strong group-hover:border-text',
                  )}
                  style={{ width: fmt.previewW, height: fmt.previewH }}
                >
                  <span
                    aria-hidden
                    className={cn('block rounded-[1px]', active ? 'bg-hlc' : 'bg-art-img')}
                    style={{ flex: `0 0 ${artHeight}px` }}
                  />
                  {fmt.previewH >= 32 && (
                    <>
                      <span aria-hidden className="h-[2px] w-[70%] rounded-[1px] bg-line-strong" />
                      <span aria-hidden className="h-[2px] w-[45%] rounded-[1px] bg-line-strong" />
                    </>
                  )}

                  {active && (
                    <>
                      <span
                        aria-hidden
                        className="pointer-events-none absolute -top-[5px] -inset-s-[5px] z-[3] size-[8px] border-[1.5px] border-accent bg-bg"
                      />
                      <span
                        aria-hidden
                        className="pointer-events-none absolute -top-[5px] -inset-e-[5px] z-[3] size-[8px] border-[1.5px] border-accent bg-bg"
                      />
                      <span
                        aria-hidden
                        className="pointer-events-none absolute -bottom-[5px] -inset-s-[5px] z-[3] size-[8px] border-[1.5px] border-accent bg-bg"
                      />
                      <span
                        aria-hidden
                        className="pointer-events-none absolute -bottom-[5px] -inset-e-[5px] z-[3] size-[8px] border-[1.5px] border-accent bg-bg"
                      />
                    </>
                  )}
                </span>
              </span>
            </button>
          )
        })}
      </div>
    </div>
  )
}
