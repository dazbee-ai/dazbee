// Consolidated DB tests for jobs (save/read/cancel/spending-stop), picks, measured stats, and AI function preset contracts.
import { asc, eq, sql } from 'drizzle-orm'
import { fromDrizzle, PgBoss } from 'pg-boss'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

import { aiCalls, aiJobs, aiPicks, brands, memberships, newId, type Tx, users, workspaces } from '@dazbee/db'
import { AI_FUNCTIONS, type CallInput, type CallsInput, type CallState, type MemberRole } from '@dazbee/schema'

import { callAi } from './call.ts'
import { CUT_OFF, RESUMED } from './call-log.ts'
import {
  aiFunctionDef,
  ceilingOf,
  defaultPreset,
  isAiFunction,
  presetOf,
  promptHash,
  promptOf,
} from './functions/ai-function.ts'
import type { Preset } from './functions/types.ts'
import { cancelJob, ensureQueue, FLOW_QUEUE, readJob, saveJob } from './jobs.ts'
import { giveGrant, left } from './ledger.ts'
import { presetMeasured, presetNumbers } from './measured.ts'
import { addPick, NO_MODE, PickRefused, picksOf, presetsFor, presetsInUse } from './picks.ts'
import { sellerPricing } from './seller-route.ts'
import { testSeller } from './sellers/test-sellers.ts'
import { tierOf } from './sellers/tiers.ts'
import { aiSettingsOf } from './settings.ts'
import { addFunction, addJob, db, newSeller, newWorkspace, RUPEE, TEST_PRESET } from './test-ai.ts'
import { DATABASE_URL } from './test-database.ts'

const boss = new PgBoss({ connectionString: DATABASE_URL, max: 2, supervise: false, schedule: false })
const queue = `ai-calls-${newId()}`
let callsInput: CallsInput

beforeAll(async () => {
  await boss.start()
  await ensureQueue(boss, queue)
  const { fn } = await addFunction([testSeller(newSeller('a'))])
  callsInput = {
    calls: [
      {
        function: fn,
        preset: TEST_PRESET,
        input: { kind: 'text', instructions: 'Read.', prompt: 'Ad.', pictures: [] },
      },
    ],
  }
})
afterAll(() => boss.stop({ graceful: false }))

async function memberOf(role: MemberRole, allowance = 10n * RUPEE) {
  const workspace = `ws-${newId()}`
  const member = `user-${newId()}`
  await db.insert(workspaces).values({ id: workspace, name: 'Harbour' })
  await db.insert(users).values({ id: member, workosUserId: `workos-${member}`, email: `${member}@example.com` })
  await db.insert(memberships).values({ workspaceId: workspace, userId: member, role })
  if (allowance > 0n)
    await giveGrant(db, { workspace, amount: allowance, expiresAt: new Date(Date.now() + 86_400_000) })
  return { workspace, member }
}

const save = (who: { workspace: string; member: string }, to = queue) =>
  db.transaction((tx) => saveJob(tx, boss, { ...who, kind: 'calls', input: callsInput, queue: to }))

class RolledBack extends Error {}
async function rolledBack<T>(use: (tx: Tx) => Promise<T>): Promise<T> {
  let result: T | undefined
  await db
    .transaction(async (tx) => {
      result = await use(tx)
      throw new RolledBack()
    })
    .catch((error: unknown) => {
      if (!(error instanceof RolledBack)) throw error
    })
  return result as T
}

