'use client'

// A design while it opens: grey stand-ins for its frames on the canvas, as many as it showed when it was last open on
// this device, each under its name and size, and for the Layers rows, under a dark pill naming the design; and the
// drawing and words of a design that can't be opened, or that the sync server stopped while it was open.
import Link from 'next/link'
import { useParams } from 'next/navigation'
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'

import type { Editor } from '@dazbee/editor'

import { buttonStyles } from '@/components/ui/button.tsx'
import { EmptyState } from '@/components/ui/empty-state.tsx'
import { CircleNotchIcon } from '@/components/ui/icons.tsx'
import { Skeleton } from '@/components/ui/skeleton.tsx'
import { brandPath } from '@/lib/brand-routes.ts'
import { framesOfPage, keepOpeningFrames, openingFrames, placeFrames } from '@/lib/editor/opening-frames.ts'
import { useValue, type ValueStore } from '@/lib/editor/value-store.ts'
import { useMessages } from '@/lib/i18n/client.tsx'
import { format, type Messages } from '@/lib/i18n/index.ts'

import { FAILURE_LOOK, failureOf, OFFLINE_GRACE_MS, type OpenFailure } from './design-opening.ts'
import { SizeText } from './size-text.tsx'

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

/**
 * Over the stage while the design opens: grey stand-ins on the dotted canvas for the frames the design showed
 * when it was last open here, each under its name and size and with two grey lines where its words go, and the dark
 * pill naming the design at the top; gone once the design is ready, or when it fails, for its failure to show.
 */
export function OpeningSkeleton({
  status,
  ready = false,
  name,
}: {
  status: ValueStore<string>
  ready?: boolean
  /** The design's name, once the page knows it. */
  name?: string
}) {
  // The design open, from the address.
  const { designId } = useParams<{ designId: string }>()
  if (ready) return null
  return <Watched status={status} name={name} designId={designId} />
}

function Watched({
  status,
  name,
  designId,
}: {
  status: ValueStore<string>
  name: string | undefined
  designId: string
}) {
  if (useOpenFailure(status)) return null
  return <Shown name={name} designId={designId} />
}

function Shown({ name, designId }: { name: string | undefined; designId: string }) {
  const words = useMessages().editor.notices.opening
  const storage = useStorageAfterHydration()
  const { ratio, placed } = useMemo(() => placeFrames(openingFrames(designId, storage)), [designId, storage])
  return (
    <div data-testid="opening" className="pointer-events-none absolute inset-0 z-[5] overflow-hidden">
      {/* The room under the islands, over the dock and clear of the edit panel's place, the stand-ins fitted inside it. */}
      <div
        aria-hidden
        className="absolute inset-x-[6%] top-24 bottom-28 grid place-items-center xl:end-84"
        style={{ containerType: 'size' }}
      >
        <div className="relative" style={{ aspectRatio: ratio, width: `min(100cqw, calc(100cqh * ${ratio}))` }}>
          {placed.map((frame, i) => (
            <span
              key={i}
              data-testid="opening-frame"
              className="studio-shim absolute block bg-surface"
              style={{
                left: `${frame.left * 100}%`,
                top: `${frame.top * 100}%`,
                width: `${frame.across * 100}%`,
                height: `${frame.down * 100}%`,
              }}
            >
              {frame.name && (
                <span className="absolute start-0 bottom-full flex max-w-full items-baseline gap-1.5 pb-1.5 text-caption leading-none whitespace-nowrap text-subtle">
                  <span className="min-w-0 truncate font-medium text-muted">{frame.name}</span>
                  <SizeText size={frame} short className="font-mono text-micro tabular-nums" />
                </span>
              )}
              <span className="absolute start-[7%] top-[6%] h-[9%] max-h-8 w-[55%] rounded-sm bg-bg/70" />
              <span className="absolute start-[7%] top-[18%] h-[3.5%] max-h-3 w-[35%] rounded-sm bg-bg/70" />
            </span>
          ))}
        </div>
      </div>
      <p
        role="status"
        className="absolute start-1/2 top-5.5 flex h-9.5 -translate-x-1/2 items-center gap-2.5 rounded-full bg-text px-4 font-sans text-[0.8125rem] whitespace-nowrap text-bg rtl:translate-x-1/2"
      >
        <CircleNotchIcon size={14} aria-hidden className="animate-spin motion-reduce:animate-none" />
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
