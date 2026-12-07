'use client'

// A design while it opens: grey stand-ins for its frames on the canvas, as many as it showed when it was last open on
// this device, each under its name and size, and for the Layers rows; and the
// drawing and words of a design that can't be opened, or that the sync server stopped while it was open.
import Link from 'next/link'
import { useParams } from 'next/navigation'
import { type CSSProperties, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'

import type { Editor } from '@dazbee/editor'

import { buttonStyles } from '@/components/ui/button.tsx'
import { EmptyState } from '@/components/ui/empty-state.tsx'
import { Skeleton } from '@/components/ui/skeleton.tsx'
import { brandPath } from '@/lib/brand-routes.ts'
import {
  fitFrames,
  framesOfPage,
  keepOpeningFrames,
  type OpeningFrame,
  openingFrames,
  placeFrames,
} from '@/lib/editor/opening-frames.ts'
import { useValue, type ValueStore } from '@/lib/editor/value-store.ts'
import { useMessages } from '@/lib/i18n/client.tsx'
import { format, type Messages } from '@/lib/i18n/index.ts'

import { FAILURE_LOOK, failureOf, OFFLINE_GRACE_MS, type OpenFailure } from './design-opening.ts'
import { SizeText } from './size-text.tsx'
import { type ChromeInsets, EDIT_SHEET_WIDTH } from './stage-insets.ts'

/** The widths of the stand-in Layers rows, as the loading mock draws them. */
const ROWS = ['w-[70%]', 'w-[85%]', 'w-[55%]', 'w-[40%]', 'w-[50%]', 'w-[60%]']

/** The title and line each failure shows. */
const failureWords = (t: Messages, failure: OpenFailure): { title: string; line: string } => {
  const notices = t.editor.notices
  const states = t.editor.statusText
  switch (failure) {
    case 'Deleted':
      return { title: notices.opening.outOfReach, line: notices.designDeleted }
    case 'NoAccess':
      return { title: notices.opening.outOfReach, line: notices.noAccess }
    case 'Outdated':
      return { title: states.Outdated ?? failure, line: notices.reloadToUpdate }
    case 'Replaced':
      return { title: states.Replaced ?? failure, line: notices.openElsewhere }
    case 'offline':
      return notices.opening.offline
    case 'error':
      return t.pages.error
  }
}

const subscribeOnline = (changed: () => void) => {
  window.addEventListener('online', changed)
  window.addEventListener('offline', changed)
  return () => {
    window.removeEventListener('online', changed)
    window.removeEventListener('offline', changed)
  }
}

/** Whether the browser has a network, re-rendering the caller when that changes. */
const useOnline = () =>
  useSyncExternalStore(
    subscribeOnline,
    () => navigator.onLine,
    () => true,
  )

/** Why the design is not open, from the editor's status and the network, or null while it opens or is open. */
function useOpenFailure(status: ValueStore<string>) {
  const state = useValue(status)
  const online = useOnline()
  const waiting = state === 'Connecting' && !online
  // Set once a first visit has waited the grace with no network, so a kept copy opening offline never flashes it.
  const [stuckOffline, setStuckOffline] = useState(false)
  useEffect(() => {
    if (!waiting) {
      setStuckOffline(false)
      return
    }
    const timer = setTimeout(() => setStuckOffline(true), OFFLINE_GRACE_MS)
    return () => clearTimeout(timer)
  }, [waiting])
  return failureOf(state, { online, stuckOffline })
}

/** How long the stand-ins take to fade as the drawn design takes their place. */
const HANDOVER_MS = 160

/**
 * Over the stage while the design opens: grey stand-ins on the dotted canvas for the frames the design showed
 * when it was last open here, each under its name and size and with two grey lines where its words go, and words
 * naming the design for screen readers. Once the stage's chrome is measured, the stand-ins sit where the editor's first
 * fit draws the frames. It covers the canvas until the design is ready, then fades; when the design fails it goes at
 * once, for its failure to show.
 */
export function OpeningSkeleton({
  status,
  ready = false,
  name,
  insets = null,
}: {
  status: ValueStore<string>
  ready?: boolean
  /** The design's name, once the page knows it. */
  name?: string
  /** The stage's edges the chrome covers, once measured. */
  insets?: ChromeInsets | null
}) {
  // The design open, from the address.
  const { designId } = useParams<{ designId: string }>()
  // Whether the stand-ins showed before the design was ready, so they fade rather than vanish; done once faded.
  const [shown] = useState(!ready)
  const [done, setDone] = useState(false)
  useEffect(() => {
    if (!ready) return
    const timer = setTimeout(() => setDone(true), HANDOVER_MS)
    return () => clearTimeout(timer)
  }, [ready])
  if (!shown || done) return null
  return <Watched status={status} name={name} designId={designId} insets={insets} leaving={ready} />
}

function Watched({
  status,
  name,
  designId,
  insets,
  leaving,
}: {
  status: ValueStore<string>
  name: string | undefined
  designId: string
  insets: ChromeInsets | null
  leaving: boolean
}) {
  if (useOpenFailure(status)) return null
  return <Shown name={name} designId={designId} insets={insets} leaving={leaving} />
}

function Shown({
  name,
  designId,
  insets,
  leaving,
}: {
  name: string | undefined
  designId: string
  insets: ChromeInsets | null
  leaving: boolean
}) {
  const words = useMessages().editor.notices.opening
  const storage = useStorageAfterHydration()
  const frames = useMemo(() => openingFrames(designId, storage), [designId, storage])
  const { ratio, placed } = useMemo(() => placeFrames(frames), [frames])
  // The stage's size, as the editor's canvas has it, measured before each paint.
  const box = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState<{ width: number; height: number } | null>(null)
  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    const measure = () => {
      const { width, height } = el.getBoundingClientRect()
      setSize((now) => (now?.width === width && now.height === height ? now : { width, height }))
    }
    measure()
    const watch = new ResizeObserver(measure)
    watch.observe(el)
    return () => watch.disconnect()
  }, [])
  // Insets measured before the stage was laid out keep no room for the edit panel on a stage wide enough for it;
  // until they are measured again, the stand-ins keep their place from the stylesheet.
  const fitted = useMemo(() => {
    if (!size || !insets || size.width <= 0) return null
    const panelRoom = Math.max(insets.left, insets.right) > 0
    return panelRoom === size.width >= EDIT_SHEET_WIDTH ? fitFrames(frames, size, insets) : null
  }, [frames, size, insets])
  const standIn = (frame: OpeningFrame, i: number, style: CSSProperties) => (
    <span key={i} data-testid="opening-frame" className="studio-shim absolute block bg-surface" style={style}>
      {frame.name && (
        <span className="absolute start-0 bottom-full flex max-w-full items-baseline gap-1.5 pb-1.5 text-caption leading-none whitespace-nowrap text-subtle">
          <span className="min-w-0 truncate font-medium text-muted">{frame.name}</span>
          <SizeText size={frame} short className="font-mono text-micro tabular-nums" />
        </span>
      )}
      <span className="absolute start-[7%] top-[6%] h-[9%] max-h-8 w-[55%] rounded-sm bg-bg/70" />
      <span className="absolute start-[7%] top-[18%] h-[3.5%] max-h-3 w-[35%] rounded-sm bg-bg/70" />
    </span>
  )
  return (
    <div
      ref={box}
      data-testid="opening"
      className={`@container studio-board-bg pointer-events-none absolute inset-0 z-[5] overflow-hidden transition-opacity duration-150 ease-out motion-reduce:transition-none ${leaving ? 'opacity-0' : 'opacity-100'}`}
    >
      {/* The design as the canvas is laid out: the stage's own pixels once measured, which is always left to right. */}
      {fitted ? (
        <div aria-hidden dir="ltr" className="absolute inset-0">
          {fitted.map((frame, i) =>
            standIn(frame, i, { left: frame.left, top: frame.top, width: frame.across, height: frame.down }),
          )}
        </div>
      ) : (
        // Before that, the room the editor's fit leaves: 48 px in from the islands (3.5rem tall, 12 px clear), the dock
        // (4.5rem and its 2 px border, 12 px clear), the stage's sides, and from 1024 px the edit panel's 328 px place.
        <div
          aria-hidden
          className="absolute start-[48px] end-[48px] top-[calc(3.5rem+60px)] bottom-[calc(4.5rem+62px)] grid place-items-center @min-[1024px]:end-[376px]"
          style={{ containerType: 'size' }}
        >
          <div
            dir="ltr"
            className="relative"
            style={{ aspectRatio: ratio, width: `min(100cqw, calc(100cqh * ${ratio}))` }}
          >
            {placed.map((frame, i) =>
              standIn(frame, i, {
                left: `${frame.left * 100}%`,
                top: `${frame.top * 100}%`,
                width: `${frame.across * 100}%`,
                height: `${frame.down * 100}%`,
              }),
            )}
          </div>
        </div>
      )}
      <p role="status" className="sr-only">
        {name ? format(words.named, { name }) : words.plain}
      </p>
    </div>
  )
}

