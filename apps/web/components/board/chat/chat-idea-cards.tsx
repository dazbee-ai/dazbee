'use client'

// Numbered Idea angle cards inside Board chat (pen.dev C1 & C2): collapsible `6 ideas ⌄` bar
// for past turns, and expandable numbered cards with cobalt active border + `Make 4` and `Put on board`.
import { useEffect, useState } from 'react'

import type { IdeaAngle } from '@dazbee/schema'

import { CaretDownIcon, CaretUpIcon, PageIcon, SparksIcon } from '@/components/ui/icons.tsx'
import { cn } from '@/lib/cn.ts'
import { useMessages } from '@/lib/i18n/client.tsx'
import { format } from '@/lib/i18n/index.ts'

export function ChatIdeaCards({
  angles,
  defaultCollapsed,
  busy,
  onMakeFour,
  onPutOnBoard,
}: {
  angles: readonly IdeaAngle[]
  defaultCollapsed: boolean
  busy: boolean
  onMakeFour: (angle: IdeaAngle) => void
  onPutOnBoard: (angle: IdeaAngle) => void
}) {
  const c = useMessages().board.chat
  const [collapsed, setCollapsed] = useState(defaultCollapsed)
  const [selectedId, setSelectedId] = useState<string | null>(angles[0]?.id ?? null)

  // Auto-collapse earlier idea lists into a compact pill once a job starts below them (pen.dev C2).
  useEffect(() => {
    if (defaultCollapsed) setCollapsed(true)
  }, [defaultCollapsed])

  if (collapsed) {
    return (
      <button
        type="button"
        data-testid="chat-ideas-collapsed"
        onClick={() => setCollapsed(false)}
        className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-[0.75rem] border border-line bg-surface/70 px-3 py-2 text-start text-caption font-medium text-muted transition-colors hover:border-line-strong hover:text-text active:scale-[0.99]"
      >
        <span className="flex items-center gap-2">
          <SparksIcon size={14} aria-hidden className="text-muted" />
          <span>{format(c.ideasCount, { n: angles.length })}</span>
        </span>
        <CaretDownIcon size={13} aria-hidden />
      </button>
    )
  }

  return (
    <div data-testid="chat-ideas-list" className="flex flex-col gap-2">
      {defaultCollapsed && (
        <button
          type="button"
          onClick={() => setCollapsed(true)}
          className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-[0.625rem] border border-line bg-surface/60 px-3 py-1.5 text-caption font-medium text-muted hover:text-text"
        >
          <span className="flex items-center gap-2">
            <SparksIcon size={13} aria-hidden />
            <span>{format(c.ideasCount, { n: angles.length })}</span>
          </span>
          <CaretUpIcon size={13} aria-hidden />
        </button>
      )}

      {angles.map((angle, index) => {
        const active = selectedId === angle.id
        return (
          <div
            key={`${angle.id}-${index}`}
            data-testid={`chat-idea-card-${index + 1}`}
            className={cn(
              'rounded-[0.875rem] border px-3.5 py-3 transition-colors duration-150',
              active
                ? 'border-accent bg-accent-soft/15'
                : 'border-line bg-surface/55 hover:border-line-strong hover:bg-surface/90',
            )}
          >
            <button
              type="button"
              onClick={() => setSelectedId(active ? null : angle.id)}
              aria-expanded={active}
              className="flex w-full cursor-pointer flex-col gap-0.5 text-start focus-visible:outline-none"
            >
              <span className="flex items-baseline gap-2">
                <span className="font-mono text-caption text-subtle tabular-nums">{index + 1}</span>
                <span className="text-small font-semibold text-text">{angle.title}</span>
              </span>
              {angle.hook && (
                <span className="ps-4 text-caption text-muted">{format(c.hookQuote, { hook: angle.hook })}</span>
              )}
            </button>

            {active && (
              <div className="mt-2.5 flex flex-col gap-2 ps-4">
                <dl className="flex flex-col gap-1 text-caption text-muted">
                  {angle.audience && (
                    <div className="flex gap-1.5">
                      <dt className="shrink-0 font-medium text-subtle">
                        {format(c.fieldLabel, { label: c.forLabel })}
                      </dt>
                      <dd>{angle.audience}</dd>
                    </div>
                  )}
                  {angle.pain && (
                    <div className="flex gap-1.5">
                      <dt className="shrink-0 font-medium text-subtle">
                        {format(c.fieldLabel, { label: c.painLabel })}
                      </dt>
                      <dd>{angle.pain}</dd>
                    </div>
                  )}
                  {angle.offer && (
                    <div className="flex gap-1.5">
                      <dt className="shrink-0 font-medium text-subtle">
                        {format(c.fieldLabel, { label: c.offerLabel })}
                      </dt>
                      <dd>{angle.offer}</dd>
                    </div>
                  )}
                </dl>

                <div className="flex flex-wrap items-center gap-2 pt-0.5">
                  <button
                    type="button"
                    disabled={busy}
                    data-testid={`chat-idea-make-${index + 1}`}
                    onClick={() => onMakeFour(angle)}
                    className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-[0.5rem] bg-accent-solid px-3 text-caption font-semibold text-on-accent transition-transform duration-150 hover:bg-accent-solid-hover active:scale-[0.97] disabled:opacity-50"
                  >
                    <SparksIcon size={13} aria-hidden />
                    <span>{c.makeFour}</span>
                  </button>
                  <button
                    type="button"
                    data-testid={`chat-idea-pin-${index + 1}`}
                    onClick={() => onPutOnBoard(angle)}
                    className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-[0.5rem] border border-line-strong bg-bg px-3 text-caption font-medium text-text transition-transform duration-150 hover:bg-hover active:scale-[0.97]"
                  >
                    <PageIcon size={13} aria-hidden className="text-muted" />
                    <span>{c.putOnBoard}</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}
