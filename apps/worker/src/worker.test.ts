// Consolidated worker integration & contract tests on real pg-boss, Postgres, and S3 storage:
// calls job lifecycle (happy path, 503/402 failover, cancel, graceful stop, crash recovery, permanent fail,
// Reviewer & spending-stop refusal, overlapping attempt idempotency), workspace storage tenant isolation,
// and flow round execution, sweep, and legacy/missing job safety.
import { createHash, randomUUID } from 'node:crypto'

import { eq, sql } from 'drizzle-orm'
import { describe, expect, it, vi } from 'vitest'

import { cancelJob, endJob, ensureQueue, readJob, saveJob, startAttempt, sweepJobs, useSeller } from '@dazbee/ai'
import { testSeller } from '@dazbee/ai/test-sellers'
import { aiCalls, aiJobs, aiPrices, aiSettings, assets, brands, newId } from '@dazbee/db'
import type { CallsInput, RoundInput, RoundPlanAnswer } from '@dazbee/schema'
import { originalKey, temporaryFolder } from '@dazbee/storage'

import { removeSweptTemporary, runAttempt, startCallsWorker, workspaceFiles } from './calls-job.ts'
import { startFlowWorker } from './flow-job.ts'
import { type JobWorker, limiter } from './job-worker.ts'
import {
  callsInputOf,
  callsOf,
  crashingWorker,
  crashQueue,
  db,
  expectSettled,
  jobRow,
  memberOf,
  newBoss,
  newQueue,
  newSeller,
  saveBoss,
  storage,
  waitForJob,
} from './test-worker.ts'

async function worker(queue: string, options: { jobsAtOnce?: number } = {}) {
  const boss = await newBoss()
  const steps = await startCallsWorker({ db, boss, storage, queue, callLimit: 8, cancelCheckMs: 100, ...options })
  return { boss, steps }
}

async function saveCalls(who: { workspace: string; member: string }, queue: string, input: CallsInput) {
  const boss = await saveBoss()
  const saved = await db.transaction((tx) => saveJob(tx, boss, { ...who, kind: 'calls', input, queue }))
  if (!saved.ok) throw new Error(`refused: ${saved.refusal}`)
  return saved.job
}

async function saveRound(who: { workspace: string; member: string }, queue: string, input: RoundInput) {
  const boss = await saveBoss()
  const saved = await db.transaction((tx) => saveJob(tx, boss, { ...who, kind: 'round', input, queue }))
  if (!saved.ok) throw new Error(`refused: ${saved.refusal}`)
  return saved.job
}

const stopAll = (...workers: { steps: JobWorker }[]) => Promise.all(workers.map((w) => w.steps.stop('graceful', 1000)))

const someDone = (job: string) =>
  vi.waitFor(async () => expect((await callsOf(job)).some((c) => c.state === 'done')).toBe(true), { timeout: 15_000 })

const PLAN: RoundPlanAnswer = {
  brand: 'Calm. Facts: "Harbour Coffee"',
  ads: (['hero product shot', 'offer card', 'editorial lifestyle', 'review card'] as const).map((kind, i) => ({
    kind,
    shows_product: i !== 3,
    idea: 'An idea.',
    arrangement: 'The cup at the left.',
    picture: 'The cup.',
    prompt: `Ad number ${i + 1}.`,
  })),
}

const PNG = Uint8Array.from(
  Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
    'base64',
  ),
)

async function brandOf() {
  const who = await memberOf()
  const brand = `brand-${newId()}`
  await db.insert(brands).values({ id: brand, workspaceId: who.workspace, name: 'Harbour Coffee' })
  const product = originalKey(who.workspace, createHash('sha256').update(PNG).digest('hex'))
  await storage.put(product, PNG, 'image/png')
  return { ...who, brand, product }
}

function roundOf(who: Awaited<ReturnType<typeof brandOf>>): RoundInput {
  const frame = () => ({ frameId: newId(), pictureLayerId: newId() })
  return {
    brandId: who.brand,
    designId: `design-${newId()}`,
    briefId: `brief-${newId()}`,
    sectionId: newId(),
    frames: [frame(), frame(), frame(), frame()],
    words: 'Harbour Coffee, fresh every morning',
    pictures: [who.product],
    size: { width: 1080, height: 1080 },
    brand: { name: 'Harbour Coffee', colors: [], fonts: [], voice: '' },
  }
}