/**
 * Keeps the frames of the page shown on this device once the design is `ready`, and again as the tab is hidden or
 * left, so the next opening draws them while it waits.
 */
export function useKeepOpeningFrames(editor: Editor | null, ready: boolean, designId: string) {
  useEffect(() => {
    if (!editor || !ready) return
    const keep = () => {
      const storage = localStorageOf()
      if (storage) keepOpeningFrames(designId, framesOfPage(editor.design(), editor.shownPage()), storage)
    }
    const hidden = () => {
      if (document.visibilityState === 'hidden') keep()
    }
    keep()
    document.addEventListener('visibilitychange', hidden)
    window.addEventListener('pagehide', keep)
    return () => {
      keep()
      document.removeEventListener('visibilitychange', hidden)
      window.removeEventListener('pagehide', keep)
    }
  }, [editor, ready, designId])
}

/**
 * The page's storage, as `localStorageOf` gives it; null on the server and while the page hydrates, so the first
 * client render draws what the server drew, the stored stand-ins following straight after.
 */
export function useStorageAfterHydration() {
  return useSyncExternalStore(subscribeNever, localStorageOf, () => null)
}

/** A subscription to a store that never changes. */
function subscribeNever() {
  return () => {}
}

/** The page's storage, or null where the browser refuses it. */
function localStorageOf(): Storage | null {
  try {
    return window.localStorage
  } catch {
    return null
  }
}

