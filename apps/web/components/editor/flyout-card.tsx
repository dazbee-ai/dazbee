'use client'

// The open flyout's card, the left panel beside the stage on a tablet or desktop and a card above the tab bar on a
// phone: on desktop Back and the design's name atop it, then its title, the small grey note its content sets, Close,
// and what it shows.
import { AnimatePresence, motion, type Transition } from 'motion/react'
import {
  createContext,
  type ReactNode,
  type RefObject,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'

import { XIcon } from '@/components/ui/icons.tsx'
import { cn } from '@/lib/cn.ts'
import { useMessages } from '@/lib/i18n/client.tsx'

import { type Flyout, setFlyout, setFlyoutEnd } from './edit-store.ts'
import { UNDER_TOOL_TRAY } from './styles.ts'

type Note = { owner: object; text: string } | null

/** The panels laid out wider on a tablet or desktop, for their tabs and tiles. */
const WIDE_PANELS: readonly Flyout[] = ['assets', 'brand']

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

// The open flyout, after the dock it opens from, so Tab reaches it from its button; on a phone,
// after the tab bar.
export function FlyoutCard({
  flyout,
  title: flyoutTitle,
  brandName,
  flyouts,
  chrome,
  phone,
  rtl,
  stage,
  topHeader,
}: {
  flyout: Flyout | null
  title: (id: Flyout) => string
  brandName: string
  flyouts: Partial<Record<Flyout, ReactNode>> | undefined
  chrome: Transition
  phone: boolean
  rtl: boolean
  stage: RefObject<HTMLElement | null>
  /** Back and the design's name with its save state, atop the left panel on a tablet or desktop. */
  topHeader?: ReactNode
}) {
  const t = useMessages()
  const [flyoutNote, setNote] = useState<Note>(null)
  const note = flyoutNote?.text ?? null
  const flyoutEmpty = {
    layers: t.editor.layersEmpty,
    assets: t.editor.assetsEmpty,
    brand: t.editor.brandEmpty,
    pages: null,
    versions: null,
  }
  const flyoutEl = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    const el = flyoutEl.current
    // On desktop the left panel is docked beside the stage in flex layout, so it never overlaps the canvas.
    if (!flyout || !phone || !el || !stage.current) {
      setFlyoutEnd(null)
      return
    }
    const measure = () => {
      const area = stage.current
      if (!area) return
      setFlyoutEnd(
        Math.round(
          rtl ? area.offsetLeft + area.offsetWidth - el.offsetLeft : el.offsetLeft + el.offsetWidth - area.offsetLeft,
        ),
      )
    }
    measure()
    const watch = new ResizeObserver(measure)
    watch.observe(el)
    return () => {
      watch.disconnect()
      setFlyoutEnd(null)
    }
  }, [flyout, phone, rtl])

  // On a tablet or desktop the panel sits beside the stage, so it comes and goes at once and keeps its place from one
  // panel to the next: a panel sliding out beside the next would squeeze the stage while it did.
  const slides = phone
  return (
    <AnimatePresence>
      {flyout && (
        <motion.section
          ref={flyoutEl}
          key={slides ? flyout : 'docked'}
          id="editor-flyout"
          aria-label={flyoutTitle(flyout)}
          initial={slides ? { opacity: 0, x: rtl ? 10 : -10 } : false}
          animate={{ opacity: 1, x: 0 }}
          exit={slides ? { opacity: 0, x: rtl ? 10 : -10 } : { opacity: 1, transition: { duration: 0 } }}
          transition={chrome}
          data-testid="flyout"
          className={cn(
            phone
              ? 'absolute inset-x-3 start-3 top-auto bottom-(--above-tab-bar) z-10 flex max-h-[calc(100%-var(--above-tab-bar)-5.5rem)] w-auto flex-col overflow-hidden rounded-[1rem] surface-frost'
              : cn(
                  'z-15 flex h-full shrink-0 flex-col gap-0.5 overflow-hidden border-e border-side-edge bg-side px-2.5 py-3.5 text-text',
                  WIDE_PANELS.includes(flyout) ? 'w-85' : 'w-65',
                ),
            UNDER_TOOL_TRAY,
          )}
        >
          {!phone && topHeader && (
            <>
              <div className="shrink-0">{topHeader}</div>
              <span aria-hidden className="mx-1 mt-2 mb-2.5 h-px shrink-0 bg-line" />
            </>
          )}
          {/* The title at the start and a small grey note at the end: the brand, or the page and frame. */}
          <div className={cn('flex h-9 shrink-0 items-center gap-2 pe-1', phone ? 'ms-1.5 mt-2 ps-2' : 'ps-2')}>
            <h2 className="min-w-0 flex-1 truncate font-display text-[0.9375rem] font-semibold tracking-tight">
              {flyoutTitle(flyout)}
            </h2>
            {(note ?? (flyout === 'assets' || flyout === 'brand' ? brandName : null)) && (
              <span
                data-testid="flyout-note"
                className="min-w-0 max-w-[55%] truncate font-mono text-[0.65625rem] font-medium text-muted"
              >
                {note ?? brandName}
              </span>
            )}
            <button
              type="button"
              aria-label={t.editor.closePanel}
              onClick={() => setFlyout(null)}
              className="studio-ghost grid size-9 shrink-0 cursor-pointer place-items-center rounded-[0.625rem] text-muted max-sm:size-[44px] [@media(hover:none)]:size-[44px]"
            >
              <XIcon size={14} aria-hidden />
            </button>
          </div>
          <FlyoutNote.Provider value={setNote}>
            {flyouts?.[flyout] ?? <p className="px-4.5 pb-4 text-small text-muted">{flyoutEmpty[flyout]}</p>}
          </FlyoutNote.Provider>
        </motion.section>
      )}
    </AnimatePresence>
  )
}