async function roundSeller() {
  const seller = newSeller('flow')
  const picture = { bytes: PNG, type: 'image/png', width: 1, height: 1 }
  const plan = { answer: { kind: 'text' as const, text: JSON.stringify(PLAN), json: PLAN } }
  const draft = { answer: { kind: 'pictures' as const, pictures: [picture] } }
  const adapter = testSeller(seller, [plan, draft, draft, draft, draft])
  for (const model of ['gpt-6.1-terra', 'gpt-image-2.5-sunburst']) {
    await db.insert(aiPrices).values(
      (['input-token', 'output-token'] as const).map((unit) => ({
        seller,
        model,
        unit,
        currency: 'USD',
        pricePerMillion: 1_000_000n,
      })),
    )
  }
  return adapter
}

describe('startCallsWorker', () => {
  it('runs a job to completion: output stored, each call charged once, hold refunded', async () => {
    const queue = newQueue()
    const who = await memberOf()
    const input = await callsInputOf([testSeller(newSeller('a'))], 3)
    const one = await worker(queue)
    const job = await saveCalls(who, queue, input)
    const done = await waitForJob(job, 'done')
    expect(done.output).toEqual({ outputs: Array(3).fill({ kind: 'text', text: 'test answer' }) })
    expect((await callsOf(job)).map((c) => c.state)).toEqual(['done', 'done', 'done'])
    await expectSettled(job, who.workspace)
    await stopAll(one)
  })

  it('fails over across 503 and 402 sellers to a backup seller, charging only the call that succeeded', async () => {
    const queue = newQueue()
    const who = await memberOf()
    const flaky = testSeller(newSeller('a'), [{ fail: 503 }, { fail: 503 }])
    const broke = testSeller(newSeller('b'), [{ fail: 402 }])
    const backup = testSeller(newSeller('c'))
    const input = await callsInputOf([flaky, broke, backup])
    const one = await worker(queue)
    const job = await saveCalls(who, queue, input)
    await waitForJob(job, 'done')
    expect((await callsOf(job)).map((c) => [c.seller, c.state])).toEqual([
      [flaky.seller, 'failed'],
      [flaky.seller, 'failed'],
      [broke.seller, 'failed'],
      [backup.seller, 'done'],
    ])
    await expectSettled(job, who.workspace)
    await stopAll(one)
  })

  it('stops a cancelled job mid-flight, keeping completed calls charged and refunding the rest', async () => {
    const queue = newQueue()
    const who = await memberOf()
    const seller = testSeller(newSeller('a'), [{ afterMs: 0 }], { afterMs: 2_000, timeoutMs: 20_000 })
    const input = await callsInputOf([seller], 4)
    const one = await worker(queue)
    const job = await saveCalls(who, queue, input)
    await someDone(job)
    expect(await cancelJob(db, who.workspace, job)).toBe(true)
    await waitForJob(job, 'cancelled')
    const states = (await callsOf(job)).map((c) => c.state)
    expect(states).toContain('done')
    expect(states).toContain('unknown')
    expect(states).not.toContain('failed')
    await expectSettled(job, who.workspace)
    await stopAll(one)
  })

  it('re-enqueues a job on graceful stop so a second worker finishes it with no retry spent', async () => {
    const queue = newQueue()
    const who = await memberOf()
    const seller = testSeller(newSeller('a'), [{ afterMs: 0 }], { afterMs: 1_500, timeoutMs: 20_000 })
    const input = await callsInputOf([seller], 3)
    const first = await worker(queue)
    const job = await saveCalls(who, queue, input)
    await someDone(job)
    const sent = (await jobRow(job)).queueJobId ?? ''
    await first.steps.stop('graceful', 500)
    const second = await worker(queue)
    const [original] = await second.boss.findJobs(queue, { id: sent })
    expect(original?.state).toBe('completed')
    const done = await waitForJob(job, 'done')
    expect(done.attempt).toBe(2)
    expect(done.queueJobId).not.toBe(sent)
    await expectSettled(job, who.workspace)
    await stopAll(second)
  })

  it('finishes a job on a second worker after the first process crashes mid-job, charging each call once', async () => {
    const queue = newQueue()
    const who = await memberOf()
    const boss = await saveBoss()
    await crashQueue(boss, queue)
    const seller = testSeller(newSeller('a'), [], { afterMs: 1_000, timeoutMs: 20_000 })
    const input = await callsInputOf([seller], 4)
    const crashing = await crashingWorker(queue, input.calls[0]?.function ?? '', seller.seller, 1_000)
    const job = await saveCalls(who, queue, input)
    await someDone(job)
    await crashing.kill()
    const second = await worker(queue)
    const done = await waitForJob(job, 'done', 60_000)
    expect(done.attempt).toBe(2)
    await expectSettled(job, who.workspace)
    await stopAll(second)
  })

  it('fails permanently on 400 with no pg-boss retry, and refuses Reviewer or spending-stop jobs', async () => {
    const queue = newQueue()
    const boss = await saveBoss()
    const reviewer = await memberOf('reviewer')
    const input = await callsInputOf([testSeller(newSeller('a'), [{ fail: 400 }])])
    expect(await db.transaction((tx) => saveJob(tx, boss, { ...reviewer, kind: 'calls', input }))).toEqual({
      ok: false,
      refusal: 'not-allowed',
    })

    const who = await memberOf()
    const refused = await db
      .transaction(async (tx) => {
        const [settings] = await tx.select().from(aiSettings)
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
          realCost: settings?.spendingStop ?? 0n,
        })
        const result = await saveJob(tx, boss, { ...who, kind: 'calls', input })
        throw Object.assign(new Error('roll back'), { result })
      })
      .catch((error: { result?: unknown }) => error.result)
    expect(refused).toEqual({ ok: false, refusal: 'stopped' })
    expect(await db.select().from(aiCalls).where(eq(aiCalls.jobId, 'spent'))).toEqual([])

    const one = await worker(queue)
    const job = await saveCalls(who, queue, input)
    const failed = await waitForJob(job, 'failed')
    expect(failed.error).toMatch(/refused/)
    expect(failed.attempt).toBe(1)
    await vi.waitFor(async () => {
      const [queued] = await one.boss.findJobs(queue, { id: failed.queueJobId ?? '' })
      expect(queued?.state).toBe('completed')
    })
    await expectSettled(job, who.workspace)
    await stopAll(one)
  })

  it('charges each call once when two attempts of one job overlap', async () => {
    const queue = newQueue()
    const who = await memberOf()
    const input = await callsInputOf([testSeller(newSeller('a'), [], { afterMs: 500, timeoutMs: 20_000 })], 3)
    const first = await worker(queue)
    const job = await saveCalls(who, queue, input)
    await waitForJob(job, 'running')
    const boss = await saveBoss()
    const second = await startAttempt(db, boss, { job, queue, queueJobId: (await jobRow(job)).queueJobId ?? '' })
    if (!second.make) throw new Error('the second attempt did not start')
    const outputs = await runAttempt({ db, storage }, limiter(8), {
      job,
      workspace: who.workspace,
      attempt: second.attempt,
      input,
      signal: new AbortController().signal,
    })
    expect(await endJob(db, job, second.attempt, { state: 'done', output: { outputs } })).toBe(true)
    await vi.waitFor(async () => expect((await callsOf(job)).every((c) => c.state !== 'running')).toBe(true), {
      timeout: 15_000,
    })
    await expectSettled(job, who.workspace)
    await stopAll(first)
  })
})

