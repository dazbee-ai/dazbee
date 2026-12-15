'use client'

// The brand's scan as the Brand kit page shows it: its latest scan, stage by stage, and what its scans learned (the
// website, the brand profile and the site's fonts Dazbee doesn't have). While a scan runs it is asked again every few
// seconds, and each time a stage finishes the profile and the kit are fetched again, so their fields fill in as the
// scan goes. Starting a scan, saving the website first when one is given, and editing or resetting a profile field
// show at once and are sent; a refusal says why and when the next scan may start.
import { useCallback, useEffect, useRef, useState } from 'react'

import {
  AccountCorrected,
  type BrandAccountKind,
  BrandProfile,
  BrandProfileView,
  BrandScanRefused,
  BrandScanStatus,
  type ProfileFieldName,
  profileWithEdit,
} from '@dazbee/schema'

import { brandPath, readJson, RouteError } from '@/lib/brand-routes.ts'

import { loadKit } from './use-brand-kit.ts'

/** Why a start was refused, in a sentence, and when the next scan may start. */
export interface ScanRefusal {
  error: string
  nextAt: string | null
}

/** The brand's scan, what it learned, and what the page does with them. */
export interface BrandScan {
  status: BrandScanStatus
  view: BrandProfileView
  /** Why the last start was refused, in a sentence, with when the next scan may start; null when it wasn't. */
  refused: ScanRefusal | null
  /** Whether a start is on its way. */
  starting: boolean
  /** Starts a scan of the brand's website, saving `website` as it first when given. */
  scan: (website?: string) => Promise<void>
  /** Stores the person's edit of a field, or drops it with `value` undefined; the reason when it wasn't stored. */
  edit: (field: ProfileFieldName, value: unknown) => Promise<string | null>
  /** Removes a past ad, or puts it back; the reason when it couldn't. */
  removePastAd: (id: string, removed: boolean) => Promise<string | null>
  /** Stores a correction of an account (null: the brand has none) and starts a Refresh; the reason when it couldn't. */
  correctAccount: (kind: BrandAccountKind, link: string | null) => Promise<string | null>
  /** Whether a kit rebuild is on its way, until its style is written or it gives up waiting. */
  rebuilding: boolean
  /** Starts a kit rebuild and waits for its style; the reason when it couldn't start. */
  rebuildKit: () => Promise<string | null>
}

/** How often a kit rebuild's profile is read, and for how long, waiting for its style. */
const REBUILD_POLL_MS = 3_000
const REBUILD_WAIT_MS = 4 * 60_000

/** How often a running scan is asked how it goes. */
const POLL_MS = 2_000

/** When the profile and the kit are read again after a scan ends, besides at once. */
const END_RELOADS_MS = [1_500, 5_000]

/** Whether a scan is still to end. */
const going = (status: BrandScanStatus) => status.state === 'waiting' || status.state === 'running'

/** How many of the scan's stages are done. */
const doneStages = (status: BrandScanStatus) => status.stages.filter((s) => s.state === 'done').length

/** The view with the profile's `field` taken from `from`, every other field kept as the view shows it. */
const withField = (view: BrandProfileView, from: BrandProfile, field: ProfileFieldName): BrandProfileView => ({
  ...view,
  profile: view.profile ? { ...view.profile, [field]: from[field] } : from,
})

