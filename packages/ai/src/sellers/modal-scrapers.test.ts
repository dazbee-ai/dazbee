// Consolidated tests for Modal layer-split adapter and Firecrawl/ScrapeCreators scraper adapters.
import { asc, eq } from 'drizzle-orm'
import { FunctionTimeoutError, TimeoutError } from 'modal'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { aiCalls } from '@dazbee/db'
import type { CallInput, LayerSplitResult } from '@dazbee/schema'

import { callAi, CallFailed } from '../call.ts'
import { aiFunctionDef } from '../functions/ai-function.ts'
import { shop, shopItemsOf } from '../functions/shop.ts'
import { siteReadOf } from '../functions/site-scrape.ts'
import { hold } from '../ledger.ts'
import { PUBLIC_ADDRESS, type TestSites, testSites } from '../outside/test-sites.ts'
import { priceUsage } from '../price-list.ts'
import { aiSettingsOf } from '../settings.ts'
import { addFunction, addGrant, addJob, db, memoryFiles, newWorkspace, RUPEE, setJob, TEST_PRESET } from '../test-ai.ts'
import { firecrawlSeller } from './firecrawl.ts'
import { billedSeconds, LAYERING, type ModalFunctionCall, type ModalSdk, modalSellerOn } from './modal.ts'
import { scrapecreatorsSeller } from './scrapecreators.ts'
import { sellerFailure, type SellerRequest, useSeller } from './seller.ts'
import { expectDeclared, fakeFetch, fixture } from './test-fetch.ts'

const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
const RESULT: LayerSplitResult = {
  layers: [
    { png: PNG, width: 1, height: 1 },
    { png: PNG, width: 1, height: 1 },
  ],
  seconds: 17.5,
  cpuCores: 4,
  memoryGib: 32,
}
type Ask = 'wait' | 'hang' | { result: unknown } | { fail: Error }

function fakeModal(asks: Ask[]) {
  const seen = { spawned: [] as unknown[][], fromId: [] as string[], asks: 0, cancelled: [] as string[] }
  let next = 0
  const callOf = (functionCallId: string): ModalFunctionCall => ({
    functionCallId,
    get: async () => {
      seen.asks++
      const ask = asks[Math.min(next++, asks.length - 1)] ?? 'wait'
      if (ask === 'wait') throw new TimeoutError('no result yet')
      if (ask === 'hang') return new Promise(() => undefined)
      if ('fail' in ask) throw ask.fail
      return ask.result
    },
    cancel: async () => void seen.cancelled.push(functionCallId),
  })
  const sdk: ModalSdk = {
    cls: {
      fromName: async (app, name) => {
        expect([app, name]).toEqual([LAYERING.app, LAYERING.cls])
        return {
          instance: async () => ({
            method: (m) => {
              expect(m).toBe(LAYERING.method)
              return {
                spawn: async (args = []) => {
                  seen.spawned.push(args)
                  return callOf(`fc-${seen.spawned.length}`)
                },
              }
            },
          }),
        }
      },
    },
    functionCalls: {
      fromId: async (id) => {
        seen.fromId.push(id)
        return callOf(id)
      },
    },
  }
  return { sdk, seen }
}

let split: string
let sites: TestSites

beforeAll(async () => {
  const made = await addFunction([], {
    kind: 'layer-split',
    model: 'ming-image-0.1-design-layer',
    fixedCharge: aiFunctionDef('layer-split').fixedCharge,
  })
  split = made.fn
  sites = await testSites()
  sites.resolveTo('shop.example', [PUBLIC_ADDRESS])
})
afterAll(() => sites.close())

async function splitJob(attempt = 1) {
  const workspace = newWorkspace()
  await addGrant(workspace, 100n * RUPEE)
  const id = await addJob(workspace, { attempt })
  await db.transaction((tx) => hold(tx, { workspace, job: id, cost: 10n * RUPEE }))
  const files = memoryFiles()
  const picture = await files.save(new Uint8Array([1, 2, 3]), 'image/png')
  return {
    job: { id, workspaceId: workspace },
    files,
    input: { kind: 'layer-split', picture, size: 1024 } as CallInput,
  }
}

