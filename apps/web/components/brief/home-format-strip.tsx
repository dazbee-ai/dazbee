'use client'

import { useLayoutEffect, useRef, useState } from 'react'

import { SpaceMark } from '@/components/library/canvas-rulers.tsx'
import { Radio, RadioGroup } from '@/components/ui/radio-group.tsx'
import { StudioArt } from '@/components/ui/studio-art.tsx'
import { sizeText, STUDIO_FORMATS, type StudioFormatId } from '@/lib/brief.ts'
import { useMessages } from '@/lib/i18n/client.tsx'

export function HomeFormatStrip({
  selectedId,
  onSelect,
}: {
  selectedId: StudioFormatId | 'custom'
  onSelect: (id: StudioFormatId) => void
}) {
  const s = useMessages().home.studio
  const wrapRef = useRef<HTMLDivElement>(null)
  const [curve, setCurve] = useState<{ startX: number; endX: number; endY: number; width: number } | null>(null)

  useLayoutEffect(() => {
    const wrap = wrapRef.current
    if (!wrap) return
    const measure = () => {
      if (selectedId === 'custom') {
        setCurve(null)
        return
      }
      const slot = wrap.querySelector<HTMLElement>(`[data-testid="studio-format-${selectedId}"]`)
      if (!slot) {
        setCurve(null)
        return
      }
      const wr = wrap.getBoundingClientRect()
      const sr = slot.getBoundingClientRect()
      setCurve({
        startX: wr.width / 2,
        endX: sr.left - wr.left + sr.width / 2,
        endY: sr.top - wr.top - 2,
        width: wr.width,
      })
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(wrap)
    return () => observer.disconnect()
  }, [selectedId])

  return (
    <div ref={wrapRef} className="format-strip-wrap relative w-full">
      <SpaceMark label="60" className="format-space-mark hidden lg:block" />

      {curve && curve.width > 0 && curve.endY > 8 && (
        <svg
          aria-hidden
          width={curve.width}
          height={curve.endY + 4}
          className="pointer-events-none absolute inset-x-0 top-0 z-3 hidden overflow-visible opacity-45 lg:block"
        >
          <path
            d={`M ${curve.startX} 0 C ${curve.startX} ${curve.endY * 0.65}, ${curve.endX} ${curve.endY * 0.3}, ${curve.endX} ${curve.endY}`}
            fill="none"
            stroke="var(--accent)"
            strokeWidth={1.5}
          />
          <circle cx={curve.endX} cy={curve.endY} r={3} fill="var(--bg)" stroke="var(--accent)" strokeWidth={1.5} />
          <circle cx={curve.startX} cy={0} r={4} fill="var(--accent)" stroke="var(--bg)" strokeWidth={2} />
        </svg>
      )}

      <RadioGroup
        label={s.sizeHeading}
        value={selectedId === 'custom' ? undefined : selectedId}
        options={STUDIO_FORMATS.map(({ id }) => id)}
        onPick={onSelect}
        className="format-strip grid w-full grid-cols-4 gap-2"
      >
        {STUDIO_FORMATS.map(({ id, width, height }) => (
          <Radio
            key={id}
            value={id}
            data-testid={`studio-format-${id}`}
            className="format-stamp flex cursor-pointer flex-col items-center gap-1 py-3.5 text-text"
          >
            <StudioArt kind={id} className="mb-1 size-14" />
            <span className="text-small font-semibold">{s.formats[id]}</span>
            <span dir="ltr" className="font-mono text-micro text-muted">
              {id === 'print' ? s.printMeta : sizeText(width, height)}
            </span>
          </Radio>
        ))}
      </RadioGroup>
    </div>
  )
}
