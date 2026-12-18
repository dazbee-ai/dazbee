// Admin AI routes against Postgres from Docker Compose: non-admin 404 gating, seller usage/daily checks,
// settings/currency/price/model-seller CRUD with optimistic concurrency, workspace search/gifts/costs,
// and AI function measurements & picks (tested on rolled-back transactions so global picks stay clean).
import { and, eq, inArray } from 'drizzle-orm'
import type { Hono } from 'hono'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { CUT_OFF, hold, holdOf, layerSize, presetNumbers, presetOf, presetsFor } from '@dazbee/ai'
import {
  aiCalls,
  aiDailyChecks,
  aiPicks,
  aiPrices,
  currencyRates,
  type Db,
  modelSellers,
  newId,
  type Tx,
} from '@dazbee/db'
import {
  AI_FUNCTIONS,
  AiAllowanceView,
  AiCostRow,
  AiFunctionView,
  AiGrantView,
  AiPickView,
  AiPriceView,
  AiSettingsInput,
  AiSettingsView,
  AiWorkspace,
  type CallState,
  CurrencyRateView,
  DailyCheck,
  LastChecked,
  ModelSellersView,
  OutOfMoney,
  SellerFileResult,
  toMillionths,
  UnknownCalls,
} from '@dazbee/schema'

import type { Env } from '../http.ts'
import { tokenSession } from '../sign-in/session.ts'
import { addPerson, addWorkspace, db, run, sessionSecret, workspace } from '../test-api.ts'
import { aiAdminRoutes } from './ai-routes.ts'
import { addAdmin, admins, ask, tokenOf } from './test-early-access.ts'

class RolledBack extends Error {}

interface Logged {
  state: CallState
  cost?: bigint
  seconds?: number
  error?: string
  seller?: string
  requestId?: string
}

const STALE = { status: 409, json: { error: 'This changed since you opened it; reload to see the newest.' } }
const model = `test-model-${run}`
const textModel = `test-model-${run}-text`
const orderModel = `test-model-${run}-order`
const XTS = 'XTS'
const META = 'Date,Spend (INR)\n2001-05-01,1.86\n2001-05-02,0.93'

let admin: Awaited<ReturnType<typeof addAdmin>>
let bo: Awaited<ReturnType<typeof addAdmin>>

const askAdmin = (method: string, path: string, body?: unknown) => ask(admin.token, method, path, body)

beforeAll(async () => {
  admin = await addAdmin()
  bo = await addAdmin()
})

afterAll(async () => {
  await db.delete(modelSellers).where(inArray(modelSellers.model, [model, textModel, orderModel]))
  await db.delete(aiPrices).where(inArray(aiPrices.model, [model, textModel]))
  await db.delete(currencyRates).where(eq(currencyRates.currency, XTS))
})

async function addCall(
  seller: string,
  at: Date,
  state: 'unknown' | 'failed' | 'done',
  error: string | null = null,
  costs: { realCost: bigint; chargeCost: bigint; chargedAt: Date | null } | null = null,
  preset = 'seedream',
) {
  await db.insert(aiCalls).values({
    ...costs,
    id: newId(),
    jobId: newId(),
    workspaceId: 'ws',
    callIndex: 0,
    try: 1,
    attempt: 1,
    feature: 'refine',
    function: 'refine-edit',
    preset,
    kind: 'picture',
    model: 'seedream-5.5',
    seller,
    state,
    error,
    startedAt: at,
  })
}

async function rolledBack<T>(use: (routes: Hono<Env>, tx: Tx) => Promise<T>): Promise<T> {
  let result: T | undefined
  await db
    .transaction(async (tx) => {
      const routes = aiAdminRoutes({ db: tx as unknown as Db, sessionOf: tokenSession(sessionSecret), admins })
      result = await use(routes, tx)
      throw new RolledBack()
    })
    .catch((error: unknown) => {
      if (!(error instanceof RolledBack)) throw error
    })
  return result as T
}

async function functionsOf(routes: Hono<Env>): Promise<AiFunctionView[]> {
  const read = await ask(admin.token, 'GET', '/admin/ai/functions', undefined, routes)
  expect(read.status).toBe(200)
  return AiFunctionView.array().parse(read.json)
}

