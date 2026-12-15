'use client'

import * as Popover from '@radix-ui/react-popover'
import { useState } from 'react'

import { CaretDownIcon, CheckIcon, MagnifyingGlassIcon } from '@/components/ui/icons.tsx'
import { FOCUS_RING, POPOVER } from '@/components/ui/looks.ts'
import { overlayScroll } from '@/components/ui/overlay-scroll.ts'
import { cn } from '@/lib/cn.ts'
import { useMessages } from '@/lib/i18n/client.tsx'
import { format } from '@/lib/i18n/index.ts'

export function ExportSelection({
  label,
  options,
  excluded,
  onChange,
  container,
}: {
  label: string
  options: { id: string; name: string; detail?: string }[]
  excluded: Set<string>
  onChange: (excluded: Set<string>) => void
  container: HTMLElement | null
}) {
  const v = useMessages().editor.variantsUi
  const [query, setQuery] = useState('')
  const filtered = options.filter((o) => o.name.toLowerCase().includes(query.toLowerCase().trim()))
  const selected = options.filter((o) => !excluded.has(o.id))
  const all = selected.length === options.length
  return (
    <Popover.Root onOpenChange={() => setQuery('')}>
      <Popover.Trigger asChild>
        <button
          type="button"
          disabled={!options.length}
          aria-label={label}
          className={cn(
            'inline-flex h-8 min-w-0 cursor-pointer items-center gap-1.5 rounded-lg border border-line bg-bg px-2.5 text-tiny font-medium hover:bg-hover disabled:opacity-50',
            FOCUS_RING,
          )}
        >
          <span className="max-w-28 truncate">
            {!selected.length
              ? v.noneSelected
              : all
                ? label
                : selected.length === 1
                  ? selected[0]?.name
                  : format(v.someSelected, { selected: selected.length, total: options.length })}
          </span>
          <CaretDownIcon size={12} className="shrink-0 text-muted" aria-hidden />
        </button>
      </Popover.Trigger>
      <Popover.Portal container={container}>
        <Popover.Content
          align="end"
          sideOffset={6}
          collisionPadding={12}
          className={cn(
            POPOVER,
            'flex max-h-[min(22rem,var(--radix-popover-content-available-height))] w-64 flex-col gap-1 p-1.5 text-label',
          )}
        >
          {options.length > 6 && (
            <label className="flex h-9 shrink-0 items-center gap-2 rounded-md bg-field px-2">
              <MagnifyingGlassIcon size={15} aria-hidden />
              <input
                autoFocus
                type="search"
                name="export-filter"
                className="min-w-0 flex-1 bg-transparent outline-none"
                aria-label={label}
                placeholder={label}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </label>
          )}
          <button
            type="button"
            className="flex h-8 shrink-0 cursor-pointer items-center justify-between border-b border-line px-2 text-tiny font-medium text-accent-text"
            onClick={() => onChange(new Set(all ? options.map((o) => o.id) : []))}
          >
            {all ? v.clearSelection : v.selectAll}
            <span className="text-muted">
              {selected.length} / {options.length}
            </span>
          </button>
          <div ref={overlayScroll} className="min-h-0 overflow-y-auto">
            {filtered.map((o) => (
              <button
                key={o.id}
                type="button"
                aria-pressed={!excluded.has(o.id)}
                onClick={() => {
                  const next = new Set(excluded)
                  if (next.has(o.id)) next.delete(o.id)
                  else next.add(o.id)
                  onChange(next)
                }}
                className="flex h-9 w-full cursor-pointer items-center gap-2 rounded-md px-2 text-start hover:bg-hover"
              >
                <span
                  className={cn(
                    'grid size-4 shrink-0 place-items-center rounded border border-line-strong',
                    !excluded.has(o.id) && 'border-accent bg-accent text-white',
                  )}
                >
                  {!excluded.has(o.id) && <CheckIcon size={12} aria-hidden />}
                </span>
                <span className="min-w-0 flex-1 truncate">{o.name}</span>
                {o.detail && <span className="shrink-0 font-mono text-micro text-muted">{o.detail}</span>}
              </button>
            ))}
            {!filtered.length && <p className="p-3 text-center text-muted">{v.emptySearch}</p>}
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}