describe('workspaceFiles', () => {
  it('enforces tenant isolation, SHA-256 deduplication, path-traversal defense, and temporary folder cleanup', async () => {
    const workspace = `ws-${newId()}`
    const other = `ws-${newId()}`
    const files = workspaceFiles(storage, workspace)
    const bytes = new TextEncoder().encode(`picture ${newId()}`)
    const key = await files.save(bytes, 'image/png')
    expect(key).toMatch(new RegExp(`^workspaces/${workspace}/originals/[0-9a-f]{64}$`))
    expect(await files.save(bytes, 'image/png')).toBe(key)
    expect(await files.read(key)).toEqual(bytes)
    await expect(workspaceFiles(storage, other).read(key)).rejects.toThrow('not the workspace’s')

    const theirs = await workspaceFiles(storage, other).save(bytes, 'image/png')
    const sha = theirs.slice(theirs.lastIndexOf('/') + 1)
    for (const bad of [theirs, `workspaces/${workspace}/../${other}/originals/${sha}`]) {
      await expect(files.remove(bad)).rejects.toThrow('not one of the workspace’s originals')
    }
    expect(await storage.exists(theirs)).toBe(true)

    const tempA = await files.saveTemporary('job-a', bytes, 'image/jpeg')
    const tempB = await files.saveTemporary('job-b', bytes, 'image/jpeg')
    await expect(files.removeTemporary('../originals')).rejects.toThrow('not one')
    await files.removeTemporary('job-a')
    expect(await storage.exists(tempA)).toBe(false)
    expect(await storage.exists(tempB)).toBe(true)
    expect(await storage.exists(key)).toBe(true)
    await files.remove(key)
    expect(await storage.exists(key)).toBe(false)
  })
})

