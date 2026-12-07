'use client'

// The round's sizes as slots under the Home prompt box (`mocks/02-home`): each a small frame of its
// shape with its name and size over it, the picked one in cobalt with handles at its corners, a
// cobalt curve from the box's bottom handle to it, and the 60 px spacing mark beside the gap.
import { useLayoutEffect, useRef, useState } from 'react'

import { FOCUS_RING } from '@/components/ui/looks.ts'
import { STUDIO_FORMATS, type StudioFormatId } from '@/lib/brief.ts'
import { cn } from '@/lib/cn.ts'
import { useMessages } from '@/lib/i18n/client.tsx'

import { SpaceMark } from './home-rulers.tsx'

/** Where the picked slot's four handles sit. */
const CORNERS = [
  '-top-1.25 -inset-s-1.25',
  '-top-1.25 -inset-e-1.25',
  '-bottom-1.25 -inset-s-1.25',
  '-bottom-1.25 -inset-e-1.25',
] as const

/** A length in mock px as rem, so it follows the density. */
const rem = (px: number) => `${px / 16}rem`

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
  const slotRefs = useRef<Partial<Record<StudioFormatId, HTMLButtonElement | null>>>({})
  const [curve, setCurve] = useState<{ startX: number; endX: number; endY: number; width: number } | null>(null)

  useLayoutEffect(() => {
    const wrap = wrapRef.current
    if (!wrap) return
    const measure = () => {
      const slot = selectedId === 'custom' ? null : slotRefs.current[selectedId]
      if (!slot) {
        setCurve(null)
        return
      }
      const wr = wrap.getBoundingClientRect()
      const sr = slot.getBoundingClientRect()
      setCurve({
        startX: wr.width / 2,
        endX: sr.left - wr.left + sr.width / 2,
        endY: sr.top - wr.top - 4,
        width: wr.width,
      })
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(wrap)
    return () => observer.disconnect()
  }, [selectedId])

  return (
    <div ref={wrapRef} className="relative mx-auto w-full max-w-278 pt-10 lg:pt-15">
      <SpaceMark label="60" className="absolute end-6 top-0 hidden h-15 lg:block" />

      {curve && curve.width > 0 && (
        <svg
          aria-hidden
          width={curve.width}
          height={curve.endY + 4}
          className="pointer-events-none absolute inset-x-0 top-0 z-[3] hidden overflow-visible opacity-35 lg:block"
        >
          <path
            d={`M ${curve.startX} 0 C ${curve.startX} ${curve.endY * 0.6}, ${curve.endX} ${curve.endY * 0.3}, ${curve.endX} ${curve.endY}`}
            fill="none"
            stroke="var(--accent)"
            strokeWidth={1.5}
          />
          <circle cx={curve.endX} cy={curve.endY} r={3} fill="var(--bg)" stroke="var(--accent)" strokeWidth={1.5} />
          <circle cx={curve.startX} cy={0} r={4.25} fill="var(--accent)" stroke="var(--bg)" strokeWidth={2} />
        </svg>
      )}

      <div
        role="radiogroup"
        aria-label={s.sizeHeading}
        className="grid grid-cols-2 justify-items-center gap-x-3 gap-y-5 sm:grid-cols-4 lg:grid-cols-[repeat(8,7.75rem)] lg:justify-between"
      >
        {STUDIO_FORMATS.map((preset) => {
          const active = selectedId === preset.id
          return (
            <button
              key={preset.id}
              ref={(el) => {
                slotRefs.current[preset.id] = el
              }}
              type="button"
              role="radio"
              aria-checked={active}
              data-testid={`studio-format-${preset.id}`}
              onClick={() => onSelect(preset.id)}
              className={cn(
                'group relative flex cursor-pointer flex-col items-center text-start text-text',
                FOCUS_RING,
              )}
            >
              <span className="flex flex-col gap-1.5" style={{ width: rem(preset.previewW) }}>
                <span className="flex flex-col text-label leading-[0.875rem] whitespace-nowrap">
                  <span
                    className={cn(
                      'transition-colors duration-[var(--chrome-fast)] ease-[var(--ease-out)]',
                      active ? 'font-semibold text-accent-text' : 'font-medium group-hover:text-accent-text',
                    )}
                  >
                    {s.formats[preset.id]}
                  </span>
                  <span className="font-mono text-[0.625rem] text-muted tabular-nums">
                    {preset.id === 'print' ? s.printMeta : `${preset.width}×${preset.height}`}
                  </span>
                </span>

                <span
                  className={cn(
                    'relative flex flex-col gap-1 rounded-[0.125rem] bg-art-frame p-1.25 transition-colors duration-[var(--chrome-fast)] ease-[var(--ease-out)]',
                    active ? 'border-[1.5px] border-accent' : 'border border-line-strong group-hover:border-text',
                  )}
                  style={{ width: rem(preset.previewW), height: rem(preset.previewH) }}
                >
                  <span
                    aria-hidden
                    className={cn('block rounded-[0.0625rem]', active ? 'bg-hlc' : 'bg-art-img')}
                    style={{ flex: `0 0 ${rem(Math.round(preset.previewH * 0.55))}` }}
                  />
                  {preset.previewH >= 32 && (
                    <>
                      <span aria-hidden className="h-0.5 w-[70%] rounded-[0.0625rem] bg-line-strong" />
                      <span aria-hidden className="h-0.5 w-[45%] rounded-[0.0625rem] bg-line-strong" />
                    </>
                  )}
                  {active &&
                    CORNERS.map((place) => (
                      <span
                        key={place}
                        aria-hidden
                        className={cn(
                          'pointer-events-none absolute z-[3] size-2 border-[1.5px] border-accent bg-bg',
                          place,
                        )}
                      />
                    ))}
                </span>
              </span>
            </button>
          )
        })}
      </div>
    </div>
  )
}