const callRows = (job: string) => db.select().from(aiCalls).where(eq(aiCalls.jobId, job)).orderBy(asc(aiCalls.try))

describe('modalSellerOn', () => {
  it('computes billedSeconds across cold, warm, and bare container timings', () => {
    expect(billedSeconds({ ...RESULT, startSeconds: 40, idleSeconds: null, waitSeconds: 5 })).toBe(62.5)
    expect(billedSeconds({ ...RESULT, startSeconds: null, idleSeconds: 2, waitSeconds: 5 })).toBe(19.5)
    expect(billedSeconds(RESULT)).toBe(17.5)
  })

  it('spawns, polls, reads layers & pieces, logs cold/warm usage, and charges fixed split amount', async () => {
    const piece = {
      png: PNG,
      width: 1,
      height: 1,
      x: 3,
      y: 4,
      part: 't1',
      kind: 'text' as const,
      layer: 1,
      turned: { cx: 3.5, cy: 4.5, width: 1, height: 1, angle: -11 },
    }
    const pieces = {
      width: 1024,
      height: 1024,
      items: [piece],
      stuck: ['c1'],
      closeness: { mean: 1, off: 2.7 },
      seconds: 4.1,
    }
    const cold = { ...RESULT, startSeconds: 40, idleSeconds: null, waitSeconds: 5, pieces }
    const { sdk, seen } = fakeModal(['wait', { result: cold }])
    useSeller(modalSellerOn(sdk, { pollMs: 1 }))
    const { job, files, input } = await splitJob()
    const parts = [
      {
        id: 't1',
        kind: 'text' as const,
        shadow: 'none' as const,
        layer: 1,
        box: { left: 100, top: 80, right: 900, bottom: 200 },
      },
    ]
    const output = await callAi(db, {
      job,
      attempt: 1,
      callIndex: 0,
      feature: 'layering',
      function: split,
      preset: TEST_PRESET,
      input: { ...input, parts } as CallInput,
      signal: new AbortController().signal,
      files,
    })
    expect(seen.asks).toBe(2)
    expect(output).toMatchObject({ kind: 'layers', gpuSeconds: 17.5, pieces: { items: [{ part: 't1', x: 3, y: 4 }] } })
    const [row] = await callRows(job.id)
    expect(row).toMatchObject({
      seller: 'modal',
      state: 'done',
      sellerRequestId: 'fc-1',
      usage: { 'gpu-second': 62.5, 'cpu-core-second': 250, 'memory-gib-second': 2000 },
      chargeCost: (await aiSettingsOf(db)).layerSplit1024,
      timing: { startSeconds: 40, workSeconds: 17.5, waitSeconds: 5 },
    })
    expectDeclared('modal', 'layer-split', 'ming-image-0.1-design-layer', row?.usage ?? {})
  })

  it('resumes an earlier attempt by functionCallId without respawning and marks FunctionTimeoutError unknown', async () => {
    const { sdk, seen } = fakeModal(['wait', 'hang', { result: RESULT }])
    useSeller(modalSellerOn(sdk, { pollMs: 1 }))
    const { job, files, input } = await splitJob()
    const stop = new AbortController()
    const first = callAi(db, {
      job,
      attempt: 1,
      callIndex: 0,
      feature: 'layering',
      function: split,
      preset: TEST_PRESET,
      input,
      signal: stop.signal,
      files,
    })
    while (seen.asks < 2) await new Promise((r) => setTimeout(r, 5))
    stop.abort('taken-back')
    await expect(first).rejects.toBe('taken-back')
    await setJob(job.id, { attempt: 2 })
    const out = await callAi(db, {
      job,
      attempt: 2,
      callIndex: 0,
      feature: 'layering',
      function: split,
      preset: TEST_PRESET,
      input,
      signal: new AbortController().signal,
      files,
    })
    expect(out.kind).toBe('layers')
    expect(seen.spawned).toHaveLength(1)
    expect(seen.fromId).toEqual(['fc-1'])

    const timed = fakeModal([{ fail: new FunctionTimeoutError('Function timed out after 480s') }])
    useSeller(modalSellerOn(timed.sdk, { pollMs: 1 }))
    const j2 = await splitJob()
    await expect(
      callAi(db, {
        job: j2.job,
        attempt: 1,
        callIndex: 0,
        feature: 'layering',
        function: split,
        preset: TEST_PRESET,
        input: j2.input,
        signal: new AbortController().signal,
        files: j2.files,
      }),
    ).rejects.toBeInstanceOf(CallFailed)
    expect((await callRows(j2.job.id))[0]).toMatchObject({ state: 'unknown', chargedAt: null })
  })
})