async function layerPlanOf(routes: Hono<Env>) {
  const layerPlan = (await functionsOf(routes)).find((each) => each.function === 'layer-plan')
  const use = layerPlan?.modes.find((each) => each.mode === '')
  if (!layerPlan || !use) throw new Error('no layer plan')
  return { layerPlan, use }
}

const pick = (routes: Hono<Env>, token: string, input: Record<string, unknown>) =>
  ask(token, 'POST', '/admin/ai/picks', input, routes)

async function historyOf(routes: Hono<Env>): Promise<AiPickView[]> {
  const read = await ask(admin.token, 'GET', '/admin/ai/functions/layer-plan/picks', undefined, routes)
  expect(read.status).toBe(200)
  return AiPickView.array().parse(read.json)
}

async function logCalls(tx: Tx, calls: Logged[]): Promise<void> {
  const first = Date.now() - 3 * 86_400_000
  await tx.insert(aiCalls).values(
    calls.map(({ state, cost = 0n, seconds = 1, error, seller = 'openai', requestId }, index) => {
      const startedAt = new Date(first + index * 60_000)
      return {
        id: newId(),
        jobId: `job-${newId()}`,
        workspaceId: 'ws',
        callIndex: index,
        try: 1,
        attempt: 1,
        feature: 'round',
        function: 'round-plan',
        preset: 'brand-terra',
        kind: 'text' as const,
        model: 'gpt-6.1-terra',
        seller,
        state,
        error: error ?? null,
        sellerRequestId: requestId ?? null,
        realCost: cost,
        startedAt,
        endedAt: new Date(startedAt.getTime() + seconds * 1000),
      }
    }),
  )
}

