// Consolidated DB & ops tests for price-list, seller-route, daily-check, seller-files, unknown-calls, and warm-up.
import { readFileSync } from 'node:fs'

import { and, asc, eq, inArray } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'

import { aiCalls, aiDailyChecks, aiJobs, modelSellers, newId } from '@dazbee/db'
import type { CallTiming } from '@dazbee/schema'

import { checkDay, type CostReport, daysBefore, ourCost, runDailyCheck } from './daily-check.ts'
import { currencyRate, priceRows, pricesOf, priceUsage } from './price-list.ts'
import { readSellerFile, SellerFileRefused, uploadSellerFile } from './seller-files.ts'
import { modelKinds, routeModel, sellerPricing } from './seller-route.ts'
import { modalCostReportOn } from './sellers/modal.ts'
import { openaiCostReport, openaiSeller } from './sellers/openai.ts'
import { openrouterCostReport } from './sellers/openrouter.ts'
import { pixazoSeller } from './sellers/pixazo.ts'
import { type SellerAdapter, type SellerRequest, useSeller } from './sellers/seller.ts'
import { fakeFetch, fixture } from './sellers/test-fetch.ts'
import { testSeller } from './sellers/test-sellers.ts'
import { zenmuxCostReport } from './sellers/zenmux.ts'
import {
  addFunction,
  addPrices,
  db,
  DOLLAR,
  newSeller,
  newWorkspace,
  RUPEE,
  type TestPrice,
  TOKEN_PRICES,
} from './test-ai.ts'
import { settleUnknownCalls } from './unknown-calls.ts'
import { WARM_UP_CALLS, WARM_UP_PAUSE_MS, warmUpLayerSplit } from './warm-up.ts'

describe('price-list & seller-route', () => {
  it('prices USD/GST tokens, INR pictures, GPU/CPU/memory to the millionth and rejects missing/mixed prices', async () => {
    const seller = newSeller('openai')
    await addPrices(seller, 'gpt', [
      { unit: 'input-token', pricePerMillion: 1_000_000n, fee: 180_000 },
      { unit: 'output-token', pricePerMillion: 2_000_000n, fee: 180_000 },
    ])
    expect(await priceUsage(db, seller, 'gpt', { 'input-token': 1000, 'output-token': 500 })).toEqual({
      currency: 'USD',
      sellerCost: 2_000n,
      realCost: 227_292n,
    })
    expect(await pricesOf(db, seller, 'gpt')).toHaveLength(2)
    expect(await pricesOf(db, seller, 'other')).toEqual([])
    await expect(priceUsage(db, seller, 'gpt', { 'cached-input-token': 1 })).rejects.toThrow(
      'no price for cached-input-token',
    )
    expect(await currencyRate(db, 'INR')).toBe(RUPEE)
    await expect(currencyRate(db, 'XXX')).rejects.toThrow('no rate for XXX')

    expect(
      priceRows(
        [
          { unit: 'gpu-second', currency: 'USD', pricePerMillion: 1_097_000_000n, fee: 0 },
          { unit: 'cpu-core-second', currency: 'USD', pricePerMillion: 13_100_000n, fee: 0 },
          { unit: 'memory-gib-second', currency: 'USD', pricePerMillion: 2_220_000n, fee: 0 },
        ],
        DOLLAR,
        { 'gpu-second': 17.5, 'cpu-core-second': 35, 'memory-gib-second': 280 },
        'ming',
      ),
    ).toEqual({ currency: 'USD', sellerCost: 20_278n, realCost: 1_952_936n })

    expect(() =>
      priceRows(
        [
          { unit: 'picture', currency: 'INR', pricePerMillion: 1n, fee: 0 },
          { unit: 'reference-picture', currency: 'USD', pricePerMillion: 1n, fee: 0 },
        ],
        RUPEE,
        { picture: 1 },
        'mixed',
      ),
    ).toThrow('more than one currency')
  })

  it('infers modelKinds, routes ordered priced adapters skipping unpriced/fast-tier gaps, and reports sellerPricing', async () => {
    expect(modelKinds(['picture'])).toEqual(['picture'])
    expect(modelKinds(['gpu-second'])).toEqual(['layer-split'])
    expect(modelKinds(['input-token', 'output-token'])).toEqual(['text'])
    expect(modelKinds(['reference-picture'])).toEqual([])

    const first = testSeller(newSeller('a'))
    const second = testSeller(newSeller('b'))
    const { model } = await addFunction([first, { seller: newSeller('gone') }, second])
    await db.update(modelSellers).set({ sellerModel: 'its-own' }).where(eq(modelSellers.seller, second.seller))
    const route = await routeModel(db, { model, kind: 'text', settings: { effort: 'low' } })
    expect(route.sellers.map((s) => s.seller)).toEqual([first.seller, second.seller])
    expect((await routeModel(db, { model, kind: 'text', settings: {} }, [second.seller])).sellers[0]?.sellerModel).toBe(
      'its-own',
    )

    useSeller(openaiSeller('test-key'))
    const stdOnly = await addFunction([
      {
        seller: 'openai',
        prices: [
          ...TOKEN_PRICES,
          { unit: 'cached-input-token', pricePerMillion: 100_000n },
          { unit: 'cache-write-input-token', pricePerMillion: 1_250_000n },
        ],
      },
    ])
    expect((await routeModel(db, { model: stdOnly.model, kind: 'text', settings: { tier: 'fast' } })).sellers).toEqual(
      [],
    )

    const everyPrice: TestPrice[] = [
      ...TOKEN_PRICES,
      { unit: 'image-output-token', pricePerMillion: 40_000_000n },
      { unit: 'picture', pricePerMillion: 40_000_000_000n },
      { unit: 'reference-picture', pricePerMillion: 10_000_000_000n },
    ]
    const priced = testSeller(newSeller('p'))
    const both = await addFunction(
      [
        { seller: 'pixazo', prices: [{ unit: 'picture', pricePerMillion: 1_000_000n }] },
        { seller: priced.seller, adapter: priced, prices: everyPrice },
      ],
      { kind: 'picture' },
    )
    expect(await sellerPricing(db, both.model, 'picture')).toEqual({
      priced: 1,
      unpriced: [{ seller: 'pixazo', units: ['reference-picture'] }],
    })
  })
})