describe('jobs (saveJob, readJob, cancelJob)', () => {
  it('saves atomically with hold and pg-boss job, rolls back on queue failure, and cancels returning hold', async () => {
    const who = await memberOf('editor')
    const saved = await save(who)
    if (!saved.ok) throw new Error(saved.refusal)
    const [job] = await db.select().from(aiJobs).where(eq(aiJobs.id, saved.job))
    expect(job).toMatchObject({ state: 'waiting', attempt: 0, workspaceId: who.workspace, mode: null, presets: null })
    expect(await boss.findJobs(queue, { id: job?.queueJobId ?? '' })).toHaveLength(1)
    expect(await left(db, who.workspace)).toBe(10n * RUPEE - 125_000n)

    expect(await readJob(db, who.workspace, saved.job)).toMatchObject({ id: saved.job, state: 'waiting', output: null })
    expect(await readJob(db, 'another', saved.job)).toBeNull()

    expect(await cancelJob(db, who.workspace, saved.job)).toBe(true)
    expect(await cancelJob(db, who.workspace, saved.job)).toBe(false)
    expect(await left(db, who.workspace)).toBe(10n * RUPEE)

    const owner = await memberOf('owner')
    await expect(save(owner, `no-such-queue-${newId()}`)).rejects.toThrow()
    expect(await db.select().from(aiJobs).where(eq(aiJobs.workspaceId, owner.workspace))).toEqual([])
    expect(await left(db, owner.workspace)).toBe(10n * RUPEE)
  })

  it('refuses reviewers, depleted workspaces, invalid picture schemas, and daily spending stop', async () => {
    expect(await save(await memberOf('reviewer'))).toEqual({ ok: false, refusal: 'not-allowed' })
    expect(await save(await memberOf('admin', 0n))).toEqual({ ok: false, refusal: 'used-up' })

    const editor = await memberOf('editor')
    await expect(
      db.transaction((tx) =>
        saveJob(tx, boss, {
          ...editor,
          kind: 'calls',
          input: {
            calls: [
              {
                function: 'refine-edit',
                preset: 'seedream',
                input: { kind: 'picture', prompt: 'Cup.', width: 1024, height: 1024, pictures: [], marks: 'test/m' },
              },
            ],
          },
          queue,
        }),
      ),
    ).rejects.toThrow()
    expect(await left(db, editor.workspace)).toBe(10n * RUPEE)

    const refused = await rolledBack(async (tx) => {
      const { spendingStop } = await aiSettingsOf(tx)
      await tx.insert(aiCalls).values({
        id: newId(),
        jobId: 'spent',
        workspaceId: 'spent',
        callIndex: 0,
        try: 1,
        attempt: 1,
        feature: 'calls',
        function: 'reading',
        preset: 'luna',
        kind: 'text',
        model: 'test',
        seller: 'test',
        state: 'done',
        realCost: spendingStop,
      })
      return saveJob(tx, boss, { ...editor, kind: 'calls', input: callsInput, queue })
    })
    expect(refused).toEqual({ ok: false, refusal: 'stopped' })
  })

  it('queues flow jobs on FLOW_QUEUE, freezes presets at save time, and rejects wrong-kind inputs', async () => {
    const who = await memberOf('editor', 100n * RUPEE)
    const brandId = `brand-${newId()}`
    await db.insert(brands).values({ id: brandId, workspaceId: who.workspace, name: 'Harbour' })
    const input = {
      brandId,
      designId: newId(),
      sectionId: newId(),
      pictureKey: 'workspaces/w/originals/a',
      sizes: [{ frameId: newId(), pictureLayerId: newId(), width: 1080, height: 1080 }],
    }
    await ensureQueue(boss, FLOW_QUEUE)
    const { saved, taken } = await db.transaction(async (tx) => {
      const s = await saveJob(tx, boss, { ...who, kind: 'resize', input })
      if (!s.ok) return { saved: s, taken: 0 }
      const [row] = await tx.select({ queueJobId: aiJobs.queueJobId }).from(aiJobs).where(eq(aiJobs.id, s.job))
      const deleted = await boss.deleteJob(FLOW_QUEUE, row?.queueJobId ?? '', { db: fromDrizzle(tx, sql) })
      return { saved: s, taken: deleted.affected }
    })
    if (!saved.ok) throw new Error(saved.refusal)
    expect(taken).toBe(1)
    await expect(
      db.transaction((tx) => saveJob(tx, boss, { ...who, kind: 'try-again', input: input as never })),
    ).rejects.toThrow()

    const layering = () => ({
      brandId: `brand-${newId()}`,
      designId: newId(),
      frames: [{ frameId: newId(), pictureKey: `workspaces/${who.workspace}/originals/p1` }],
      size: 512 as const,
    })
    const snapshot = await rolledBack(async (tx) => {
      const s1 = await saveJob(tx, boss, { ...who, kind: 'layering', input: layering(), queue })
      if (!s1.ok) throw new Error(s1.refusal)
      await addPick(tx, { function: 'layer-plan', mode: '', preset: 'sol', by: 'admin' })
      const s2 = await saveJob(tx, boss, { ...who, kind: 'layering', input: layering(), queue })
      if (!s2.ok) throw new Error(s2.refusal)
      const [b] = await tx.select({ presets: aiJobs.presets }).from(aiJobs).where(eq(aiJobs.id, s1.job))
      const [a] = await tx.select({ presets: aiJobs.presets }).from(aiJobs).where(eq(aiJobs.id, s2.job))
      return { before: b?.presets, after: a?.presets }
    })
    expect(snapshot.before).toMatchObject({ 'layer-plan': 'terra' })
    expect(snapshot.after).toMatchObject({ 'layer-plan': 'sol' })
  })

  it('reports done, failed, and running calls in readJob', async () => {
    const workspace = newWorkspace()
    const job = await addJob(workspace)
    const made = await addFunction([testSeller(newSeller('made'))])
    const refused = await addFunction([testSeller(newSeller('refused'), [{ fail: 400 }])])
    const slow = await addFunction([testSeller(newSeller('slow'), [], { afterMs: 5000, timeoutMs: 10_000 })])
    const text: CallInput = { kind: 'text', instructions: 'Read.', prompt: 'Ad.', pictures: [] }
    const call = (callIndex: number, fn: string, signal = new AbortController().signal) =>
      callAi(db, {
        job: { id: job, workspaceId: workspace },
        attempt: 1,
        callIndex,
        feature: 'calls',
        function: fn,
        preset: TEST_PRESET,
        input: text,
        signal,
      })
    await call(0, made.fn)
    await expect(call(1, refused.fn)).rejects.toThrow()
    const stop = new AbortController()
    const making = call(2, slow.fn, stop.signal).catch(() => null)
    await vi.waitFor(async () => expect((await readJob(db, workspace, job))?.calls).toHaveLength(3))
    expect((await readJob(db, workspace, job))?.calls).toEqual([
      { index: 0, function: made.fn, state: 'done', output: { kind: 'text', text: 'test answer' } },
      { index: 1, function: refused.fn, state: 'failed', failure: 'not-made' },
      { index: 2, function: slow.fn, state: 'running' },
    ])
    stop.abort()
    await making
  })
})

