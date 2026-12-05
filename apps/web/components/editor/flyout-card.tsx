'use client'

// The open flyout's card, beside the stage on a tablet or desktop and above the tab bar on a phone: its title,
// the small grey note its content sets, Close, and what it shows.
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

import { EmptyState } from '@/components/ui/empty-state.tsx'
import { XIcon } from '@/components/ui/icons.tsx'
import { cn } from '@/lib/cn.ts'
import { useMessages } from '@/lib/i18n/client.tsx'

import { type Flyout, setFlyout, setFlyoutEnd } from './edit-store.ts'
import { UNDER_TOOL_TRAY } from './styles.ts'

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
  /** Docked Studio header (Back, DesignName, SaveStatus, History) shown at the top of the left panel on desktop. */
  topHeader?: ReactNode
}) {
  const t = useMessages()
  const [flyoutNote, setNote] = useState<Note>(null)
  const note = flyoutNote?.text ?? null
  const flyoutEmpty = {
    layers: t.editor.layersEmpty,
    assets: t.editor.assetsEmpty,
    brand: t.editor.brandEmpty,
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

  return (
    <AnimatePresence>
      {flyout && (
        <motion.section
          ref={flyoutEl}
          key={flyout}
          id="editor-flyout"
          aria-label={flyoutTitle(flyout)}
          initial={{ opacity: 0, x: rtl ? 10 : -10 }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, x: rtl ? 10 : -10 }}
          transition={chrome}
          data-testid="flyout"
          className={cn(
            phone
              ? 'absolute inset-x-3 start-3 top-auto bottom-(--above-tab-bar) z-10 flex max-h-[calc(100%-var(--above-tab-bar)-5.5rem)] w-auto flex-col overflow-hidden rounded-[16px] surface-frost'
              : 'z-15 flex h-full w-[244px] shrink-0 flex-col overflow-hidden border-e border-side-edge bg-side text-text',
            UNDER_TOOL_TRAY,
          )}
        >
          {!phone && topHeader && (
            <>
              <div className="shrink-0 px-[8px] pt-[12px] pb-[8px]">{topHeader}</div>
              <div className="mx-[10px] h-px shrink-0 bg-line" />
            </>
          )}
          {/* The title at the start and a small grey note at the end: the brand, or the page and frame. */}
          <div className="flex h-[40px] shrink-0 items-center gap-2 ps-[14px] pe-[8px]">
            <h2
              className={cn(
                'min-w-0 flex-1 truncate font-display text-[14px] font-semibold tracking-tight',
                flyout === 'ai' && 'text-accent-text',
              )}
            >
              {flyoutTitle(flyout)}
            </h2>
            {(note ?? (flyout === 'assets' || flyout === 'brand' ? brandName : null)) && (
              <span
                data-testid="flyout-note"
                className="min-w-0 max-w-[55%] truncate font-mono text-[10.5px] font-medium text-muted"
              >
                {note ?? brandName}
              </span>
            )}
            <button
              type="button"
              aria-label={t.editor.closePanel}
              onClick={() => setFlyout(null)}
              className="studio-ghost grid size-[30px] shrink-0 cursor-pointer place-items-center rounded-[8px] text-muted max-sm:size-[44px] [@media(hover:none)]:size-[44px]"
            >
              <XIcon size={14} aria-hidden />
            </button>
          </div>
          <FlyoutNote.Provider value={setNote}>
            {flyouts?.[flyout] ??
              (flyout === 'ai' ? (
                <EmptyState pose="build" tight {...t.editor.aiEmpty} />
              ) : (
                <p className="px-[18px] pb-4 text-small text-muted">{flyoutEmpty[flyout]}</p>
              ))}
          </FlyoutNote.Provider>
        </motion.section>
      )}
    </AnimatePresence>
  )
}