describe('daily-check & seller-files', () => {
  const DAY = '2001-03-04'
  async function logCostCalls(seller: string, costs: number[], day = DAY, state: 'done' | 'failed' = 'done') {
    const job = newId()
    await db.insert(aiCalls).values(
      costs.map((cost, i) => ({
        id: `${job}-${i}`,
        jobId: job,
        workspaceId: 'ws',
        callIndex: i,
        try: 1,
        attempt: 1,
        feature: 'calls',
        function: 'test-function',
        preset: 'test',
        kind: 'text' as const,
        model: 'm',
        seller,
        state,
        currency: 'USD',
        sellerCost: BigInt(Math.round(cost * 1e6)),
        startedAt: new Date(`${day}T10:00:00Z`),
      })),
    )
  }

  it('reconciles daily costs (ok, red, tiny tolerance, waiting, Modal outside-calls) and parses cost reports', async () => {
    const sCut = newSeller('cut')
    await logCostCalls(sCut, [0.5])
    await logCostCalls(sCut, [0.25], DAY, 'failed')
    expect(await ourCost(db, sCut, DAY)).toEqual({ cost: 750_000n, currency: 'USD' })

    const sOk = newSeller('ok')
    await logCostCalls(sOk, [1.2, 0.3])
    expect((await checkDay(db, sOk, DAY, { currency: 'USD', cost: 1.5 }, 'report')).state).toBe('ok')
    expect((await checkDay(db, sOk, DAY, { currency: 'USD', cost: 1.55 }, 'report')).state).toBe('red')
    expect((await checkDay(db, sOk, DAY, null, 'report')).state).toBe('waiting')

    const sTiny = newSeller('tiny')
    await logCostCalls(sTiny, [0.001])
    expect((await checkDay(db, sTiny, DAY, { currency: 'USD', cost: 0.0015 }, 'report')).state).toBe('ok')

    const sRep = newSeller('rep')
    const report: CostReport = async (day) => (day === '2001-03-04' ? { currency: 'USD', cost: 0 } : null)
    expect(await runDailyCheck(db, new Map([[sRep, report]]), new Date('2001-03-07T06:00:00Z'))).toEqual([
      { seller: sRep, day: '2001-03-04', state: 'ok' },
      { seller: sRep, day: '2001-03-05', state: 'waiting' },
      { seller: sRep, day: '2001-03-06', state: 'waiting' },
    ])
    expect(daysBefore(new Date('2026-11-25T03:00:00Z'), 2)).toEqual(['2026-11-23', '2026-11-24'])

    const start = Date.parse('2026-11-24T00:00:00Z') / 1000
    const openai = fakeFetch([
      [
        '/organization/costs',
        { body: JSON.stringify({ data: [{ start_time: start, results: [{ amount: { value: 0.028 } }] }] }) },
      ],
    ])
    expect(await openaiCostReport({ adminKey: 'k', projectId: 'p', fetch: openai.fetch })('2026-11-24')).toEqual({
      currency: 'USD',
      cost: 0.028,
    })
    const or = fakeFetch([['/activity', { body: JSON.stringify({ data: [{ usage: 0.03 }] }) }]])
    expect(await openrouterCostReport({ managementKey: 'k', fetch: or.fetch })('2026-11-24')).toMatchObject({
      cost: 0.03,
    })
    const zm = fakeFetch([['/management/cost', { body: JSON.stringify({ data: { summary: { totalCost: '0.09' } } }) }]])
    expect(await zenmuxCostReport({ managementKey: 'k', fetch: zm.fetch })('2026-11-24')).toEqual({
      currency: 'USD',
      cost: 0.09,
    })
    const billing = {
      async *workspaceBillingReport() {
        yield { description: 'dazbee-layering', environmentName: 'prod', cost: '0.3725' }
        yield { description: 'dazbee-layering', environmentName: 'main', cost: '0.5' }
      },
    }
    expect(await modalCostReportOn(billing, 'prod')('2026-11-24')).toEqual({ currency: 'USD', cost: 0.3725 })
  })

  it('parses Meta/Pixazo CSV usage files, rejects malformed files, and uploads daily checks', async () => {
    const metaExport = readFileSync(new URL('./fixtures/meta-usage.csv', import.meta.url), 'utf8')
    expect(readSellerFile('meta', metaExport).days.get('2026-11-25')).toBe(1.86)
    const pixazo = [
      'Request ID,Model,Status,Created At,Amount',
      'a,seedream,COMPLETED,"Apr 1, 2001 04:57",$0.028',
    ].join('\r\n')
    expect(Object.fromEntries(readSellerFile('pixazo', pixazo).days)).toEqual({ '2001-04-01': 0.028 })
    expect(() => readSellerFile('meta', 'Name,Email\na,b')).toThrow(SellerFileRefused)
    expect(() => readSellerFile('pixazo', '')).toThrow('The file is empty')

    const metaCsv = ['Date,Model,Requests,Spend (INR)', '2001-04-01,muse-image-1.0,2,1.86'].join('\n')
    await db.delete(aiDailyChecks).where(and(eq(aiDailyChecks.seller, 'meta'), eq(aiDailyChecks.day, '2001-04-01')))
    expect(await uploadSellerFile(db, { seller: 'meta', name: 'usage.csv', text: metaCsv }, 'admin')).toEqual({
      days: ['2001-04-01'],
    })
    const [row] = await db
      .select()
      .from(aiDailyChecks)
      .where(and(eq(aiDailyChecks.seller, 'meta'), eq(aiDailyChecks.day, '2001-04-01')))
    expect(row).toMatchObject({ sellerCost: 1_860_000n, source: 'upload' })
  })
})

