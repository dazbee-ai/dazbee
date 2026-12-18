// Core callAi invariants against Postgres: billing/tiers, retry/failover, ceilings, pacing/abort, idempotency, resumption.
import { and, asc, eq } from 'drizzle-orm'
import { describe, expect, it, vi } from 'vitest'

import { aiCalls, aiLedger } from '@dazbee/db'
import type { CallInput } from '@dazbee/schema'

import { type AiCall, callAi, CallFailed } from './call.ts'
import { AI_FUNCTION_DEFS } from './functions/ai-function.ts'
import { endHold, hold, left } from './ledger.ts'
import { openaiSeller } from './sellers/openai.ts'
import { fakeFetch, fixture } from './sellers/test-fetch.ts'
import { testSeller } from './sellers/test-sellers.ts'
import {
  addFunction,
  addGrant,
  addJob,
  db,
  memoryFiles,
  newSeller,
  newWorkspace,
  pngOf,
  RUPEE,
  setJob,
  setSettings,
  TEST_PRESET,
  TIERED_PRICES,
} from './test-ai.ts'

const TEXT: CallInput = { kind: 'text', instructions: 'Plan the round.', prompt: 'A coffee ad.', pictures: [] }

async function heldJob() {
  const workspace = newWorkspace()
  await addGrant(workspace, 100n * RUPEE)
  const id = await addJob(workspace)
  await db.transaction((tx) => hold(tx, { workspace, job: id, cost: 10n * RUPEE }))
  return { id, workspaceId: workspace }
}

function callOf(job: { id: string; workspaceId: string }, fn: string, more: Partial<AiCall> = {}): AiCall {
  return {
    job,
    attempt: 1,
    callIndex: 0,
    feature: 'calls',
    function: fn,
    preset: TEST_PRESET,
    input: TEXT,
    signal: new AbortController().signal,
    ...more,
  }
}

const callRows = (job: string) =>
  db
    .select({
      id: aiCalls.id,
      seller: aiCalls.seller,
      state: aiCalls.state,
      error: aiCalls.error,
      realCost: aiCalls.realCost,
    })
    .from(aiCalls)
    .where(eq(aiCalls.jobId, job))
    .orderBy(asc(aiCalls.callIndex), asc(aiCalls.try))

const chargesOf = (call: string) =>
  db
    .select({ amount: aiLedger.amount })
    .from(aiLedger)
    .where(and(eq(aiLedger.callId, call), eq(aiLedger.kind, 'charge')))

