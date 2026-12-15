// The routes of a brand's kit: reading it, saving it whole, filling it from the brand's website, and scanning the
// brand's website and reading how the scan goes.
import { Hono } from 'hono'
import type { PgBoss } from 'pg-boss'

import { getBrandKit, type SafeFetchSettings, saveBrandKit } from '@dazbee/ai'
import type { Db } from '@dazbee/db'
import {
  BrandFromWebsite,
  type BrandScanRefusal,
  type BrandScanRefused,
  SaveBrandKit,
  StartBrandScan,
} from '@dazbee/schema'
import type { Storage } from '@dazbee/storage'

import { requestLimit } from '../admin/waiting-list.ts'
import { body, type Env, error, requireWriter } from '../http.ts'
import { scanStatus, startBrandScan } from './brand-scan.ts'
import { brandFromWebsite, ReadingWebsitesBusy, readingWebsitesBusy } from './from-website.ts'

/** What each refusal to start a scan answers. */
const SCAN_REFUSED: Record<BrandScanRefusal, [string, 400 | 403 | 409 | 429 | 503]> = {
  off: ['Website scans are off here', 503],
  'no-website': ['Give the brand’s website, such as example.com', 400],
  'brand-limit': ['This brand was scanned today; scan it again tomorrow', 429],
  'workspace-limit': ['This workspace scanned as many brands as it may today; scan again tomorrow', 429],
  'not-allowed': ['Only an Owner, Admin or Editor can use AI', 403],
  'used-up': ['This month’s AI is used up', 409],
  stopped: ['AI is paused for today. Try again tomorrow', 503],
}

export function brandKitRoutes({
  db,
  storage,
  outsideFetch,
  websitesPerHour,
  scans,
}: {
  db: Db
  storage: Storage
  /** How the safe fetch reaches outside sites. */
  outsideFetch: SafeFetchSettings
  /** The websites a member may read into kits in an hour, themselves and their agents together. */
  websitesPerHour: number
  /** Where scans' AI jobs are sent, and whether scanning is on. */
  scans: { boss: PgBoss | null; queue: string; on: boolean }
}): Hono<Env> {
  const app = new Hono<Env>()
  const websites = requestLimit({ perWindow: websitesPerHour })
  // The members reading a website now, each one at a time.
  const readingMembers = new Set<string>()

  // Brand kits (#53): the colours, fonts and text styles designs bind to, the logo and the tone of voice.
  app.get('/brands/:brandId/kit', async (c) => {
    const { workspaceId } = c.var.membership
    return c.json(await getBrandKit(db, workspaceId, c.var.brand.id))
  })

  app.put('/brands/:brandId/kit', requireWriter, async (c) => {
    const { workspaceId } = c.var.membership
    const input = await body(c.req.raw, SaveBrandKit)
    if (input instanceof Response) return input
    const saved = await saveBrandKit(db, workspaceId, c.var.brand.id, input)
    if (saved === 'changed') return c.json(error('This kit changed since you opened it'), 409)
    return c.json(saved)
  })

  // The kit filled from the brand's website, by whoever may save the kit.
  app.post('/brands/:brandId/kit/from-website', requireWriter, async (c) => {
    const { workspaceId } = c.var.membership
    const { userId } = c.var.session
    const input = await body(c.req.raw, BrandFromWebsite)
    if (input instanceof Response) return input
    if (readingMembers.has(userId))
      return c.json(error('This member is already reading a website into a kit; wait for it to finish'), 429)
    // Checked before the read is counted, so a member Dazbee is too busy for keeps it.
    if (readingWebsitesBusy()) throw new ReadingWebsitesBusy()
    if (!websites.take(userId))
      return c.json(
        error(`This member has read as many websites as they may in an hour (${websitesPerHour}); try again later`),
        429,
      )
    readingMembers.add(userId)
    try {
      return c.json(await brandFromWebsite(db, storage, outsideFetch, workspaceId, c.var.brand.id, input))
    } finally {
      readingMembers.delete(userId)
    }
  })

  // The brand's latest scan, stage by stage, and when the next may start.
  app.get('/brands/:brandId/scan', async (c) => {
    const { workspaceId } = c.var.membership
    return c.json(await scanStatus(db, workspaceId, c.var.brand.id, scans.on && scans.boss !== null))
  })

  // A scan of the brand's website, saving the website given first; 201 with its status, or why it wasn't started.
  app.post('/brands/:brandId/scan', requireWriter, async (c) => {
    const input = await body(c.req.raw, StartBrandScan, { optional: true })
    if (input instanceof Response) return input
    const starter = { workspace: c.var.membership.workspaceId, brand: c.var.brand, member: c.var.session.userId }
    const started = await startBrandScan({ db, ...scans }, starter, input.website)
    if (started.ok) return c.json(started.status, 201)
    const [message, status] = SCAN_REFUSED[started.refusal]
    return c.json(
      { ...error(message), refusal: started.refusal, nextAt: started.nextAt } satisfies BrandScanRefused,
      status,
    )
  })

  return app
}