describe('settleUnknownCalls & warmUpLayerSplit', () => {
  it('settles Pixazo unknown calls without charging workspace and leaves non-queryable sellers unknown', async () => {
    const run = newId()
    const done = `seedream-5-5_done-${run}`
    const failed = `seedream-5-5_failed-${run}`
    const { fetch } = fakeFetch([
      [done, { body: fixture('pixazo-status-completed.json') }],
      [failed, { body: JSON.stringify({ request_id: failed, status: 'ERROR', error: 'upstream', output: null }) }],
    ])
    useSeller(pixazoSeller('test-key', { fetch }))
    const workspace = newWorkspace()
    const job = newId()
    const edit = { kind: 'picture', prompt: 'Square.', pictures: ['k'], width: 1024, height: 1024 }
    await db.insert(aiJobs).values({
      id: job,
      workspaceId: workspace,
      memberId: 'member',
      kind: 'calls',
      state: 'done',
      input: { calls: [0, 1, 2].map(() => ({ function: 'refine-edit', preset: 'seedream', input: edit })) },
    })
    const day = new Date('2001-01-01T10:00:00Z')
    await db.insert(aiCalls).values([
      {
        id: `${job}-0`,
        jobId: job,
        workspaceId: workspace,
        callIndex: 0,
        try: 1,
        attempt: 1,
        feature: 'calls',
        function: 'refine-edit',
        preset: 'seedream',
        kind: 'picture',
        model: 'seedream-5.5',
        seller: 'pixazo',
        state: 'unknown',
        sellerRequestId: done,
        startedAt: day,
      },
      {
        id: `${job}-1`,
        jobId: job,
        workspaceId: workspace,
        callIndex: 1,
        try: 1,
        attempt: 1,
        feature: 'calls',
        function: 'refine-edit',
        preset: 'seedream',
        kind: 'picture',
        model: 'seedream-5.5',
        seller: 'pixazo',
        state: 'unknown',
        sellerRequestId: failed,
        startedAt: day,
      },
      {
        id: `${job}-2`,
        jobId: job,
        workspaceId: workspace,
        callIndex: 2,
        try: 1,
        attempt: 1,
        feature: 'calls',
        function: 'refine-edit',
        preset: 'seedream',
        kind: 'picture',
        model: 'muse-image-1.0',
        seller: 'meta',
        state: 'unknown',
        sellerRequestId: `meta-${run}`,
        startedAt: day,
      },
    ])
    expect(await settleUnknownCalls(db, new Date('2001-01-02T00:00:00Z'))).toEqual({ done: 1, failed: 1, waiting: 0 })
    const rows = await db
      .select()
      .from(aiCalls)
      .where(inArray(aiCalls.jobId, [job]))
      .orderBy(aiCalls.callIndex)
    expect(rows.map((r) => [r.state, r.sellerCost, r.chargedAt])).toEqual([
      ['done', 28_000n, null],
      ['failed', null, null],
      ['unknown', null, null],
    ])
  })

  it('warms up layer-split until snapshot restore, caps attempts, and logs failures with zero charge', async () => {
    const fakeSeller = (timings: CallTiming[], fail?: Error) => {
      const seen: SellerRequest[] = []
      const seller: SellerAdapter = {
        seller: 'modal',
        resumable: true,
        call: async (request) => {
          seen.push(request)
          const timing = timings[seen.length - 1]
          if (!timing) throw fail ?? new Error('no more')
          await request.keepRequestId(`fc-${seen.length}`)
          const s = (timing.startSeconds ?? 0) + timing.workSeconds + (timing.waitSeconds ?? 0)
          return {
            output: { kind: 'layers', layers: [], gpuSeconds: timing.workSeconds },
            usage: { 'gpu-second': s, 'cpu-core-second': s * 4, 'memory-gib-second': s * 32 },
            timing,
          }
        },
      }
      return { seller, seen }
    }
    const writing = { startSeconds: 150, workSeconds: 5, waitSeconds: 5 }
    const restored = { startSeconds: 30, workSeconds: 5, waitSeconds: 5 }
    const label = `deploy-${newId()}`
    const calls = await warmUpLayerSplit(db, fakeSeller([writing, restored]).seller, label, { pauseMs: 0 })
    expect(calls.map((c) => c.timing)).toEqual([writing, restored])
    const rows = await db.select().from(aiCalls).where(eq(aiCalls.jobId, label)).orderBy(asc(aiCalls.callIndex))
    expect(rows.every((r) => r.feature === 'deploy-warm-up' && r.chargeCost === 0n && r.chargedAt === null)).toBe(true)

    expect(
      await warmUpLayerSplit(db, fakeSeller(Array(WARM_UP_CALLS + 1).fill(writing)).seller, `cap-${newId()}`, {
        pauseMs: 0,
      }),
    ).toHaveLength(WARM_UP_CALLS)
    await expect(
      warmUpLayerSplit(db, fakeSeller([], new Error('not deployed')).seller, `fail-${newId()}`, { pauseMs: 0 }),
    ).rejects.toThrow('not deployed')
    expect(WARM_UP_PAUSE_MS).toBeGreaterThanOrEqual(30_000)
  })
})