describe('callAi', () => {
  it('logs and charges a done call once, enforcing the unique charge index', async () => {
    const seller = testSeller(newSeller('a'), [
      { usage: { 'input-token': 1000, 'output-token': 500 }, requestId: 'req-1' },
    ])
    const { fn, model } = await addFunction([seller])
    const job = await heldJob()
    expect(await callAi(db, callOf(job, fn))).toEqual({ kind: 'text', text: 'test answer' })
    const [row] = await db.select().from(aiCalls).where(eq(aiCalls.jobId, job.id))
    expect(row).toMatchObject({
      model,
      seller: seller.seller,
      state: 'done',
      sellerRequestId: 'req-1',
      sellerCost: 2_000n,
      realCost: 192_620n,
      chargeCost: 192_620n,
    })
    expect(await chargesOf(row?.id ?? '')).toEqual([{ amount: -192_620n }])
    const [chargeRow] = await db
      .select()
      .from(aiLedger)
      .where(and(eq(aiLedger.jobId, job.id), eq(aiLedger.kind, 'charge')))
    if (!chargeRow) throw new Error('expected charge row')
    await expect(
      db
        .insert(aiLedger)
        .values({ grantId: chargeRow.grantId, jobId: job.id, callId: chargeRow.callId, kind: 'charge', amount: -1n }),
    ).rejects.toThrow()
  })

  it('bills OpenAI fast calls at the tier reported by the response (standard when downgraded)', async () => {
    const charged = []
    for (const ranOn of ['default', 'fast']) {
      const answer = { ...JSON.parse(fixture('openai-responses-text.json')), service_tier: ranOn }
      const { fetch } = fakeFetch([['/responses', { body: JSON.stringify(answer) }]])
      const { fn } = await addFunction([
        { seller: 'openai', adapter: openaiSeller('test-key', { fetch }), prices: TIERED_PRICES },
      ])
      setSettings(fn, { effort: 'low', tier: 'fast' })
      const job = await heldJob()
      await callAi(db, callOf(job, fn))
      const [row] = await db.select().from(aiCalls).where(eq(aiCalls.jobId, job.id))
      charged.push((await chargesOf(row?.id ?? '')).map((c) => c.amount))
    }
    expect(charged).toEqual([[-27_641n], [-55_282n]])
  })

  it('retries 5xx once then fails over, fails over immediately on 402/quota, and fails fast on 400', async () => {
    const s5xx = testSeller(newSeller('a'), [{ fail: 503 }, { fail: 500 }])
    const sBroke = testSeller(newSeller('b'), [{ fail: 429, code: 'insufficient_quota' }])
    const sOk = testSeller(newSeller('c'))
    const { fn } = await addFunction([s5xx, sBroke, sOk])
    const job = await heldJob()
    await callAi(db, callOf(job, fn))
    const rows = await callRows(job.id)
    expect(rows.map((r) => [r.seller, r.state])).toEqual([
      [s5xx.seller, 'failed'],
      [s5xx.seller, 'failed'],
      [sBroke.seller, 'failed'],
      [sOk.seller, 'done'],
    ])
    expect(await chargesOf(rows[3]?.id ?? '')).toHaveLength(1)

    const refusing = testSeller(newSeller('r'), [{ fail: 400 }])
    const never = testSeller(newSeller('n'))
    const bad = await addFunction([refusing, never])
    await expect(callAi(db, callOf(await heldJob(), bad.fn))).rejects.toMatchObject({ reason: 'refused' })
    expect(never.requests).toHaveLength(0)
  })

  it('logs timeouts as unknown and retries, and honours function-specific timeout overrides', async () => {
    const flaky = testSeller(newSeller('t'), [{ timeOut: true }])
    const { fn } = await addFunction([flaky])
    const job = await heldJob()
    await callAi(db, callOf(job, fn))
    expect((await callRows(job.id)).map((r) => [r.state, r.error])).toEqual([
      ['unknown', 'timed out'],
      ['done', null],
    ])

    const slow = testSeller(newSeller('s'), [{ afterMs: 120 }], { timeoutMs: 50 })
    const long = await addFunction([slow])
    const longDef = AI_FUNCTION_DEFS[long.fn]
    if (longDef) longDef.timeoutMs = 1_500
    const job2 = await heldJob()
    await callAi(db, callOf(job2, long.fn))
    expect((await callRows(job2.id)).map((r) => r.state)).toEqual(['done'])
  })

  it('skips unpriced, partially priced, or missing-adapter sellers and respects explicit seller allowlist', async () => {
    const unpriced = testSeller('pixazo')
    const first = testSeller(newSeller('a'))
    const second = testSeller(newSeller('b'))
    const { fn } = await addFunction(
      [
        { seller: 'pixazo', adapter: unpriced, prices: [{ unit: 'picture', pricePerMillion: 1_000_000n }] },
        { seller: newSeller('gone') },
        first,
        second,
      ],
      { kind: 'picture' },
    )
    const input: CallInput = { kind: 'picture', prompt: 'Cup.', pictures: [], width: 1024, height: 1024 }
    await callAi(db, callOf(await heldJob(), fn, { input, files: memoryFiles(), sellers: ['pixazo', second.seller] }))
    expect([unpriced.requests.length, first.requests.length, second.requests.length]).toEqual([0, 0, 1])
  })

  it('charges nothing for stale attempts/cancelled jobs, aborts in-flight as unknown and queued as failed, and marks unpriceable unknown', async () => {
    const seller = testSeller(newSeller('a'))
    const { fn } = await addFunction([seller])
    const moved = await heldJob()
    await setJob(moved.id, { attempt: 2 })
    await callAi(db, callOf(moved, fn))
    expect(await chargesOf((await callRows(moved.id))[0]?.id ?? '')).toEqual([])

    const unpriceable = await addFunction([testSeller(newSeller('u'), [{ usage: { 'cached-input-token': 100 } }])])
    const uJob = await heldJob()
    await expect(callAi(db, callOf(uJob, unpriceable.fn))).rejects.toMatchObject({ reason: 'lost' })
    expect((await callRows(uJob.id))[0]?.state).toBe('unknown')

    const slow = testSeller(newSeller('ab'), [{ timeOut: true }])
    const abFn = await addFunction([slow])
    const abJob = await heldJob()
    const c1 = new AbortController()
    setTimeout(() => c1.abort(new Error('cancelled')), 25)
    await expect(callAi(db, callOf(abJob, abFn.fn, { signal: c1.signal }))).rejects.toThrow('cancelled')
    expect((await callRows(abJob.id)).map((r) => [r.state, r.error])).toEqual([['unknown', 'aborted']])
    await db.transaction((tx) => endHold(tx, { workspace: abJob.workspaceId, job: abJob.id }))
    expect(await left(db, abJob.workspaceId)).toBe(100n * RUPEE)

    const paced = testSeller(newSeller('p'))
    paced.perMinute = { text: 1 }
    const pFn = await addFunction([paced])
    const pJob = await heldJob()
    await callAi(db, callOf(pJob, pFn.fn))
    const c2 = new AbortController()
    setTimeout(() => c2.abort(new Error('cancelled')), 25)
    await expect(callAi(db, callOf(pJob, pFn.fn, { callIndex: 1, signal: c2.signal }))).rejects.toThrow('cancelled')
    expect((await callRows(pJob.id)).map((r) => [r.state, r.error])).toEqual([
      ['done', null],
      ['failed', 'aborted before it was sent'],
    ])
  })

  it('caches reference+marks reads across retries and fails before trying any seller on storage error', async () => {
    const seller = testSeller(newSeller('a'), [{ fail: 503 }])
    const { fn } = await addFunction([seller], { kind: 'picture' })
    const files = memoryFiles()
    files.saved.set('test/product', await pngOf(16, 16, [255, 0, 0, 255]))
    files.saved.set('test/marks', await pngOf(16, 16, [0, 0, 255, 255], { quarter: true }))
    const read = vi.spyOn(files, 'read')
    const input: CallInput = {
      kind: 'picture',
      prompt: 'Cup.',
      pictures: ['test/product'],
      marks: 'test/marks',
      width: 1024,
      height: 1024,
    }
    await callAi(db, callOf(await heldJob(), fn, { input, files }))
    const [r1, r2] = await Promise.all(seller.requests.map((r) => r.references()))
    expect(r1).toHaveLength(2)
    expect(r2).toBe(r1)
    expect(read).toHaveBeenCalledTimes(2)

    const down = memoryFiles()
    down.read = () => Promise.reject(new Error('storage is down'))
    const s2 = testSeller(newSeller('b'))
    const f2 = await addFunction([s2], { kind: 'picture' })
    await expect(
      callAi(db, callOf(await heldJob(), f2.fn, { input: { ...input, marks: undefined }, files: down })),
    ).rejects.toThrow('storage is down')
    expect(s2.requests).toHaveLength(0)
  })

  it('applies output ceilings and logs cut-off answers as our cost without charging or failing over', async () => {
    const s1 = testSeller(newSeller('c1'))
    const { fn } = await addFunction([s1])
    const ceilDef = AI_FUNCTION_DEFS[fn]
    if (ceilDef) ceilDef.ceiling = 2000
    const job = await heldJob()
    await callAi(db, callOf(job, fn, { callIndex: 0, input: { ...TEXT, maxOutputTokens: 900 } }))
    await callAi(db, callOf(job, fn, { callIndex: 1, input: { ...TEXT, maxOutputTokens: 9000 } }))
    expect(s1.requests.map((r) => (r.input.kind === 'text' ? r.input.maxOutputTokens : null))).toEqual([900, 2000])

    const cut = testSeller(newSeller('cut'), [{ cutOff: { 'input-token': 1000, 'output-token': 500 } }])
    const backup = testSeller(newSeller('bak'))
    const f2 = await addFunction([cut, backup])
    const job2 = await heldJob()
    await expect(callAi(db, callOf(job2, f2.fn))).rejects.toMatchObject({ reason: 'cut-off' })
    expect(backup.requests).toHaveLength(0)
    const [row] = await db.select().from(aiCalls).where(eq(aiCalls.jobId, job2.id))
    expect(row).toMatchObject({ state: 'failed', realCost: 192_620n, chargeCost: null, chargedAt: null })
  })

  it('reuses done outputs without double-charging and charges an uncharged reused call exactly once', async () => {
    const seller = testSeller(newSeller('a'))
    const { fn } = await addFunction([seller])
    const job = await heldJob()
    await setJob(job.id, { attempt: 2 })
    const first = await callAi(db, callOf(job, fn, { attempt: 1 }))
    const [row] = await callRows(job.id)
    expect(await chargesOf(row?.id ?? '')).toEqual([])
    expect(await callAi(db, callOf(job, fn, { attempt: 2 }))).toEqual(first)
    expect(await callAi(db, callOf(job, fn, { attempt: 2 }))).toEqual(first)
    expect(seller.requests).toHaveLength(1)
    expect(await chargesOf(row?.id ?? '')).toHaveLength(1)
  })

  it('resumes timed-out requests by id on resumable sellers and re-sends when resume returns 404', async () => {
    const resumable = testSeller(newSeller('r1'), [{ timeOut: true, requestId: 'req-slow' }], { resumable: true })
    const f1 = await addFunction([resumable])
    const job1 = await heldJob()
    await callAi(db, callOf(job1, f1.fn))
    expect(resumable.requests.map((r) => r.resumeId)).toEqual([undefined, 'req-slow'])
    expect((await callRows(job1.id)).map((r) => [r.state, r.error])).toEqual([
      ['failed', 'resumed by a later try'],
      ['done', null],
    ])

    const gone = testSeller(newSeller('r2'), [{ fail: 404 }], { resumable: true })
    const f2 = await addFunction([gone])
    const job2 = await heldJob()
    await setJob(job2.id, { attempt: 2 })
    await db.insert(aiCalls).values({
      id: `${job2.id}-earlier`,
      jobId: job2.id,
      workspaceId: job2.workspaceId,
      callIndex: 0,
      try: 1,
      attempt: 1,
      feature: 'calls',
      function: f2.fn,
      preset: TEST_PRESET,
      kind: 'text',
      model: f2.model,
      seller: gone.seller,
      state: 'unknown',
      sellerRequestId: 'req-gone',
    })
    await callAi(db, callOf(job2, f2.fn, { attempt: 2 }))
    expect(gone.requests.map((r) => r.resumeId)).toEqual(['req-gone', undefined])
  })

  it('throws CallFailed when every seller exhausts retries', async () => {
    const seller = testSeller(newSeller('f'), [{ fail: 500 }, { fail: 500 }])
    const { fn } = await addFunction([seller])
    await expect(callAi(db, callOf(await heldJob(), fn))).rejects.toBeInstanceOf(CallFailed)
  })
})
