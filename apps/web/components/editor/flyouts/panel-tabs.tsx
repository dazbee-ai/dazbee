'use client'

// The tabs atop a left panel, as the Assets and Brand mocks draw them: a grey track holding one button for each tab,
// the shown one raised on the panel's own ground. Arrow keys move between them, as a tab list's do.
import type { KeyboardEvent } from 'react'

import type { Icon } from '@/components/ui/icons.tsx'
import { FOCUS_RING } from '@/components/ui/looks.ts'
import { cn } from '@/lib/cn.ts'

export interface PanelTab<Id extends string> {
  id: Id
  label: string
  icon?: Icon
}

export function PanelTabs<Id extends string>({
  label,
  tabs,
  shown,
  onShow,
  idPrefix,
}: {
  /** What the tabs choose between, for a screen reader. */
  label: string
  tabs: readonly PanelTab<Id>[]
  shown: Id
  onShow: (id: Id) => void
  /** Starts the ids of each tab and the part it shows, `${idPrefix}-tab-${id}` and `${idPrefix}-${id}`. */
  idPrefix: string
}) {
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0
    if (step === 0) return
    event.preventDefault()
    const rtl = getComputedStyle(event.currentTarget).direction === 'rtl'
    const at = tabs.findIndex((tab) => tab.id === shown)
    const next = tabs[(at + (rtl ? -step : step) + tabs.length) % tabs.length]
    if (!next) return
    onShow(next.id)
    event.currentTarget.querySelector<HTMLElement>(`#${idPrefix}-tab-${next.id}`)?.focus()
  }
  return (
    <div
      role="tablist"
      aria-label={label}
      onKeyDown={onKeyDown}
      className="mb-3 flex shrink-0 gap-0.5 rounded-[0.75rem] bg-hover p-0.5"
    >
      {tabs.map(({ id, label: name, icon: Glyph }) => {
        const on = id === shown
        return (
          <button
            key={id}
            id={`${idPrefix}-tab-${id}`}
            type="button"
            role="tab"
            aria-selected={on}
            aria-controls={`${idPrefix}-${id}`}
            tabIndex={on ? 0 : -1}
            onClick={() => onShow(id)}
            className={cn(
              'flex h-8.5 min-w-0 flex-auto cursor-pointer items-center justify-center gap-1 rounded-[0.625rem] px-2 text-caption whitespace-nowrap transition-colors duration-[var(--chrome-fast)]',
              FOCUS_RING,
              on ? 'bg-bg font-medium text-text shadow-[0_0_0_1px_var(--line)]' : 'text-muted hover:text-text',
            )}
          >
            {Glyph && <Glyph size={13} aria-hidden className="shrink-0" />}
            <span className="truncate">{name}</span>
          </button>
        )
      })}
    </div>
  )
}
