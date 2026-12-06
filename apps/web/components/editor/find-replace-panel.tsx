'use client'

// Find and replace: a floating Studio card under the top-right buttons, opened with Ctrl+F (⌘F) or
// from Quick actions. Counts matches across the shown page's texts as Find is typed; Select matches
// selects them, and Replace all replaces every match as one undo step. Stays open as selection
// changes. A tab that may only view finds and selects, and replaces nothing.
import { type KeyboardEvent as ReactKeyboardEvent, useEffect, useId, useMemo, useRef, useState } from 'react'

import { type Editor, shortcutFor } from '@dazbee/editor'
import { composingKey, inField, isStageField } from '@dazbee/editor/dom-input'

import { Button } from '@/components/ui/button.tsx'
import { NoMatch } from '@/components/ui/empty-state.tsx'
import { XIcon } from '@/components/ui/icons.tsx'
import { POPOVER, TOUCH_FIELD } from '@/components/ui/looks.ts'
import { cn } from '@/lib/cn.ts'
import { useLocale, useMessages } from '@/lib/i18n/client.tsx'
import { counted, format } from '@/lib/i18n/index.ts'

import { editState, setOpen, useEditState } from './edit-store.ts'
import { useShownPage } from './editor-hooks.ts'
import { ICON_BUTTON } from './styles.ts'
import { useLiveDesign } from './use-live-design.ts'
import { useViewOnly } from './view-only.tsx'

/** What the card holds by the key it opens with: the Find field, which takes the focus. */
const FIND_FIELD = '[data-find-field]'
/** The card's body, whose own fields Ctrl+F goes back to Find from. */
const CARD = '[data-testid="find-replace"]'
const ROW_BOX = `flex h-9 ${TOUCH_FIELD} items-center gap-2 rounded-[0.625rem] border border-line bg-bg px-2.5 transition-colors duration-[var(--chrome-fast)] focus-within:border-accent`

/**
 * Ctrl+F (⌘F) opens the card, or goes back to its Find field, unless a field outside the card has
 * the keys: the browser's own find stays there.
 */
function useFindKey() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (shortcutFor(e) !== 'findReplace' || composingKey(e)) return
      const inCard = e.target instanceof Element && e.target.closest(CARD) !== null
      if (!inCard && (inField(e.target) || isStageField(e.target))) return
      e.preventDefault()
      if (editState().open !== 'findReplace') setOpen('findReplace')
      else document.querySelector<HTMLInputElement>(FIND_FIELD)?.select()
    }
    window.addEventListener('keydown', onKey, { capture: true })
    return () => window.removeEventListener('keydown', onKey, { capture: true })
  }, [])
}

export function FindReplacePanel({ editor }: { editor: Editor }) {
  const { open } = useEditState()
  useFindKey()
  if (open !== 'findReplace') return null
  return <FindReplace editor={editor} />
}