describe('/admin/ai', () => {
  it('answers non-admins and signed-out callers 404 on every route and writes no pick', async () => {
    const person = await addPerson([[workspace.id, 'editor']])
    const pickInput = { function: 'round-plan', mode: '', preset: 'brand-terra' }
    for (const [method, path, body] of [
      ['GET', '/admin/ai/settings', undefined],
      ['PUT', '/admin/ai/settings', {}],
      ['GET', '/admin/ai/currency-rates', undefined],
      ['PUT', '/admin/ai/currency-rates/USD', {}],
      ['GET', '/admin/ai/prices', undefined],
      ['PUT', '/admin/ai/prices', {}],
      ['DELETE', '/admin/ai/prices?seller=openai&model=x&unit=picture', undefined],
      ['GET', '/admin/ai/model-sellers', undefined],
      ['PUT', '/admin/ai/model-sellers/seedream-5.5', {}],
      ['GET', '/admin/ai/functions', undefined],
      ['POST', '/admin/ai/picks', pickInput],
      ['GET', '/admin/ai/functions/round-plan/picks', undefined],
      ['GET', `/admin/ai/workspaces?q=${workspace.name}`, undefined],
      ['GET', `/admin/ai/workspaces/${workspace.id}/allowance`, undefined],
      ['POST', `/admin/ai/workspaces/${workspace.id}/gifts`, {}],
      ['GET', '/admin/ai/costs?from=2001-05-01&to=2001-05-02', undefined],
      ['GET', '/admin/ai/daily-checks?from=2001-05-01&to=2001-05-02', undefined],
      ['POST', '/admin/ai/seller-files', {}],
      ['GET', '/admin/ai/unknown-calls?from=2001-05-01&to=2001-05-02', undefined],
      ['GET', '/admin/ai/out-of-money', undefined],
      ['GET', '/admin/ai/last-checked', undefined],
    ] as const) {
      expect((await ask(tokenOf(person.id), method, path, body)).status).toBe(404)
      expect((await ask(null, method, path, body)).status).toBe(404)
    }
    expect(await db.select().from(aiPicks).where(eq(aiPicks.setBy, person.id))).toEqual([])
  })

  it('ingests seller usage files, reports daily checks/unknown calls/out-of-money, and validates inputs', async () => {
    await db
      .delete(aiDailyChecks)
      .where(and(eq(aiDailyChecks.seller, 'meta'), inArray(aiDailyChecks.day, ['2001-05-01', '2001-05-02'])))
    const upload = await askAdmin('POST', '/admin/ai/seller-files', { seller: 'meta', name: 'usage.csv', text: META })
    expect(upload.status).toBe(201)
    expect(SellerFileResult.parse(upload.json)).toEqual({ days: ['2001-05-01', '2001-05-02'] })
    const checks = DailyCheck.array()
      .parse((await askAdmin('GET', '/admin/ai/daily-checks?from=2001-05-01&to=2001-05-02')).json)
      .filter((c) => c.seller === 'meta')
    expect(checks).toMatchObject([
      { day: '2001-05-02', currency: 'INR', sellerCost: 0.93, source: 'upload' },
      { day: '2001-05-01', currency: 'INR', sellerCost: 1.86, source: 'upload' },
    ])
    const last = LastChecked.array().parse((await askAdmin('GET', '/admin/ai/last-checked')).json)
    expect(last.find((l) => l.seller === 'meta')?.uploadedAt).not.toBeNull()

    expect(
      await askAdmin('POST', '/admin/ai/seller-files', { seller: 'pixazo', name: 'x.csv', text: 'a,b\n1,2' }),
    ).toMatchObject({ status: 400, json: { error: expect.stringMatching(/day column and a cost column/) } })
    expect((await askAdmin('GET', '/admin/ai/daily-checks?from=2001-05-02&to=2001-05-01')).status).toBe(400)
    expect((await askAdmin('GET', '/admin/ai/unknown-calls?from=yesterday&to=today')).status).toBe(400)

    const unknownSeller = `test-unknown-${newId()}`
    await addCall(unknownSeller, new Date('2001-05-03T08:00:00Z'), 'unknown')
    await addCall(unknownSeller, new Date('2001-05-03T09:00:00Z'), 'unknown')
    const unknown = UnknownCalls.array()
      .parse((await askAdmin('GET', '/admin/ai/unknown-calls?from=2001-05-03&to=2001-05-03')).json)
      .filter((u) => u.seller === unknownSeller)
    expect(unknown).toEqual([{ seller: unknownSeller, day: '2001-05-03', calls: 2 }])

    const brokeSeller = `test-broke-${newId()}`
    await addCall(brokeSeller, new Date(), 'failed', 'out of money: 402 Insufficient credits')
    const broke = OutOfMoney.array().parse((await askAdmin('GET', '/admin/ai/out-of-money')).json)
    expect(broke.map((o) => o.seller)).toContain(brokeSeller)
  })

  it('manages settings, currency rates, prices, and model sellers with validation and stale-write protection', async () => {
    const before = AiSettingsView.parse((await askAdmin('GET', '/admin/ai/settings')).json)
    expect(before.stopped).toBe(before.spentToday >= before.spendingStop)
    const settings = AiSettingsInput.parse(before)
    try {
      const first = { ...settings, layerSplit512: settings.layerSplit512 + 0.5, since: before.updatedAt }
      expect((await askAdmin('PUT', '/admin/ai/settings', first)).status).toBe(204)
      expect(
        await askAdmin('PUT', '/admin/ai/settings', {
          ...settings,
          jobLimit: settings.jobLimit === 1 ? 2 : 1,
          since: before.updatedAt,
        }),
      ).toMatchObject(STALE)
      expect(AiSettingsView.parse((await askAdmin('GET', '/admin/ai/settings')).json)).toMatchObject({
        layerSplit512: first.layerSplit512,
        jobLimit: settings.jobLimit,
      })
      expect(await askAdmin('PUT', '/admin/ai/settings', { ...settings, jobLimit: 0 })).toMatchObject({
        status: 400,
        json: { error: expect.stringMatching(/jobLimit/) },
      })
    } finally {
      await askAdmin('PUT', '/admin/ai/settings', settings)
    }

    const rateAt = `/admin/ai/currency-rates/${XTS}`
    expect((await askAdmin('PUT', rateAt, { rate: 2.5 })).status).toBe(204)
    const rates = CurrencyRateView.array().parse((await askAdmin('GET', '/admin/ai/currency-rates')).json)
    const xts = rates.find((r) => r.currency === XTS)
    expect([xts?.rate, rates.find((r) => r.currency === 'INR')?.rate]).toEqual([2.5, 1])
    expect((await askAdmin('PUT', '/admin/ai/currency-rates/INR', { rate: 2 })).status).toBe(400)
    expect((await askAdmin('PUT', '/admin/ai/currency-rates/usd', { rate: 2 })).status).toBe(400)
    expect((await askAdmin('PUT', rateAt, { rate: 3, since: xts?.updatedAt })).status).toBe(204)
    expect(await askAdmin('PUT', rateAt, { rate: 4, since: xts?.updatedAt })).toMatchObject(STALE)
    expect(await askAdmin('PUT', rateAt, { rate: 5, since: null })).toMatchObject(STALE)

    const price = { seller: 'openai', model, unit: 'picture', currency: XTS, pricePerMillion: 40_000.5, fee: 0.18 }
    expect((await askAdmin('PUT', '/admin/ai/prices', { ...price, since: null })).status).toBe(204)
    expect(await askAdmin('PUT', '/admin/ai/prices', { ...price, pricePerMillion: 2, since: null })).toMatchObject(
      STALE,
    )
    const saved = AiPriceView.array()
      .parse((await askAdmin('GET', '/admin/ai/prices')).json)
      .find((p) => p.model === model && p.unit === 'picture')
    expect(
      (await askAdmin('PUT', '/admin/ai/prices', { ...price, pricePerMillion: 41_000, since: saved?.updatedAt }))
        .status,
    ).toBe(204)
    expect(
      await askAdmin('PUT', '/admin/ai/prices', { ...price, pricePerMillion: 42_000, since: saved?.updatedAt }),
    ).toMatchObject(STALE)
    const [stored] = await db.select().from(aiPrices).where(eq(aiPrices.model, model))
    expect(stored).toMatchObject({ pricePerMillion: 41_000_000_000n, fee: 180_000 })
    expect(await askAdmin('PUT', '/admin/ai/prices', { ...price, unit: 'input-token', currency: 'USD' })).toMatchObject(
      { status: 400, json: { error: expect.stringMatching(/in XTS/) } },
    )
    expect(await askAdmin('PUT', '/admin/ai/prices', { ...price, currency: 'XXX' })).toMatchObject({
      status: 400,
      json: { error: expect.stringMatching(/has no rate/) },
    })
    const delPath = `/admin/ai/prices?seller=openai&model=${model}&unit=input-token`
    expect((await askAdmin('PUT', '/admin/ai/prices', { ...price, unit: 'input-token' })).status).toBe(204)
    expect((await askAdmin('DELETE', delPath)).status).toBe(204)
    expect((await askAdmin('DELETE', delPath)).status).toBe(404)

    const orderAt = `/admin/ai/model-sellers/${orderModel}`
    const openai = { seller: 'openai', sellerModel: null }
    const pixazo = { seller: 'pixazo', sellerModel: 'test/name' }
    expect((await askAdmin('PUT', orderAt, { sellers: [openai], was: [] })).status).toBe(204)
    expect(await askAdmin('PUT', orderAt, { sellers: [pixazo], was: [] })).toMatchObject(STALE)
    expect((await askAdmin('PUT', orderAt, { sellers: [openai, pixazo], was: [openai] })).status).toBe(204)
    expect(await askAdmin('PUT', orderAt, { sellers: [pixazo], was: [openai] })).toMatchObject(STALE)
    expect((await askAdmin('PUT', orderAt, { sellers: [openai, openai] })).status).toBe(400)
    const orders = ModelSellersView.array().parse((await askAdmin('GET', '/admin/ai/model-sellers')).json)
    expect(orders.find((m) => m.model === orderModel)?.sellers).toEqual([openai, pixazo])
  })

  it('finds workspaces, grants gifts with ledger/layer-size rules, and aggregates AI call costs', async () => {
    const team = await addWorkspace(`Gift Team ${run}`)
    const owner = await addPerson([[team.id, 'owner']])
    const byName = AiWorkspace.array().parse(
      (await askAdmin('GET', `/admin/ai/workspaces?q=${encodeURIComponent(`gift team ${run}`)}`)).json,
    )
    expect(byName).toEqual([{ id: team.id, name: team.name, emails: [owner.email] }])
    const byEmail = AiWorkspace.array().parse(
      (await askAdmin('GET', `/admin/ai/workspaces?q=${encodeURIComponent(owner.email.toUpperCase())}`)).json,
    )
    expect(byEmail.map((w) => w.id)).toEqual([team.id])
    expect((await askAdmin('GET', '/admin/ai/workspaces?q=a')).status).toBe(400)

    const settings = AiSettingsView.parse((await askAdmin('GET', '/admin/ai/settings')).json)
    const gift = await askAdmin('POST', `/admin/ai/workspaces/${team.id}/gifts`, {
      amount: 500,
      expiresOn: '2099-12-31',
      note: 'For testing',
    })
    expect(gift.status).toBe(201)
    expect(AiGrantView.parse(gift.json)).toMatchObject({
      source: 'gift',
      amount: 500,
      left: 500,
      usageRate: settings.usageRate,
      expiresAt: '2099-12-31T18:30:00.000Z',
      layerSize: 512,
      live: true,
      note: 'For testing',
      givenBy: admin.email,
    })
    const gift1024 = await askAdmin('POST', `/admin/ai/workspaces/${team.id}/gifts`, {
      amount: 5,
      expiresOn: '2099-12-31',
      layerSize: 1024,
    })
    expect(AiGrantView.parse(gift1024.json).layerSize).toBe(1024)
    expect(await layerSize(db, team.id)).toBe(512)

    const job = newId()
    await db.transaction((tx) => hold(tx, { workspace: team.id, job, cost: 100_000_000n }))
    const allowance = AiAllowanceView.parse((await askAdmin('GET', `/admin/ai/workspaces/${team.id}/allowance`)).json)
    const held = 100 * settings.usageRate
    expect(allowance).toMatchObject({ workspace: { id: team.id }, left: 505 - held })
    expect(allowance.ledger).toMatchObject([{ jobId: job, kind: 'hold', amount: -held, callId: null }])

    for (const bad of [
      { amount: 5, expiresOn: '2001-01-01' },
      { amount: 0, expiresOn: '2099-01-01' },
      { amount: 5, expiresOn: '2099-12-31', layerSize: 768 },
    ]) {
      expect((await askAdmin('POST', `/admin/ai/workspaces/${team.id}/gifts`, bad)).status).toBe(400)
    }
    const none = `/admin/ai/workspaces/no-such-${run}`
    expect((await askAdmin('POST', `${none}/gifts`, { amount: 5, expiresOn: '2099-01-01' })).status).toBe(404)
    expect((await askAdmin('GET', `${none}/allowance`)).status).toBe(404)

    const seller = `test-costs-${newId()}`
    const charged = (realCost: bigint, chargeCost: bigint) => ({ realCost, chargeCost, chargedAt: new Date() })
    await addCall(seller, new Date('2001-05-04T08:00:00Z'), 'done', null, charged(1_500_000n, 4_000_000n))
    await addCall(seller, new Date('2001-05-04T09:00:00Z'), 'done', null, charged(2_000_000n, 4_000_000n))
    await addCall(seller, new Date('2001-05-04T10:00:00Z'), 'unknown')
    await addCall(seller, new Date('2001-05-04T11:00:00Z'), 'done', null, charged(700_000n, 1_000_000n), 'seedream-b')
    await addCall(seller, new Date('2001-05-05T10:00:00Z'), 'done', null, {
      realCost: 250_000n,
      chargeCost: 250_000n,
      chargedAt: null,
    })
    const rows = AiCostRow.array()
      .parse((await askAdmin('GET', '/admin/ai/costs?from=2001-05-04&to=2001-05-05')).json)
      .filter((row) => row.seller === seller)
    const base = { feature: 'refine', function: 'refine-edit', model: 'seedream-5.5', seller }
    expect(rows).toEqual([
      { ...base, day: '2001-05-05', preset: 'seedream', calls: 1, done: 1, realCost: 0.25, charged: 0 },
      { ...base, day: '2001-05-04', preset: 'seedream', calls: 3, done: 2, realCost: 3.5, charged: 8 },
      { ...base, day: '2001-05-04', preset: 'seedream-b', calls: 1, done: 1, realCost: 0.7, charged: 1 },
    ])
    expect((await askAdmin('GET', '/admin/ai/costs?from=2001-01-01&to=2001-12-31')).status).toBe(400)
  })
})

