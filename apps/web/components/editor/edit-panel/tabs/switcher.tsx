'use client'

// The inspector's underline tab bar: crisp full-bleed tabs (Design | Layout) with a clean bottom
// accent indicator and zero pill chrome. Arrow keys, Home and End move across the tabs in reading
// direction.
import { type KeyboardEvent, type ReactNode, useEffect, useRef } from 'react'

import { moveAlong } from '@/components/editor/arrow-keys.ts'
import { FOCUS_RING } from '@/components/ui/looks.ts'
import { cn } from '@/lib/cn.ts'
import { useMessages } from '@/lib/i18n/client.tsx'

import type { SwitcherTabId } from './tabs.ts'

/** The id of the switcher tab `id`'s button, which names its tab panel. */
export const switcherTabId = (id: SwitcherTabId) => `switcher-tab-${id}`
/** The id of the tab panel the switcher shows into. */
export const SWITCHER_PANEL_ID = 'switcher-panel'

/** The keys that move along the switcher, picking the switcher tab they reach: the arrow keys across, Home and End. */
const MOVES: readonly string[] = ['ArrowLeft', 'ArrowRight', 'Home', 'End']

/** Whether `key` moves along the switcher; any other key on a focused switcher tab picks none. */
export function movesAlong(key: string) {
  return MOVES.includes(key)
}

export function Switcher({
  switcherTabs,
  shown,
  onPick,
  end,
}: {
  switcherTabs: SwitcherTabId[]
  shown: SwitcherTabId
  onPick: (id: SwitcherTabId) => void
  /** Optional trailing controls on the same top bar (e.g. Lock/Unlock for locked layers). */
  end?: ReactNode
}) {
  const t = useMessages()
  const list = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const at = document.activeElement
    if (!(at instanceof HTMLElement) || !list.current?.contains(at) || at.dataset.switcherTab === shown) return
    list.current.querySelector<HTMLElement>(`[data-switcher-tab="${shown}"]`)?.focus()
  }, [shown])
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (!movesAlong(event.key)) return
    moveAlong(event, [...event.currentTarget.querySelectorAll<HTMLElement>('[role="tab"]')])
    const reached = (document.activeElement as HTMLElement | null)?.dataset.switcherTab as SwitcherTabId | undefined
    if (reached && reached !== shown) onPick(reached)
  }
  return (
    <div className="flex min-h-11 shrink-0 items-center justify-between gap-2 px-4">
      <div
        ref={list}
        role="tablist"
        aria-label={t.editor.editPanel.switcher}
        data-switcher
        onKeyDown={onKeyDown}
        className="flex min-w-0 items-center gap-5"
      >
        {switcherTabs.map((id) => (
          <button
            key={id}
            type="button"
            role="tab"
            id={switcherTabId(id)}
            aria-selected={id === shown}
            aria-controls={SWITCHER_PANEL_ID}
            tabIndex={id === shown ? 0 : -1}
            data-switcher-tab={id}
            onClick={() => onPick(id)}
            className={cn(
              'relative flex h-11 cursor-pointer items-center px-0.5 text-caption font-medium text-muted transition-colors duration-[var(--chrome-fast)] hover:text-text aria-selected:text-text',
              'after:pointer-events-none after:absolute after:inset-x-0 after:bottom-0 after:h-[2px] after:rounded-full after:bg-transparent aria-selected:after:bg-accent',
              FOCUS_RING,
            )}
          >
            {t.editor.editPanel.switcherTabs[id]}
          </button>
        ))}
      </div>
      {end}
    </div>
  )
}
