// Stock photo search (Pixabay) and save-to-library routes against Postgres, S3, and stand-in Pixabay/sites.
import { afterAll, describe, expect, it } from 'vitest'

import { PUBLIC_ADDRESS, testSites } from '@dazbee/ai/test-sites'
import { AssetSummary, StockResults } from '@dazbee/schema'

import { createApp } from '../app.ts'
import { sessionOfRequest } from '../sign-in/session.ts'
import { authorization, brand, db, run, sessionSecret, storage, syncSecret, workspace } from '../test-api.ts'
import { png, sha256 } from '../test-files.ts'
import { pixabay, pixabayFromEnv } from './pixabay.ts'
import { STOCK_SEARCHES_PER_MINUTE } from './routes.ts'
import { TEST_PIXABAY_URL, testPixabay } from './test-pixabay.ts'

const KEY = 'test-pixabay-key-0123456789'
const LONG_TAGS =
  'skateboard, skater, teen, style, sports, young, active, skateboarding, entertainment, urban, board, youth, skateboard, teen'
const sites = await testSites()
sites.resolveTo('pixabay.com', [PUBLIC_ADDRESS])

afterAll(async () => {
  await sites.close()
})

function stockApp({ perMinute = 100, stock = true } = {}) {
  const library = testPixabay()
  const clock = { now: Date.UTC(2026, 10, 22) }
  const app = createApp({
    db,
    storage,
    sessionOf: sessionOfRequest({ db, secret: sessionSecret, dev: false }),
    syncSecret,
    build: 'test-build',
    outsideFetch: sites.settings,
    stock: stock
      ? pixabay({ key: KEY, fetch: library.fetch, now: () => clock.now, perMinute, url: TEST_PIXABAY_URL })
      : null,
  })
  const search = async (params: Record<string, string>, as = 'a') => {
    const response = await app.request(`/workspaces/${workspace.id}/stock/photos?${new URLSearchParams(params)}`, {
      headers: authorization(as),
    })
    return { status: response.status, json: (await response.json()) as unknown }
  }
  const add = async (id: unknown, as = 'a') => {
    const response = await app.request(`/workspaces/${workspace.id}/brands/${brand.id}/assets/from-stock`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...authorization(as) },
      body: JSON.stringify({ id }),
    })
    return { status: response.status, json: (await response.json()) as unknown }
  }
  return { library, clock, search, add }
}

function serveDownload(link: string, bytes: Uint8Array) {
  const url = new URL(link)
  sites.serve(url.hostname, url.pathname, (_request, response) =>
    response.writeHead(200, { 'content-type': 'image/png' }).end(bytes),
  )
}

describe('stock photo routes', { timeout: 30_000 }, () => {
  it('searches Pixabay, deduplicates tags, caches for 24h, and coalesces concurrent identical queries', async () => {
    const { library, clock, search } = stockApp()
    library.add({ id: 101, tags: LONG_TAGS, user: 'Anna_K', imageWidth: 6000, imageHeight: 4000 })
    const found = await search({ q: 'skateboard', orientation: 'landscape', colour: 'red' })
    expect(found.status).toBe(200)
    const parsed = StockResults.parse(found.json)
    expect(parsed.source).toBe('Pixabay')
    expect(parsed.photos[0]).toMatchObject({ id: 101, width: 1280, height: 853, photographer: 'Anna_K' })
    expect(parsed.photos[0]?.tags).toHaveLength(10)

    // 24h cache & concurrent dedup
    const [a, b] = await Promise.all([search({ q: 'Skateboard' }), search({ q: 'skateboard' })])
    expect([a.status, b.status]).toEqual([200, 200])
    clock.now += 24 * 60 * 60 * 1000 - 1
    await search({ q: 'skateboard' })
    expect(library.requests).toHaveLength(2)
    clock.now += 1
    await search({ q: 'skateboard' })
    expect(library.requests).toHaveLength(3)
  })

  it('enforces global & per-member rate limits, Pixabay 429 cooldown, 502 without key leak, 400/403/503 guards', async () => {
    const { library, clock, search } = stockApp({ perMinute: 2 })
    const burst = await Promise.all([search({ q: 'one' }), search({ q: 'two' }), search({ q: 'three' })])
    expect(burst.map((r) => r.status).sort()).toEqual([200, 200, 429])
    clock.now += 60_000
    library.answerNext(() => new Response('Too many requests', { status: 429, headers: { 'x-ratelimit-reset': '30' } }))
    expect((await search({ q: 'busy' })).status).toBe(429)
    clock.now += 30_000

    // Upstream failure returns 502, never leaks API key, and does not cache
    library.answerNext(() => new Response(`[ERROR 400] key ${KEY} invalid`, { status: 400 }))
    const failed = await search({ q: 'shoe' })
    expect(failed.status).toBe(502)
    expect(JSON.stringify(failed.json)).not.toContain(KEY)
    clock.now += 60_000
    expect((await search({ q: 'shoe' })).status).toBe(200)

    // Validation, Reviewer 403, per-member cap, and disabled 503
    expect((await search({ q: ' ' })).status).toBe(400)
    expect((await search({ q: 'shoe', colour: 'mauve' })).status).toBe(400)
    expect((await search({ q: 'shoe' }, 'r')).status).toBe(403)
    const limited = stockApp()
    for (let i = 0; i < STOCK_SEARCHES_PER_MINUTE; i++) expect((await limited.search({ q: 'shoe' })).status).toBe(200)
    expect((await limited.search({ q: 'shoe' })).status).toBe(429)
    expect((await limited.search({ q: 'shoe' }, 'editor')).status).toBe(200)

    const off = stockApp({ stock: false })
    expect((await off.search({ q: 'shoe' })).status).toBe(503)
    expect((await off.add(101)).status).toBe(503)
  })

  it('saves stock photos into brand assets (cached or by id), refreshes lapsed links, and guards bad ids/Reviewers', async () => {
    const { library, search, add } = stockApp()
    const photo = library.add({ id: 301, tags: 'yellow flowers, spring', user: 'Hans-Peter' })
    const bytes = png(12, 8, `${run}-stock-301`)
    serveDownload(photo.largeImageURL, bytes)
    await search({ q: 'flowers' })
    const added = await add(301)
    expect(added.status).toBe(201)
    expect(AssetSummary.parse(added.json)).toMatchObject({
      brandId: brand.id,
      sha256: sha256(bytes),
      tags: ['stock', 'pixabay', 'hans-peter'],
    })

    // Lapsed link refreshes via id lookup; persistent broken link returns 502; missing id returns 400
    library.add({ id: 304, tags: 'lapsed', largeImageURL: 'https://pixabay.com/get/old_1280.png' })
    await search({ q: 'lapsed' })
    const fresh = library.add({ id: 304, tags: 'lapsed', largeImageURL: 'https://pixabay.com/get/new304_1280.png' })
    serveDownload(fresh.largeImageURL, png(6, 6, `${run}-stock-304`))
    expect((await add(304)).status).toBe(201)

    library.add({ id: 303, tags: 'broken', largeImageURL: 'https://pixabay.com/get/missing_1280.png' })
    expect((await add(303)).status).toBe(502)
    expect((await add(999_999)).status).toBe(400)
    expect((await add(305, 'r')).status).toBe(403)
    expect((await add('305')).status).toBe(400)

    expect(pixabayFromEnv({})).toBeNull()
    expect(pixabayFromEnv({ PIXABAY_API_KEY: '  ' })).toBeNull()
    expect(pixabayFromEnv({ PIXABAY_API_KEY: KEY })).not.toBeNull()
  })
})