describe('startFlowWorker', () => {
  it('runs a round to done: stores four pictures in workspace originals as deduplicated brand assets and settles', async () => {
    const queue = newQueue()
    const who = await brandOf()
    const seller = await roundSeller()
    useSeller(seller)
    const boss = await newBoss()
    const flow = await startFlowWorker({ db, boss, storage, queue, callLimit: 8, sellers: [seller.seller] })
    const job = await saveRound(who, queue, roundOf(who))
    const done = await waitForJob(job, 'done', 20_000)

    expect({ state: done.state, error: done.error, output: done.output }).toEqual({
      state: 'done',
      error: null,
      output: null,
    })
    const calls = (await readJob(db, who.workspace, job))?.calls ?? []
    const pictures = calls.flatMap((c) => (c.state === 'done' && c.output.kind === 'pictures' ? c.output.pictures : []))
    expect(pictures).toHaveLength(4)
    for (const picture of pictures) {
      expect(picture.key.startsWith(`workspaces/${who.workspace}/`)).toBe(true)
      expect(await storage.exists(picture.key)).toBe(true)
      expect(picture.assetId).toBeTruthy()
    }
    const recorded = await db.select().from(assets).where(eq(assets.brandId, who.brand))
    expect(recorded.map((asset) => [asset.id, asset.tags])).toEqual([[pictures[0]?.assetId, ['ai']]])
    await expectSettled(job, who.workspace)
    await flow.stop('graceful', 1000)
  })

  it('handles missing/legacy job rows without retrying, and sweeps lost pg-boss jobs with hold refund and temp cleanup', async () => {
    const boss = await newBoss()
    const who = await brandOf()

    // 1. Sweep lost pg-boss job -> fails job, refunds hold, deletes leftover temporary files
    const sweepQ = newQueue()
    await ensureQueue(boss, sweepQ)
    const sweptJob = await saveRound(who, sweepQ, roundOf(who))
    const leftTemp = `${temporaryFolder(who.workspace, sweptJob)}${randomUUID()}`
    await storage.put(leftTemp, PNG, 'image/png')
    const [sweptQueued] = await boss.findJobs(sweepQ, {})
    await boss.deleteJob(sweepQ, sweptQueued?.id ?? '')
    expect(await sweepJobs(db, boss, sweepQ, removeSweptTemporary(storage))).toBe(1)
    expect((await waitForJob(sweptJob, 'failed')).error).toBe('its worker was lost')
    expect(await storage.exists(leftTemp)).toBe(false)
    await expectSettled(sweptJob, who.workspace)

    // 2. Missing AI job row + legacy unknown kind row complete/fail cleanly with 0 retries
    const edgeQ = newQueue()
    await ensureQueue(boss, edgeQ)
    const goneJob = await saveRound(who, edgeQ, roundOf(who))
    const { queueJobId: goneQueueId } = await jobRow(goneJob)
    await db.delete(aiJobs).where(eq(aiJobs.id, goneJob))

    const legacyJob = newId()
    const legacyQueueId = randomUUID()
    await db.execute(
      sql`insert into ai_jobs (id, workspace_id, member_id, kind, state, input, queue, queue_job_id)
          values (${legacyJob}, ${who.workspace}, ${who.member}, 'image', 'waiting', ${JSON.stringify({ brandId: who.brand, words: 'Hills', ratio: 'wide' })}::jsonb, ${edgeQ}, ${legacyQueueId})`,
    )
    await boss.send(edgeQ, { job: legacyJob }, { id: legacyQueueId })

    const flow = await startFlowWorker({ db, boss, storage, queue: edgeQ, callLimit: 8 })
    const goneQueued = await vi.waitFor(
      async () => {
        const [found] = await boss.findJobs(edgeQ, { id: goneQueueId ?? '' })
        if (found?.state !== 'completed') throw new Error(`pg-boss job is ${found?.state}`)
        return found
      },
      { timeout: 20_000, interval: 100 },
    )
    expect(goneQueued.retryCount).toBe(0)
    const legacyEnded = await waitForJob(legacyJob, 'failed')
    expect(legacyEnded.error).toContain('unknown job kind image')
    const [legacyQueued] = await boss.findJobs(edgeQ, { id: legacyQueueId })
    expect(legacyQueued?.retryCount).toBe(0)
    await flow.stop('graceful', 1000)
  })
})