export function useBrandScan(
  workspaceId: string,
  brandId: string,
  first: { status: BrandScanStatus; view: BrandProfileView },
): BrandScan {
  const [status, setStatus] = useState(first.status)
  const [view, setView] = useState(first.view)
  const [refused, setRefused] = useState<ScanRefusal | null>(null)
  const [starting, setStarting] = useState(false)
  const [rebuilding, setRebuilding] = useState(false)
  // Whether the page is still open, so a rebuild's wait stops when it closes.
  const open = useRef(true)
  useEffect(() => {
    open.current = true
    return () => {
      open.current = false
    }
  }, [])
  // The status last shown, to tell when a stage has finished since.
  const shown = useRef(first.status)

  const path = useCallback(
    (...segments: string[]) => brandPath(workspaceId, brandId, 'kit', ...segments),
    [workspaceId, brandId],
  )

  const loadView = useCallback(async () => {
    const response = await fetch(path('profile')).catch(() => null)
    if (!response?.ok) return
    const read = BrandProfileView.safeParse(await response.json().catch(() => null))
    if (read.success) setView(read.data)
  }, [path])

  /** Shows `next`, and fetches the profile and the kit again when a stage finished or the scan ended since. */
  const showStatus = useCallback(
    (next: BrandScanStatus) => {
      const before = shown.current
      shown.current = next
      setStatus(next)
      const ended = !going(next) && (going(before) || next.job !== before.job || next.endedAt !== before.endedAt)
      if (ended || (next.job === before.job && doneStages(next) > doneStages(before))) {
        const reload = () => {
          void loadView()
          void loadKit(workspaceId, brandId)
        }
        reload()
        // A scan's last writes can land just as it reads as ended: read again a moment later.
        if (ended) for (const ms of END_RELOADS_MS) setTimeout(reload, ms)
      }
    },
    [loadView, workspaceId, brandId],
  )

  const loadStatus = useCallback(async () => {
    const response = await fetch(path('scan')).catch(() => null)
    if (!response?.ok) return
    const read = BrandScanStatus.safeParse(await response.json().catch(() => null))
    if (read.success) showStatus(read.data)
  }, [path, showStatus])

  // Asked again as the page opens, for a scan that moved on since the page came, then every few seconds while it runs.
  const running = going(status)
  useEffect(() => {
    void loadStatus()
  }, [loadStatus])
  useEffect(() => {
    if (!running) return
    const timer = setInterval(() => void loadStatus(), POLL_MS)
    return () => clearInterval(timer)
  }, [running, loadStatus])

  const scan = useCallback(
    async (website?: string) => {
      setStarting(true)
      setRefused(null)
      try {
        if (website !== undefined) {
          const saved = await readJson<{ website: string }>(
            await fetch(path('website'), {
              method: 'PUT',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ website }),
            }),
          )
          setView((v) => ({ ...v, website: saved.website }))
        }
        const response = await fetch(path('scan'), { method: 'POST' })
        const body: unknown = await response.json().catch(() => null)
        if (response.ok) showStatus(BrandScanStatus.parse(body))
        else {
          const refusal = BrandScanRefused.safeParse(body)
          const error = RouteError.fromBody(response.status, body).message
          setRefused({ error, nextAt: refusal.data?.nextAt ?? null })
          void loadStatus()
        }
      } catch (e) {
        setRefused({ error: e instanceof Error ? e.message : String(e), nextAt: null })
      } finally {
        setStarting(false)
      }
    },
    [path, showStatus, loadStatus],
  )

  const edit = useCallback(
    async (field: ProfileFieldName, value: unknown) => {
      const before = view.profile
      if (!before) return null
      const next = profileWithEdit(before, field, value)
      if (next) setView((v) => withField(v, next, field))
      try {
        const response = await fetch(
          path('profile', field),
          value === undefined
            ? { method: 'DELETE' }
            : { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ value }) },
        )
        const saved = BrandProfile.parse(await readJson(response))
        setView((v) => withField(v, saved, field))
        return null
      } catch (e) {
        // Put back only while the field still shows this edit, so a later edit of it stays.
        setView((v) =>
          v.profile && next && JSON.stringify(v.profile[field]) !== JSON.stringify(next[field])
            ? v
            : withField(v, before, field),
        )
        return e instanceof Error ? e.message : String(e)
      }
    },
    [path, view.profile],
  )

  const removePastAd = useCallback(
    async (id: string, removed: boolean) => {
      try {
        await readJson(
          await fetch(path('past-ads', id), {
            method: 'PATCH',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ removed }),
          }),
        )
        return null
      } catch (e) {
        return e instanceof Error ? e.message : String(e)
      }
    },
    [path],
  )

  const correctAccount = useCallback(
    async (kind: BrandAccountKind, link: string | null) => {
      try {
        const corrected = AccountCorrected.parse(
          await readJson(
            await fetch(path('accounts', kind), {
              method: 'PUT',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ link }),
            }),
          ),
        )
        setView((v) => ({ ...v, accounts: corrected.accounts }))
        if (corrected.scan) showStatus(corrected.scan)
        setRefused(corrected.refused && { error: corrected.refused.error, nextAt: corrected.refused.nextAt })
        return null
      } catch (e) {
        return e instanceof Error ? e.message : String(e)
      }
    },
    [path, showStatus],
  )

  const rebuildKit = useCallback(async () => {
    const before = view.profile?.style?.readAt
    try {
      await readJson(await fetch(path('rebuild'), { method: 'POST' }))
    } catch (e) {
      return e instanceof Error ? e.message : String(e)
    }
    setRebuilding(true)
    const until = Date.now() + REBUILD_WAIT_MS
    while (open.current && Date.now() < until) {
      await new Promise((resolve) => setTimeout(resolve, REBUILD_POLL_MS))
      const response = await fetch(path('profile')).catch(() => null)
      const read = BrandProfileView.safeParse(response?.ok ? await response.json().catch(() => null) : null)
      if (read.success && read.data.profile?.style?.readAt !== before) {
        setView(read.data)
        break
      }
    }
    if (open.current) setRebuilding(false)
    return null
  }, [path, view.profile?.style?.readAt])

  return { status, view, refused, starting, scan, edit, removePastAd, correctAccount, rebuilding, rebuildKit }
}
