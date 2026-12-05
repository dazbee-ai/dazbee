'use client'

// The 8 proportional format slots rendered underneath the Studio Home prompt frame (`mocks/01-home`),
// with a live cobalt bezier pointer connecting the prompt frame's bottom handle to the active format.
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
    <div ref={wrapRef} className="relative mx-auto w-full max-w-[960px] pt-8">
      {/* Cobalt cubic bezier pointer from the prompt box's bottom handle to the active format */}
      {curve && curve.width > 0 && (
        <svg
          aria-hidden
          width={curve.width}
          height={34}
          viewBox={`0 0 ${curve.width} 34`}
          className="pointer-events-none absolute inset-x-0 top-0 hidden overflow-visible sm:block"
        >
          <path
            d={`M ${curve.startX} 0 C ${curve.startX} 22, ${curve.endX} 10, ${curve.endX} 30`}
            fill="none"
            stroke="var(--accent)"
            strokeWidth={1.25}
          />
          <circle
            cx={curve.endX}
            cy={30}
            r={3}
            fill="var(--bg)"
            stroke="var(--accent)"
            strokeWidth={1.5}
          />
        </svg>
      )}

      <div
        role="radiogroup"
        aria-label={s.sizeHeading}
        className="grid grid-cols-4 gap-3 sm:grid-cols-8 sm:gap-2"
      >
        {STUDIO_FORMATS.map((fmt) => {
          const active = selectedId === fmt.id
          const dimText = fmt.id === 'print' ? s.printMeta : `${fmt.width}×${fmt.height}`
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
              className="group flex cursor-pointer flex-col items-start gap-2 rounded-[10px] p-1.5 text-start transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              <div className="flex flex-col leading-tight">
                <span
                  className={cn(
                    'text-small font-semibold transition-colors',
                    active ? 'text-accent-text' : 'text-text group-hover:text-accent-text',
                  )}
                >
                  {s.formats[fmt.id]}
                </span>
                <span className="font-mono text-[10px] text-subtle tabular-nums">{dimText}</span>
              </div>

              <div className="flex h-[74px] items-start pt-0.5">
                <div
                  className={cn(
                    'relative flex flex-col justify-between rounded-[4px] border p-1 transition-all duration-[var(--chrome-fast)]',
                    active
                      ? 'border-accent bg-bg shadow-[0_0_0_2px_var(--accent-soft)]'
                      : 'border-line-strong bg-surface/80 group-hover:border-accent/60',
                  )}
                  style={{ width: fmt.previewW, height: fmt.previewH }}
                >
                  {active && (
                    <>
                      <span
                        aria-hidden
                        className="pointer-events-none absolute -top-1 -inset-s-1 size-1.5 border border-accent bg-bg"
                      />
                      <span
                        aria-hidden
                        className="pointer-events-none absolute -top-1 -inset-e-1 size-1.5 border border-accent bg-bg"
                      />
                      <span
                        aria-hidden
                        className="pointer-events-none absolute -bottom-1 -inset-s-1 size-1.5 border border-accent bg-bg"
                      />
                      <span
                        aria-hidden
                        className="pointer-events-none absolute -bottom-1 -inset-e-1 size-1.5 border border-accent bg-bg"
                      />
                    </>
                  )}
                  <span
                    aria-hidden
                    className={cn(
                      'block w-full flex-1 rounded-[2px]',
                      active ? 'bg-accent-soft' : 'bg-raised',
                    )}
                  />
                  {fmt.previewH >= 38 && (
                    <span
                      aria-hidden
                      className="mt-1 block h-[3px] w-2/3 rounded-full bg-line-strong"
                    />
                  )}
                </div>
              </div>
            </button>
          )
        })}
      </div>
    </div>
  )
}
