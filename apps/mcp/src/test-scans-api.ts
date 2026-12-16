// A stand-in for the API's brand scan routes, for tests: a brand is scanned once a day unless its scan failed,
// brand-winter has a website saved and brand-summer none, and a test moves a scan on as the worker would. It notes
// the scans it is asked to start.
import { Hono } from 'hono'

import { type AgentMe, type BrandScanStatus, StartBrandScan } from '@dazbee/schema'

/** The stand-in's routes, and what they were sent. */
export interface TestScans {
  /** The routes, mounted on the fake API below its access, workspace and brand checks. */
  app: Hono<{ Variables: { agent: AgentMe } }>
  /** The scans started, each its brand and the body sent, in order. */
  started: ({ brandId: string } & StartBrandScan)[]
  /** Each brand's latest scan, which a test sets as the worker moves it on. */
  latest: Map<string, BrandScanStatus>
}

/** When the stand-in says the next scan may start. */
export const TEST_NEXT_SCAN_AT = '2026-11-23T18:30:00.000Z'

/** A scan the stand-in started at 10:00 on 22 November, waiting to run. */
export const TEST_WAITING_SCAN: BrandScanStatus = {
  state: 'waiting',
  job: 'job-scan',
  stages: [
    { stage: 'site', state: 'waiting' },
    { stage: 'core', state: 'waiting' },
  ],
  failure: null,
  createdAt: '2026-11-22T10:00:00.000Z',
  endedAt: null,
  nextAt: TEST_NEXT_SCAN_AT,
  progress: null,
}

/** A brand's status before its first scan. */
const NO_SCAN: BrandScanStatus = {
  state: 'none',
  job: null,
  stages: [],
  failure: null,
  createdAt: null,
  endedAt: null,
  nextAt: null,
  progress: null,
}

/** The stand-in's routes. */
export function testScans(): TestScans {
  const app = new Hono<{ Variables: { agent: AgentMe } }>()
  const scans: TestScans = { app, started: [], latest: new Map() }

  app.post('/workspaces/:workspaceId/brands/:brandId/scan', async (c) => {
    if (!c.var.agent.writes) return c.json({ error: 'Only an Owner, Admin or Editor can do this' }, 403)
    const input = StartBrandScan.safeParse(await c.req.json())
    if (!input.success) return c.json({ error: 'website: give a link of at most 2048 characters' }, 400)
    const brandId = c.req.param('brandId')
    const latest = scans.latest.get(brandId)
    if (latest && latest.state !== 'failed') {
      const error = 'This brand was scanned today; scan it again tomorrow'
      return c.json({ error, refusal: 'brand-limit', nextAt: TEST_NEXT_SCAN_AT }, 429)
    }
    if (input.data.website === undefined && brandId !== 'brand-winter') {
      const error = 'Give the brand’s website, such as example.com'
      return c.json({ error, refusal: 'no-website', nextAt: null }, 400)
    }
    scans.started.push({ brandId, ...input.data })
    scans.latest.set(brandId, TEST_WAITING_SCAN)
    return c.json(TEST_WAITING_SCAN, 201)
  })

  app.get('/workspaces/:workspaceId/brands/:brandId/scan', (c) =>
    c.json(scans.latest.get(c.req.param('brandId')) ?? NO_SCAN),
  )

  return scans
}
