'use client'

// A list of keyboard shortcuts in one dialog, in the groups and rows it is given, each key as this
// computer names it, with a search over the rows' names, the groups' names and the keys. The editor
// and the Board each give it their rows, read from their shortcut tables, and say when it is open.
import { useEffect, useMemo, useRef, useState } from 'react'

import { onMac } from '@dazbee/editor'

import { NoMatch } from '@/components/ui/empty-state.tsx'
import { MagnifyingGlassIcon, XIcon } from '@/components/ui/icons.tsx'
import { TOUCH_FIELD, TOUCH_SQUARE } from '@/components/ui/looks.ts'
import { overlayScroll } from '@/components/ui/overlay-scroll.ts'
import { fold } from '@/lib/action-search.ts'
import { cn } from '@/lib/cn.ts'
import { useMessages } from '@/lib/i18n/client.tsx'
import { keysOf } from '@/lib/shortcut-keys.ts'

/** A group of the list: its name and its rows, each an action's name and its keys as the table spells them. */
export interface ShortcutsGroup {
  group: string
  name: string
  rows: readonly { action: string; name: string; keys: readonly string[] }[]
}

/** The shortcuts list, shown while `open`; it closes itself on Esc, its close button or a press outside, through `onClose`. */
export function ShortcutsDialog({
  open,
  onClose,
  groups,
}: {
  open: boolean
  onClose: () => void
  groups: readonly ShortcutsGroup[]
}) {
  const t = useMessages().editor.shortcuts
  const dialog = useRef<HTMLDialogElement>(null)
  const search = useRef<HTMLInputElement>(null)
  const [mac, setMac] = useState(false)
  const [query, setQuery] = useState('')

  useEffect(() => setMac(onMac()), [])

  useEffect(() => {
    if (open && !dialog.current?.open) {
      setQuery('')
      dialog.current?.showModal()
      search.current?.focus()
    } else if (!open && dialog.current?.open) {
      dialog.current.close()
    }
  }, [open])

  const shown = useMemo(() => {
    const needle = fold(query)
    if (!needle) return groups
    return groups
      .map((section) => {
        const groupMatches = fold(section.name).includes(needle)
        const rows = groupMatches
          ? section.rows
          : section.rows.filter(({ name, keys }) => {
              if (fold(name).includes(needle)) return true
              return keys.some((spec) => fold(keysOf(spec, mac).join(' ')).includes(needle))
            })
        return { ...section, rows }
      })
      .filter((section) => section.rows.length > 0)
  }, [groups, query, mac])

  return (
    <dialog
      ref={dialog}
      aria-labelledby="shortcuts-title"
      data-testid="shortcuts"
      onClick={(e) => e.target === e.currentTarget && e.currentTarget.close()}
      onClose={onClose}
      className="visible m-auto max-h-[min(82dvh,42rem)] w-[min(94vw,47.5rem)] overflow-hidden rounded-2xl border border-line-strong bg-card p-0 text-text backdrop:bg-bg/55"
    >
      <div className="flex max-h-[inherit] flex-col gap-4 p-6">
        <div className="flex shrink-0 items-center justify-between gap-2">
          <h2 id="shortcuts-title" className="font-display text-[1.125rem] font-bold tracking-tight">
            {t.title}
          </h2>
          <button
            type="button"
            aria-label={t.close}
            onClick={() => dialog.current?.close()}
            className={`grid size-8 ${TOUCH_SQUARE} cursor-pointer place-items-center rounded-full text-muted transition-colors duration-[var(--chrome-fast)] hover:bg-hover hover:text-text active:bg-pressed`}
          >
            <XIcon size={16} aria-hidden />
          </button>
        </div>
        <label
          className={cn(
            'flex h-10 shrink-0 items-center gap-2 rounded-full border border-line bg-bg px-3.5 transition-colors duration-[var(--chrome-fast)] focus-within:border-accent',
            TOUCH_FIELD,
          )}
        >
          <MagnifyingGlassIcon size={15} aria-hidden className="shrink-0 text-muted" />
          <input
            ref={search}
            name="shortcuts-search"
            type="text"
            aria-label={t.search}
            placeholder={t.search}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault()
                dialog.current?.close()
              }
            }}
            className="h-full min-w-0 flex-1 bg-transparent text-small text-text outline-none placeholder:text-subtle focus-visible:outline-none!"
          />
        </label>
        <div ref={overlayScroll} className="min-h-0 overflow-y-auto">
          {shown.length === 0 ? (
            <NoMatch query={query.trim()} />
          ) : (
            <div className="columns-1 gap-8 sm:columns-2">
              {shown.map(({ group, name, rows }) => (
                <section key={group} aria-labelledby={`shortcuts-${group}`} className="mb-5 break-inside-avoid">
                  <h3 id={`shortcuts-${group}`} className="mb-2 text-small font-semibold text-text">
                    {name}
                  </h3>
                  <dl className="flex flex-col">
                    {rows.map(({ action, name: rowName, keys }) => (
                      <div
                        key={action}
                        data-shortcut={action}
                        className="flex items-center justify-between gap-3 py-1.5"
                      >
                        <dt className="min-w-0 text-small text-text">{rowName}</dt>
                        <dd className="flex shrink-0 flex-wrap justify-end gap-1.5" dir="ltr">
                          {keys.slice(0, 2).map((spec, n) => (
                            <span key={spec} className="flex items-center gap-1">
                              {n > 0 && <span className="pe-0.5 text-caption text-subtle">{t.or}</span>}
                              {keysOf(spec, mac).map((key, i) => (
                                <kbd
                                  key={i}
                                  className="min-w-6 rounded-[0.375rem] border border-line bg-surface px-1.5 py-0.5 text-center font-mono text-micro text-muted"
                                >
                                  {key}
                                </kbd>
                              ))}
                            </span>
                          ))}
                        </dd>
                      </div>
                    ))}
                  </dl>
                </section>
              ))}
            </div>
          )}
        </div>
      </div>
    </dialog>
  )
}