describe('picks', () => {
  it('appends picks immutably, falls back to code default on unknown preset, and orders picksOf newest first', async () => {
    const res = await rolledBack(async (tx) => {
      const def = await presetsFor(tx)
      await addPick(tx, { function: 'layer-plan', mode: NO_MODE, preset: 'sol', by: 'ada' })
      const picked = await presetsInUse(tx)
      await addPick(tx, { function: 'layer-plan', mode: NO_MODE, preset: 'terra', by: 'bo' })
      await tx.insert(aiPicks).values({ function: 'layer-plan', mode: NO_MODE, preset: 'gone-preset', setBy: 'admin' })
      const fallback = await presetsInUse(tx)
      const history = await picksOf(tx, 'layer-plan', 10)
      return { def, picked, fallback, history }
    })
    expect(res.def['layer-plan']).toBe('terra')
    expect(res.picked['layer-plan'][0]).toMatchObject({ preset: 'sol', source: 'pick', lacking: null })
    expect(res.fallback['layer-plan'][0]).toMatchObject({ preset: 'terra', source: 'code', lacking: 'gone-preset' })
    expect(res.history.map((h) => h.preset)).toEqual(['gone-preset', 'terra', 'sol'])
  })

  it('refuses invalid functions/modes/presets and aborts when optimistic check throws', async () => {
    const res = await rolledBack(async (tx) => {
      const errors = []
      for (const [fn, mode, preset] of [
        ['round-plan', NO_MODE, 'gone-preset'],
        ['round-plan', 'precise', 'brand-terra'],
        ['no-function', NO_MODE, 'brand-terra'],
      ] as const) {
        errors.push(await addPick(tx, { function: fn, mode, preset, by: 'admin' }).catch((e: unknown) => e))
      }
      await addPick(tx, { function: 'layer-plan', mode: NO_MODE, preset: 'sol', by: 'admin' })
      const conflict = await addPick(
        tx,
        { function: 'layer-plan', mode: NO_MODE, preset: 'terra', by: 'admin' },
        () => {
          throw new Error('changed meanwhile')
        },
      ).catch((e: Error) => e.message)
      const rows = await tx.select().from(aiPicks).where(eq(aiPicks.function, 'layer-plan')).orderBy(asc(aiPicks.id))
      return { errors, conflict, rows }
    })
    for (const err of res.errors) expect(err).toBeInstanceOf(PickRefused)
    expect(res.conflict).toBe('changed meanwhile')
    expect(res.rows.map((r) => r.preset)).toEqual(['sol'])
  })
})

