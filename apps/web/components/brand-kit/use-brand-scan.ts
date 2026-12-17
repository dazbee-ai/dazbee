'use client'

// The brand's scan as the Brand kit page shows it: its latest scan, stage by stage, and what its scans learned (the
// website, the site's fonts Dazbee doesn't have, the accounts and the past ads). While a scan runs it is asked again
// every few seconds, and each time a stage finishes what it learned and the kit are fetched again, so their fields fill
// in as the scan goes. Starting a scan, saving the website first when one is given, show at once and is sent; a
// refusal says why and when the next scan may start.
import { useCallback, useEffect, useRef, useState } from 'react'

import {
  AccountCorrected,
  type BrandAccountKind,
  BrandScanRefused,
  BrandScanStatus,
  BrandScanView,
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
  view: BrandScanView
  /** Why the last start was refused, in a sentence, with when the next scan may start; null when it wasn't. */
  refused: ScanRefusal | null
  /** Whether a start is on its way. */
  starting: boolean
  /** Starts a scan of the brand's website, saving `website` as it first when given. */
  scan: (website?: string) => Promise<void>
  /** Removes a past ad, or puts it back; the reason when it couldn't. */
  removePastAd: (id: string, removed: boolean) => Promise<string | null>
  /** Stores a correction of an account (null: the brand has none) and starts a Refresh; the reason when it couldn't. */
  correctAccount: (kind: BrandAccountKind, link: string | null) => Promise<string | null>
}

/** How often a running scan is asked how it goes. */
const POLL_MS = 2_000

/** When what the scans learned and the kit are read again after a scan ends, besides at once. */
const END_RELOADS_MS = [1_500, 5_000]

/** Whether a scan is still to end. */
const going = (status: BrandScanStatus) => status.state === 'waiting' || status.state === 'running'

/** How many of the scan's stages are done. */
const doneStages = (status: BrandScanStatus) => status.stages.filter((s) => s.state === 'done').length

export function useBrandScan(
  workspaceId: string,
  brandId: string,
  first: { status: BrandScanStatus; view: BrandScanView },
): BrandScan {
  const [status, setStatus] = useState(first.status)
  const [view, setView] = useState(first.view)
  const [refused, setRefused] = useState<ScanRefusal | null>(null)
  const [starting, setStarting] = useState(false)
  // The status last shown, to tell when a stage has finished since.
  const shown = useRef(first.status)

  const path = useCallback(
    (...segments: string[]) => brandPath(workspaceId, brandId, 'kit', ...segments),
    [workspaceId, brandId],
  )

  const loadView = useCallback(async () => {
    const response = await fetch(path('scanned')).catch(() => null)
    if (!response?.ok) return
    const read = BrandScanView.safeParse(await response.json().catch(() => null))
    if (read.success) setView(read.data)
  }, [path])

  /** Shows `next`, and fetches what the scans learned and the kit again when a stage finished or the scan ended since. */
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

  return { status, view, refused, starting, scan, removePastAd, correctAccount }
}