/** The floating Find and replace card under the top-right buttons. */
function FindReplace({ editor }: { editor: Editor }) {
  const t = useMessages()
  const f = t.editor.findReplace
  const locale = useLocale()
  const viewOnly = useViewOnly()
  const titleId = useId()
  const [find, setFind] = useState('')
  const [replace, setReplace] = useState('')
  // What the last Replace all did, with what it found after, said while Find finds the same: an
  // undo, or another change to the texts, ends it.
  const [said, setSaid] = useState<{ words: string; after: string } | null>(null)
  const findField = useRef<HTMLInputElement>(null)
  useEffect(() => findField.current?.focus({ preventScroll: true }), [])
  // Esc closes Find and replace without clearing the stage selection.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || composingKey(event)) return
      event.stopImmediatePropagation()
      event.preventDefault()
      setOpen(null)
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [])

  // Counted again as the design changes or another page is shown.
  const { version } = useLiveDesign(editor)
  const page = useShownPage(editor)
  const found = useMemo(() => editor.findText(find), [editor, find, version, page])

  const selectMatches = () => {
    if (found.layers.length > 0) editor.selectFound(find)
  }
  const replaceAll = () => {
    if (viewOnly || found.layers.length === 0) return
    const design = editor.design()
    const locked = found.layers.every((id) => design.nodes[id]?.lock?.content)
    const changed = editor.replaceText(find, replace)
    const words = changed > 0 ? counted(locale, f.replaced, changed) : locked ? f.allLocked : f.nothingReplaced
    setSaid({ words, after: JSON.stringify(editor.findText(find)) })
  }
  const onEnter = (run: () => void) => (e: ReactKeyboardEvent) => {
    if (e.key !== 'Enter' || composingKey(e.nativeEvent)) return
    e.preventDefault()
    run()
  }
  const saidNow = said && said.after === JSON.stringify(found) ? said.words : null
  const noMatch = saidNow === null && find !== '' && found.matches === 0
  const matchCount = find !== '' && found.matches > 0 ? counted(locale, f.matches, found.matches) : null
  const status =
    saidNow ??
    (find === ''
      ? null
      : noMatch
        ? format(t.editor.noMatch.title, { query: find })
        : `${counted(locale, f.matches, found.matches)} ${counted(locale, f.inTexts, found.layers.length)}`)

  return (
    <section
      role="dialog"
      aria-modal="false"
      aria-labelledby={titleId}
      data-testid="find-replace"
      data-panel="findReplace"
      className={cn(
        POPOVER,
        'absolute end-4 top-16 z-30 flex w-[21.25rem] max-w-[calc(100vw-2rem)] flex-col gap-2.5 p-4 max-sm:inset-x-2 max-sm:w-auto',
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <h2 id={titleId} className="font-display text-[1rem] font-semibold tracking-tight">
          {f.title}
        </h2>
        <button
          type="button"
          aria-label={t.editor.closePanel}
          data-testid="find-replace-close"
          onClick={() => setOpen(null)}
          className={cn(ICON_BUTTON, 'rounded-full')}
        >
          <XIcon size={15} aria-hidden />
        </button>
      </div>

      <label className={ROW_BOX}>
        <span className="min-w-14.5 shrink-0 whitespace-nowrap text-label text-muted">{f.find}</span>
        <input
          ref={findField}
          data-find-field=""
          name="find"
          type="search"
          value={find}
          onChange={(e) => {
            setFind(e.target.value)
            setSaid(null)
          }}
          onKeyDown={onEnter(selectMatches)}
          className="h-full min-w-0 flex-1 bg-transparent text-small text-text outline-none placeholder:text-subtle focus-visible:outline-none! [&::-webkit-search-cancel-button]:hidden"
        />
        {matchCount && (
          <span className="shrink-0 font-mono text-tiny text-muted tabular-nums" data-testid="find-count">
            {matchCount}
          </span>
        )}
      </label>

      {!viewOnly && (
        <label className={ROW_BOX}>
          <span className="min-w-14.5 shrink-0 whitespace-nowrap text-label text-muted">{f.replace}</span>
          <input
            name="replace"
            type="text"
            value={replace}
            onChange={(e) => {
              setReplace(e.target.value)
              setSaid(null)
            }}
            onKeyDown={onEnter(replaceAll)}
            className="h-full min-w-0 flex-1 bg-transparent text-small text-text outline-none placeholder:text-subtle focus-visible:outline-none!"
          />
        </label>
      )}

      <p aria-live="polite" className={cn(saidNow ? 'text-label text-muted' : 'sr-only')} data-testid="find-status">
        {status}
      </p>

      {noMatch && (
        <div aria-hidden>
          <NoMatch query={find} className="py-1" />
        </div>
      )}

      <div className="mt-0.5 flex items-center justify-end gap-2">
        <Button
          variant="secondary"
          size="md"
          disabled={found.layers.length === 0}
          onClick={selectMatches}
          className={TOUCH_FIELD}
        >
          {f.selectMatches}
        </Button>
        {!viewOnly && (
          <Button
            variant="primary"
            size="md"
            disabled={found.layers.length === 0}
            onClick={replaceAll}
            className={TOUCH_FIELD}
          >
            {f.replaceAll}
          </Button>
        )}
      </div>
    </section>
  )
}
