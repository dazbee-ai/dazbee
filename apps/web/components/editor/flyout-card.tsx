'use client'

// The open flyout's card, the left panel beside the stage: Back and the design's name atop it, then its title, the
// small grey note its content sets, Close, and what it shows. It comes and goes at once and keeps its place from one
// panel to the next: a panel sliding out beside the next would squeeze the stage while it did.
import { AnimatePresence, motion, type Transition } from 'motion/react'
import { createContext, type ReactNode, useContext, useEffect, useState } from 'react'

import { XIcon } from '@/components/ui/icons.tsx'
import { useMessages } from '@/lib/i18n/client.tsx'

import { type Flyout, setFlyout } from './edit-store.ts'

type Note = { owner: object; text: string } | null

/** Lets the open flyout's content set the small grey note in its title row, as Layers does with its page and frame. */
const FlyoutNote = createContext<(change: (now: Note) => Note) => void>(() => undefined)

/**
 * Shows a note at the end of the open flyout's title row while the caller is mounted. A flyout
 * fading out clears only its own note, never the next one's.
 */
export function useFlyoutNote(text: string | null) {
  const setNote = useContext(FlyoutNote)
  const [owner] = useState(() => ({}))
  useEffect(() => {
    setNote(() => (text ? { owner, text } : null))
    return () => setNote((now) => (now?.owner === owner ? null : now))
  }, [setNote, owner, text])
}

// The open flyout, after the rail it opens from, so Tab reaches it from its button.
export function FlyoutCard({
  flyout,
  title: flyoutTitle,
  flyouts,
  chrome,
  topHeader,
  wideOnly = false,
}: {
  flyout: Flyout | null
  title: (id: Flyout) => string
  flyouts: Partial<Record<Flyout, ReactNode>> | ((id: Flyout) => ReactNode) | undefined
  chrome: Transition
  /** Back and the design's name with its save state, atop the left panel. */
  topHeader?: ReactNode
  /** Shows the card only on a wide screen, as the page draws it before its code runs. */
  wideOnly?: boolean
}) {
  const t = useMessages()
  const [flyoutNote, setNote] = useState<Note>(null)
  const note = flyoutNote?.text ?? null
  const flyoutEmpty = {
    layers: t.editor.layersEmpty,
    assets: t.editor.assetsEmpty,
    brand: t.editor.brandEmpty,
    variants: null,
    pages: null,
    versions: null,
  }
  return (
    <AnimatePresence>
      {flyout && (
        <motion.section
          key="docked"
          id="editor-flyout"
          aria-label={flyoutTitle(flyout)}
          initial={false}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 1, transition: { duration: 0 } }}
          transition={chrome}
          data-testid="flyout"
          className={`${wideOnly ? 'max-lg:hidden' : ''} z-15 flex h-full w-[304px] shrink-0 flex-col gap-0.5 overflow-hidden border-e border-side-edge bg-side px-4 py-3.5 text-text`}
        >
          {topHeader && (
            <>
              <div className="shrink-0">{topHeader}</div>
              <span aria-hidden className="mx-1 mt-2 mb-2.5 h-px shrink-0 bg-line" />
            </>
          )}
          {/* The title at the start and a small grey note at the end: the brand, or the page and frame. */}
          <div className="flex h-9 shrink-0 items-center gap-2 ps-2 pe-1">
            <h2 className="min-w-0 flex-1 truncate text-small font-semibold tracking-tight">{flyoutTitle(flyout)}</h2>
            {note && (
              <span
                data-testid="flyout-note"
                className="min-w-0 max-w-[55%] truncate text-micro font-medium text-muted tabular-nums"
              >
                {note}
              </span>
            )}
            <button
              type="button"
              aria-label={t.editor.closePanel}
              onClick={() => setFlyout(null)}
              className="studio-ghost grid size-9 shrink-0 cursor-pointer place-items-center rounded-[0.625rem] text-muted [@media(hover:none)]:size-[44px]"
            >
              <XIcon size={14} aria-hidden />
            </button>
          </div>
          <FlyoutNote.Provider value={setNote}>
            {(typeof flyouts === 'function' ? flyouts(flyout) : flyouts?.[flyout]) ?? (
              <p className="px-4.5 pb-4 text-small text-muted">{flyoutEmpty[flyout]}</p>
            )}
          </FlyoutNote.Provider>
        </motion.section>
      )}
    </AnimatePresence>
  )
}