describe('/admin/ai/functions and /admin/ai/picks', () => {
  it('lists every AI function and computes preset measurements matching hold/wait numbers', async () => {
    const read = await rolledBack(async (routes, tx) => {
      const initial = await functionsOf(routes)
      await logCalls(tx, [
        { state: 'done', cost: 1_200_000n, seconds: 21.4 },
        { state: 'done', cost: 1_900_000n, seconds: 18 },
        { state: 'done', cost: 1_100_000n, seconds: 30.2 },
        { state: 'failed', cost: 400_000n, error: CUT_OFF },
        { state: 'failed', error: 'refused: 400' },
        { state: 'failed', error: 'refused: 500' },
        { state: 'unknown' },
        { state: 'done', requestId: 'replayed:round-plan/call-0' },
        { state: 'done', cost: 9_000_000n, seconds: 90, seller: 'test-seller' },
      ])
      const preset = presetOf('round-plan', 'brand-terra')
      if (!preset) throw new Error('no preset')
      const roundPlan = (await functionsOf(routes)).find((each) => each.function === 'round-plan')
      return {
        initial,
        measured: roundPlan?.presets.find((each) => each.name === 'brand-terra')?.measured,
        numbers: await presetNumbers(tx, 'round-plan', 'brand-terra', preset),
        held: await holdOf(tx, [{ fn: 'round-plan', preset: 'brand-terra' }]),
      }
    })
    expect(read.initial.map((each) => each.function)).toEqual([...AI_FUNCTIONS])
    expect(read.initial.find((each) => each.function === 'draft')).toMatchObject({
      function: 'draft',
      kind: 'picture',
      modes: [{ mode: '', preset: 'gpt-image-medium', source: 'code', lacking: null, pickedAt: null }],
    })
    expect(read.measured).toEqual({ done: 3, cost: 1.9, seconds: 31, cutOffs: 1, failures: 2, firstGuess: false })
    expect(read.numbers).toEqual({ cost: 1_900_000n, seconds: 31, calls: 3 })
    expect(read.held).toBe((toMillionths(read.measured?.cost ?? 0) * 5n) / 4n)
  })

  it('adds picks with history, validates inputs, guards concurrent picks, and falls back on unknown presets', async () => {
    const read = await rolledBack(async (routes, tx) => {
      const input = { function: 'layer-plan', mode: '' }
      const opened = (await layerPlanOf(routes)).use.pickedAt
      const invalid = []
      for (const bad of [
        { function: 'layer-plan', mode: '', preset: 'gone-preset' },
        { function: 'layer-plan', mode: 'precise', preset: 'terra' },
        { function: 'no-function', mode: '', preset: 'terra' },
        { function: 'layer-plan', mode: '' },
      ]) {
        invalid.push(await pick(routes, admin.token, bad))
      }

      const first = await pick(routes, admin.token, { ...input, preset: 'sol', since: opened })
      const stale = await pick(routes, bo.token, { ...input, preset: 'terra', since: opened })
      const second = await pick(routes, bo.token, {
        ...input,
        preset: 'terra',
        since: (await layerPlanOf(routes)).use.pickedAt,
      })
      const third = await pick(routes, admin.token, {
        ...input,
        preset: 'sol',
        since: (await layerPlanOf(routes)).use.pickedAt,
      })

      await tx
        .insert(aiPicks)
        .values({ function: 'layer-plan', mode: '', preset: 'gone-preset', setBy: admin.id, setAt: new Date() })
      const lacking = (await layerPlanOf(routes)).use
      const runsWhenLacking = (await presetsFor(tx))['layer-plan']
      const recovered = await pick(routes, admin.token, { ...input, preset: 'sol', since: lacking.pickedAt })

      return {
        invalid,
        first,
        stale,
        second,
        third,
        lacking,
        runsWhenLacking,
        recovered,
        runsAfter: (await presetsFor(tx))['layer-plan'],
        history: await historyOf(routes),
      }
    })

    expect(read.invalid.map((a) => a.status)).toEqual([400, 400, 400, 400])
    expect(read.invalid[0]?.json).toEqual({ error: 'layer-plan has no preset gone-preset' })
    expect([read.first.status, read.second.status, read.third.status, read.recovered.status]).toEqual([
      204, 204, 204, 204,
    ])
    expect(read.stale).toMatchObject(STALE)
    expect(read.lacking).toMatchObject({ preset: 'terra', source: 'code', lacking: 'gone-preset' })
    expect([read.runsWhenLacking, read.runsAfter]).toEqual(['terra', 'sol'])
    expect(read.history.map(({ preset, setBy }) => ({ preset, setBy }))).toEqual([
      { preset: 'sol', setBy: admin.email },
      { preset: 'gone-preset', setBy: admin.email },
      { preset: 'sol', setBy: admin.email },
      { preset: 'terra', setBy: bo.email },
      { preset: 'sol', setBy: admin.email },
    ])
    expect((await askAdmin('GET', '/admin/ai/functions/no-function/picks')).status).toBe(404)
  })
})