describe('firecrawlSeller & scrapecreatorsSeller', () => {
  const req = (input: CallInput, options: Record<string, unknown>): SellerRequest => ({
    call: { job: 'job', function: 'site-scrape', preset: 'firecrawl-v2', index: 0 },
    model: 'firecrawl-scrape-v2',
    input,
    options,
    signal: new AbortController().signal,
    readPicture: async () => new Uint8Array(),
    references: async () => [],
    keepRequestId: async () => undefined,
  })
  const SHOP_SETTINGS = shop.presets['shopify-firecrawl-v2']?.settings ?? {}
  const SHOP: CallInput = {
    kind: 'scrape',
    target: 'http://shop.example/',
    pages: ['https://shop.example/collections/all', 'https://shop.example/shop'],
  }

  it('scrapes pages via Firecrawl with pricing/retry mapping, and reads Shopify vs Firecrawl shop pages', async () => {
    const { fetch } = fakeFetch([['/v2/scrape', { body: fixture('firecrawl-scrape.json') }]])
    const ans = await firecrawlSeller('test-key', { fetch }).call(
      req({ kind: 'scrape', target: 'https://www.rocketlane.com' }, { formats: ['markdown', 'branding'] }),
    )
    expect(ans.usage).toEqual({ 'seller-credit': 1 })
    expectDeclared('firecrawl', 'scrape', 'firecrawl-scrape-v2', ans.usage)
    expect(ans.output.kind === 'text' && siteReadOf({ kind: 'text', text: '', json: ans.output.json })).toMatchObject({
      brandName: 'Rocketlane',
    })
    expect((await priceUsage(db, 'firecrawl', 'firecrawl-scrape-v2', ans.usage)).realCost).toBe(431_854n)

    const statuses = await Promise.all(
      [402, 429, 408].map((status) =>
        firecrawlSeller('k', { fetch: fakeFetch([['/v2/scrape', { status, body: '{"success":false}' }]]).fetch })
          .call(req({ kind: 'scrape', target: 'https://x.test' }, {}))
          .catch(sellerFailure),
      ),
    )
    expect(statuses).toEqual(['next-seller', 'retry', 'fail'])

    sites.serve('shop.example', '/products.json?limit=50', (_r, res) =>
      res.writeHead(200, { 'content-type': 'application/json' }).end(
        JSON.stringify({
          products: [
            {
              id: 7,
              title: 'Cold Brew',
              handle: 'cb',
              body_html: '',
              images: [],
              variants: [{ id: 70, title: '5 Packs', price: '749.00', available: true, featured_image: null }],
            },
          ],
        }),
      ),
    )
    sites.serve('shop.example', '/meta.json', (_r, res) =>
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ currency: 'INR' })),
    )
    const shopifyAns = await firecrawlSeller('k', { fetch: fakeFetch([]).fetch, outside: sites.settings }).call(
      req(SHOP, SHOP_SETTINGS),
    )
    expect(shopifyAns.usage).toEqual({ 'seller-credit': 0 })
    if (shopifyAns.output.kind !== 'text') throw new Error('expected text')
    expect(shopItemsOf(shopifyAns.output)[0]?.price).toBe('₹749')

    sites.serve('shop.example', '/products.json?limit=50', (_r, res) => res.writeHead(404).end())
    const pagesFetch = fakeFetch([
      [
        '/v2/scrape',
        {
          body: JSON.stringify({
            success: true,
            data: { json: { products: [{ product: 'PB', price: 399 }] }, metadata: { creditsUsed: 5 } },
          }),
        },
      ],
    ])
    const pagesAns = await firecrawlSeller('k', { fetch: pagesFetch.fetch, outside: sites.settings }).call(
      req(SHOP, SHOP_SETTINGS),
    )
    expect(pagesAns.usage).toEqual({ 'seller-credit': 5 })
    if (pagesAns.output.kind !== 'text') throw new Error('expected text')
    expect(shopItemsOf(pagesAns.output)[0]?.product).toBe('PB')
  })

  it('calls ScrapeCreators endpoints with pricing, pagination, since-cutoff, partial-failure survival, and errors', async () => {
    const basic = fakeFetch([['/v2/instagram/user/posts', { body: JSON.stringify({ items: [] }) }]])
    const ans = await scrapecreatorsSeller('k', { fetch: basic.fetch }).call(
      req({ kind: 'scrape', target: 'sleepyowlcoffee' }, { path: '/v2/instagram/user/posts', param: 'handle' }),
    )
    expectDeclared('scrapecreators', 'scrape', 'scrapecreators-api', ans.usage)
    expect((await priceUsage(db, 'scrapecreators', 'scrapecreators-api', ans.usage)).realCost).toBe(213_654n)

    const pageOf = (items: { taken_at: number }[], cursor: string | null) =>
      JSON.stringify({ items, next_max_id: cursor, more_available: cursor !== null })
    const paged = fakeFetch([
      ['next_max_id=c2', { body: pageOf([{ taken_at: 100 }], null) }],
      ['next_max_id=c1', { body: pageOf([{ taken_at: 900 }, { taken_at: 400 }], 'c2') }],
      ['/v2/instagram/user/posts', { body: pageOf([{ taken_at: 10 }, { taken_at: 1000 }], 'c1') }],
    ])
    const opts = {
      path: '/v2/instagram/user/posts',
      param: 'handle',
      pages: { most: 8, items: 'items', cursor: 'next_max_id', more: 'more_available', time: 'taken_at' },
    }
    const cutoff = await scrapecreatorsSeller('k', { fetch: paged.fetch }).call(
      req({ kind: 'scrape', target: 'b', since: 500 }, opts),
    )
    expect(paged.sent).toHaveLength(2)
    expect(cutoff.usage).toEqual({ 'seller-credit': 2 })

    const partial = fakeFetch([
      ['next_max_id=c1', { status: 500, body: '{}' }],
      ['/v2/instagram/user/posts', { body: JSON.stringify({ items: ['a'], next_max_id: 'c1', more_available: true }) }],
    ])
    const kept = await scrapecreatorsSeller('k', { fetch: partial.fetch }).call(
      req({ kind: 'scrape', target: 'b' }, opts),
    )
    expect(kept.output).toMatchObject({ json: { items: ['a'] } })

    const notFound = fakeFetch([
      ['scrapecreators', { body: JSON.stringify({ success: false, message: 'No such account' }) }],
    ])
    expect(
      sellerFailure(
        await scrapecreatorsSeller('k', { fetch: notFound.fetch })
          .call(req({ kind: 'scrape', target: 'x' }, { path: '/v1/x', param: 'q' }))
          .catch((e: unknown) => e),
      ),
    ).toBe('fail')
    const spent = fakeFetch([['scrapecreators', { status: 402, body: '{}' }]])
    expect(
      sellerFailure(
        await scrapecreatorsSeller('k', { fetch: spent.fetch })
          .call(req({ kind: 'scrape', target: 'x' }, { path: '/v1/x', param: 'q' }))
          .catch((e: unknown) => e),
      ),
    ).toBe('next-seller')
  })
})
