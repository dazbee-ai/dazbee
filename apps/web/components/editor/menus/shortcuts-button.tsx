'use client'

// Every keyboard shortcut of the editor in the shortcuts list, made from the shortcut table: its
// groups and rows in the table's order. It opens from the View card's keyboard button, with its own
// key anywhere but a text field, or from Quick actions, each through `shortcutsOpen`, which the list
// follows.
import { useEffect, useMemo } from 'react'

import { shortcutFor, shortcutsList } from '@dazbee/editor'
import { inField, isStageField } from '@dazbee/editor/dom-input'

import { useViewOnly } from '@/components/editor/view-only.tsx'
import { KeyboardIcon } from '@/components/ui/icons.tsx'
import { ShortcutsDialog } from '@/components/ui/shortcuts-dialog.tsx'
import { useValue, valueStore } from '@/lib/editor/value-store.ts'
import { useMessages } from '@/lib/i18n/client.tsx'
import { format } from '@/lib/i18n/index.ts'
import { keyOf } from '@/lib/shortcut-keys.ts'

/** The list's groups and rows, from the table. */
const LISTED = shortcutsList()
/** What a tab that may only view lists: the keys that only look, select, copy or move the view. */
const LISTED_VIEWING = shortcutsList({ viewOnly: true })
/** Whether the shortcuts list is open: its button, its key and Quick actions open it, and it closes itself. */
export const shortcutsOpen = valueStore(false)

export function ShortcutsButton({ className }: { className: string }) {
  const messages = useMessages().editor
  const viewOnly = useViewOnly()
  const names = messages.actions
  const open = useValue(shortcutsOpen)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // "?" typed into a text on the stage goes through the stage field, which may hear it first.
      if (shortcutFor(e) !== 'shortcuts' || inField(e.target) || isStageField(e.target)) return
      e.preventDefault()
      shortcutsOpen.set(true)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const groups = useMemo(
    () =>
      (viewOnly ? LISTED_VIEWING : LISTED).map(({ group, rows }) => ({
        group,
        name: messages.shortcuts.groups[group],
        rows: rows.map(({ action, keys }) => ({ action, name: names[action], keys })),
      })),
    [viewOnly, messages.shortcuts.groups, names],
  )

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
      <ShortcutsDialog open={open} onClose={() => shortcutsOpen.set(false)} groups={groups} />
    </>
  )
}