/** The Layers panel while the design opens: the empty frame stepper's box, then grey rows. */
export function LayersSkeleton() {
  return (
    <div aria-hidden data-testid="layers-opening" className="flex flex-col gap-2 px-1">
      <span className="mx-1 mt-0.5 mb-2.5 block h-12 rounded-xl border border-line bg-bg" />
      {ROWS.map((width) => (
        <Skeleton key={width} className={`ms-2 h-3.5 ${width}`} />
      ))}
    </div>
  )
}

/**
 * Over the stage while the design can't be opened, or the sync server stopped it: the failure's bee,
 * its words, and its way on.
 */
export function OpenFailureState({
  status,
  workspaceId,
  brandId,
}: {
  status: ValueStore<string>
  workspaceId: string
  brandId: string
}) {
  const t = useMessages()
  const failure = useOpenFailure(status)
  if (!failure) return null
  const { art, then } = FAILURE_LOOK[failure]
  const words = failureWords(t, failure)
  const looks = buttonStyles({ variant: 'primary', size: 'lg' })
  return (
    <div
      data-testid="open-failure"
      className="canvas-dots absolute inset-0 z-[6] grid place-items-center overflow-y-auto"
      role="alert"
    >
      <EmptyState
        art={art}
        title={words.title}
        line={words.line}
        action={
          then === 'back' ? (
            <Link href={brandPath(workspaceId, brandId, 'designs')} className={looks}>
              {t.editor.notices.backToDesigns}
            </Link>
          ) : (
            <button type="button" className={looks} onClick={() => window.location.reload()}>
              {then === 'reload' ? t.editor.notices.reload : t.pages.error.action}
            </button>
          )
        }
      />
    </div>
  )
}