describe('measured (presetNumbers & presetMeasured)', () => {
  const PRESET: Preset = { model: 'test-model', settings: {}, guess: { cost: 5_000_000n, seconds: 50 } }
  const THREE_DAYS = 3 * 24 * 60 * 60 * 1000

  async function logCalls(
    fn: string,
    name: string,
    calls: { cost: bigint; seconds: number; state?: CallState; requestId?: string; error?: string }[],
    seller = 'openai',
  ) {
    const workspace = newWorkspace()
    const job = await addJob(workspace)
    const first = Date.now() - THREE_DAYS - calls.length * 60_000
    await db.insert(aiCalls).values(
      calls.map(({ cost, seconds, state = 'done', requestId, error }, index) => {
        const startedAt = new Date(first + index * 60_000)
        return {
          id: newId(),
          jobId: job,
          workspaceId: workspace,
          callIndex: index,
          try: 1,
          attempt: 1,
          feature: 'calls',
          function: fn,
          preset: name,
          kind: 'text' as const,
          model: PRESET.model,
          seller,
          state,
          sellerRequestId: requestId ?? null,
          error: error ?? null,
          realCost: cost,
          startedAt,
          endedAt: new Date(startedAt.getTime() + seconds * 1000),
        }
      }),
    )
  }

  it('uses guess when empty, max under 20 done calls, and p95 of latest 200 from 20+ calls', async () => {
    const fn = `test-fn-${newId()}`
    expect(await presetNumbers(db, fn, 'new', PRESET)).toEqual({ cost: 5_000_000n, seconds: 50, calls: 0 })
    await logCalls(fn, 'few', [
      { cost: 1_000_000n, seconds: 12.2 },
      { cost: 3_000_000n, seconds: 30.4 },
    ])
    expect(await presetNumbers(db, fn, 'few', PRESET)).toEqual({ cost: 3_000_000n, seconds: 31, calls: 2 })

    await logCalls(
      fn,
      'many',
      Array.from({ length: 20 }, (_, i) => ({ cost: BigInt(i + 1) * 1_000_000n, seconds: i + 1 })),
    )
    expect(await presetNumbers(db, fn, 'many', PRESET)).toEqual({ cost: 19_000_000n, seconds: 19, calls: 20 })

    await logCalls(fn, 'cap', [
      ...Array.from({ length: 25 }, () => ({ cost: 99_000_000n, seconds: 99 })),
      ...Array.from({ length: 200 }, () => ({ cost: 1_000_000n, seconds: 1 })),
    ])
    expect(await presetMeasured(db, fn, 'cap', PRESET)).toMatchObject({
      cost: 1_000_000n,
      seconds: 1,
      calls: 200,
      done: 225,
    })
  })

  it('filters out failed, unknown, replayed, and non-production sellers and counts cut-offs separately', async () => {
    const fn = `test-fn-${newId()}`
    await logCalls(fn, 'mixed', [
      { cost: 2_000_000n, seconds: 20 },
      { cost: 4_000_000n, seconds: 9.5 },
      { cost: 1_000_000n, seconds: 3, state: 'failed', error: CUT_OFF },
      { cost: 0n, seconds: 1, state: 'failed', error: 'refused: 400' },
      { cost: 0n, seconds: 1, state: 'failed', error: RESUMED },
      { cost: 0n, seconds: 1, state: 'unknown' },
      { cost: 0n, seconds: 1, requestId: 'replayed:round-plan/call-0' },
    ])
    await logCalls(fn, 'mixed', [{ cost: 7_000_000n, seconds: 70 }], 'test-seller')
    expect(await presetMeasured(db, fn, 'mixed', PRESET)).toEqual({
      cost: 4_000_000n,
      seconds: 20,
      calls: 2,
      done: 2,
      cutOffs: 1,
      failures: 1,
    })
  })
})

describe('AI_FUNCTION_DEFS contracts', () => {
  const declared = AI_FUNCTIONS.flatMap((fn) =>
    Object.entries(aiFunctionDef(fn).presets).map(([name, preset]) => ({ fn, name, preset })),
  )

  it('validates naming, positive guesses, lookup helpers, and DB seller pricing for every declared preset', async () => {
    expect(isAiFunction('draft')).toBe(true)
    expect(isAiFunction('flow.draft-fast')).toBe(false)
    expect(() => aiFunctionDef('flow.draft-fast')).toThrow('no AI function')
    expect(defaultPreset('round-plan')).toBe('brand-terra')
    expect(presetOf('round-plan', 'toString')).toBeNull()
    const ming = presetOf('layer-split', 'ming')
    const brandTerra = presetOf('round-plan', 'brand-terra')
    expect(ming && promptHash('layer-split', ming)).toBeNull()
    expect(ming && promptOf('layer-split', ming)).toBeUndefined()
    expect(brandTerra && ceilingOf('round-plan', brandTerra)).toBe(24_000)

    await Promise.all(
      declared.map(async ({ fn, name, preset }) => {
        expect(name, `${fn}/${name}`).toMatch(/^[a-z][a-z0-9-]*$/)
        expect(preset.guess.cost > 0n && preset.guess.seconds > 0, `${fn}/${name}`).toBe(true)
        const pricing = await sellerPricing(db, preset.model, aiFunctionDef(fn).kind, tierOf(preset.settings))
        expect(pricing.priced, `${fn}/${name}`).toBeGreaterThan(0)
      }),
    )
  })
})
