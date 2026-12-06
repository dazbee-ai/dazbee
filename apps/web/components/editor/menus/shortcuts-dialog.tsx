'use client'

// Every keyboard shortcut of the editor in one place, made from the shortcut table: its groups
// and rows in the table's order, with each key as this computer names it. It opens from the View
// card's keyboard button, with its own key anywhere but a text field, or from Quick actions, each
// through `shortcutsOpen`, which the dialog follows.
import { useEffect, useMemo, useRef, useState } from 'react'

import { onMac, shortcutFor, shortcutsList } from '@dazbee/editor'
import { inField, isStageField } from '@dazbee/editor/dom-input'

import { useViewOnly } from '@/components/editor/view-only.tsx'
import { NoMatch } from '@/components/ui/empty-state.tsx'
import { KeyboardIcon, MagnifyingGlassIcon, XIcon } from '@/components/ui/icons.tsx'
import { TOUCH_FIELD, TOUCH_SQUARE } from '@/components/ui/looks.ts'
import { overlayScroll } from '@/components/ui/overlay-scroll.ts'
import { cn } from '@/lib/cn.ts'
import { fold } from '@/lib/editor/action-search.ts'
import { keyOf, keysOf } from '@/lib/editor/shortcut-keys.ts'
import { useValue, valueStore } from '@/lib/editor/value-store.ts'
import { useMessages } from '@/lib/i18n/client.tsx'
import { format } from '@/lib/i18n/index.ts'

/** The list's groups and rows, from the table. */
const LISTED = shortcutsList()
/** What a tab that may only view lists: the keys that only look, select, copy or move the view. */
const LISTED_VIEWING = shortcutsList({ viewOnly: true })
/** Whether the shortcuts list is open: its button, its key and Quick actions open it, and it closes itself. */
export const shortcutsOpen = valueStore(false)

export function ShortcutsButton({ className }: { className: string }) {
  const messages = useMessages().editor
  const viewOnly = useViewOnly()
  const t = messages.shortcuts
  const names = messages.actions
  const dialog = useRef<HTMLDialogElement>(null)
  const search = useRef<HTMLInputElement>(null)
  const [mac, setMac] = useState(false)
  const [query, setQuery] = useState('')
  const open = useValue(shortcutsOpen)

  useEffect(() => {
    setMac(onMac())
    const onKey = (e: KeyboardEvent) => {
      // "?" typed into a text on the stage goes through the stage field, which may hear it first.
      if (shortcutFor(e) !== 'shortcuts' || inField(e.target) || isStageField(e.target)) return
      e.preventDefault()
      shortcutsOpen.set(true)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  useEffect(() => {
    if (open && !dialog.current?.open) {
      setQuery('')
      dialog.current?.showModal()
      search.current?.focus()
    } else if (!open && dialog.current?.open) {
      dialog.current.close()
    }
  }, [open])

  const groups = useMemo(() => {
    const base = viewOnly ? LISTED_VIEWING : LISTED
    const needle = fold(query)
    if (!needle) return base
    return base
      .map((section) => {
        const groupMatches = fold(t.groups[section.group]).includes(needle)
        const rows = groupMatches
          ? section.rows
          : section.rows.filter(({ action, keys }) => {
              if (fold(names[action]).includes(needle)) return true
              return keys.some((spec) => fold(keysOf(spec, mac).join(' ')).includes(needle))
            })
        return { ...section, rows }
      })
      .filter((section) => section.rows.length > 0)
  }, [viewOnly, query, t.groups, names, mac])

  return (
    <>
      <button
        type="button"
        aria-label={names.shortcuts}
        title={format(messages.arrange.withKey, { label: names.shortcuts, key: keyOf('shortcuts') })}
        onClick={() => shortcutsOpen.set(true)}
        className={className}
      >
        <KeyboardIcon size={16} aria-hidden />
      </button>
      <dialog
        ref={dialog}
        aria-labelledby="shortcuts-title"
        data-testid="shortcuts"
        onClick={(e) => e.target === e.currentTarget && e.currentTarget.close()}
        onClose={() => shortcutsOpen.set(false)}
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
            {groups.length === 0 ? (
              <NoMatch query={query.trim()} />
            ) : (
              <div className="columns-1 gap-8 sm:columns-2">
                {groups.map(({ group, rows }) => (
                  <section key={group} aria-labelledby={`shortcuts-${group}`} className="mb-5 break-inside-avoid">
                    <h3 id={`shortcuts-${group}`} className="mb-2 text-small font-semibold text-text">
                      {t.groups[group]}
                    </h3>
                    <dl className="flex flex-col">
                      {rows.map(({ action, keys }) => (
                        <div
                          key={action}
                          data-shortcut={action}
                          className="flex items-center justify-between gap-3 py-1.5"
                        >
                          <dt className="min-w-0 text-small text-text">{names[action]}</dt>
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
    </>
  )
}
