'use client'

// The brand's looks as the Brand kit page shows them: read again as the page opens, each time its scan moves on and
// each time the tab is shown again; a look switched off or back on, and a design removed or put back, shown at once and
// sent, put back as they were when that fails; and a rebuild, started here or in another tab, waited for until its
// looks are written, which the page then says for a few seconds.
import { useCallback, useEffect, useRef, useState } from 'react'

import { KitLooksView } from '@dazbee/schema'

import { brandPath, readJson } from '@/lib/brand-routes.ts'

/** The brand's looks, and what the page does with them. */
export interface KitLooks {
  view: KitLooksView
  /** Switches a look off, or back on; the reason when it couldn't. */
  setOff: (lookId: string, off: boolean) => Promise<string | null>
  /** Removes a design with its other versions, or puts it back; the reason when it couldn't. */
  remove: (pastAdId: string, removed: boolean) => Promise<string | null>
  /** Whether a rebuild is on its way, until its looks are written or it gives up waiting. */
  rebuilding: boolean
  /** Starts a rebuild of the looks and waits for them; the reason when it couldn't start. */
  rebuild: () => Promise<string | null>
  /** Whether a rebuild's looks were written in the last few seconds. */
  justRebuilt: boolean
}

/** How often a rebuild's looks are read, and for how long, waiting for them. */
const REBUILD_POLL_MS = 3_000
const REBUILD_WAIT_MS = 6 * 60_000

/** How long the page says a rebuild's looks were written. */
const REBUILT_SHOWN_MS = 6_000

/** The reason in an error, as words. */
const reasonOf = (e: unknown) => (e instanceof Error ? e.message : String(e))

export function useKitLooks(
  workspaceId: string,
  brandId: string,
  first: KitLooksView,
  /** Changes each time the brand's scan moves on: a stage finishes, it ends, or another starts. */
  scanMoved: string,
): KitLooks {
  const [view, setView] = useState(first)
  const [started, setStarted] = useState(false)
  const [justRebuilt, setJustRebuilt] = useState(false)
  // Whether the page is still open, so a rebuild's wait stops when it closes.
  const open = useRef(true)
  useEffect(() => {
    open.current = true
    return () => {
      open.current = false
    }
  }, [])
  // Says for a few seconds that a rebuild's looks were written.
  const rebuilt = useCallback(() => {
    setJustRebuilt(true)
    setTimeout(() => {
      if (open.current) setJustRebuilt(false)
    }, REBUILT_SHOWN_MS)
  }, [])

  const path = useCallback(
    (...segments: string[]) => brandPath(workspaceId, brandId, 'kit', ...segments),
    [workspaceId, brandId],
  )

  const read = useCallback(async () => {
    const response = await fetch(path('looks')).catch(() => null)
    const read = KitLooksView.safeParse(response?.ok ? await response.json().catch(() => null) : null)
    return read.success ? read.data : null
  }, [path])

  useEffect(() => {
    let current = true
    const reload = () =>
      void read().then((next) => {
        if (next && current) setView(next)
      })
    reload()
    const shown = () => {
      if (document.visibilityState === 'visible') reload()
    }
    document.addEventListener('visibilitychange', shown)
    return () => {
      current = false
      document.removeEventListener('visibilitychange', shown)
    }
  }, [read, scanMoved])

  // A rebuild another tab started: its looks read until it ends.
  const goingElsewhere = view.rebuild.going && !started
  useEffect(() => {
    if (!goingElsewhere) return
    let current = true
    const timer = setInterval(() => {
      void read().then((next) => {
        if (!next || !current || next.rebuild.going) return
        setView(next)
        rebuilt()
      })
    }, REBUILD_POLL_MS)
    return () => {
      current = false
      clearInterval(timer)
    }
  }, [goingElsewhere, read, rebuilt])

  const setOff = useCallback(
    async (lookId: string, off: boolean) => {
      const turn = (to: boolean) =>
        setView((v) =>
          v.looks
            ? {
                ...v,
                looks: { ...v.looks, off: [...v.looks.off.filter((id) => id !== lookId), ...(to ? [lookId] : [])] },
              }
            : v,
        )
      turn(off)
      try {
        await readJson(
          await fetch(path('looks', lookId), {
            method: 'PUT',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ off }),
          }),
        )
        return null
      } catch (e) {
        turn(!off)
        return reasonOf(e)
      }
    },
    [path],
  )

  const remove = useCallback(
    async (pastAdId: string, removed: boolean) => {
      const mark = (to: boolean, stale?: boolean) =>
        setView((v) => ({
          ...v,
          looks: v.looks && stale !== undefined ? { ...v.looks, stale } : v.looks,
          designs: v.designs.map((design) => (design.id === pastAdId ? { ...design, removed: to } : design)),
        }))
      const staleBefore = view.looks?.stale
      mark(removed, true)
      try {
        await readJson(
          await fetch(path('past-ads', pastAdId), {
            method: 'PATCH',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ removed }),
          }),
        )
        return null
      } catch (e) {
        mark(!removed, staleBefore)
        return reasonOf(e)
      }
    },
    [path, view.looks?.stale],
  )

  const rebuild = useCallback(async () => {
    const before = view.looks?.builtAt
    try {
      await readJson(await fetch(path('rebuild'), { method: 'POST' }))
    } catch (e) {
      return reasonOf(e)
    }
    setStarted(true)
    const until = Date.now() + REBUILD_WAIT_MS
    while (open.current && Date.now() < until) {
      await new Promise((resolve) => setTimeout(resolve, REBUILD_POLL_MS))
      const next = await read()
      if (next?.looks && next.looks.builtAt !== before) {
        setView(next)
        rebuilt()
        break
      }
    }
    if (open.current) setStarted(false)
    return null
  }, [path, read, rebuilt, view.looks?.builtAt])

  return { view, setOff, remove, rebuilding: started || view.rebuild.going, rebuild, justRebuilt }
}
