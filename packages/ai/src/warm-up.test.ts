// The layer split's warm-up after a deploy, on a stand-in seller: it splits until a container starts from a
// snapshot, logs each call as the feature `deploy-warm-up` at the migration's prices, and stops at a failure.
import { asc, eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'

import { aiCalls, newId } from '@dazbee/db'
import type { CallTiming } from '@dazbee/schema'

import { priceUsage } from './price-list.ts'
import type { SellerAdapter, SellerRequest } from './sellers/seller.ts'
import { db } from './test-ai.ts'
import { WARM_UP_CALLS, WARM_UP_PAUSE_MS, warmUpLayerSplit } from './warm-up.ts'

/** A seller whose calls answer with each of `timings` in turn, or fail with `fail` once they run out. */
function fakeSeller(timings: CallTiming[], fail?: Error) {
  const seen: SellerRequest[] = []
  const seller: SellerAdapter = {
    seller: 'modal',
    resumable: true,
    call: async (request) => {
      seen.push(request)
      const timing = timings[seen.length - 1]
      if (!timing) throw fail ?? new Error('no more answers')
      await request.keepRequestId(`fc-${seen.length}`)
      const seconds = (timing.startSeconds ?? 0) + timing.workSeconds + (timing.waitSeconds ?? 0)
      return {
        output: { kind: 'layers', layers: [], gpuSeconds: timing.workSeconds },
        usage: { 'gpu-second': seconds, 'cpu-core-second': seconds * 4, 'memory-gib-second': seconds * 32 },
        timing,
      }
    },
  }
  return { seller, seen }
}

const rowsOf = (label: string) =>
  db.select().from(aiCalls).where(eq(aiCalls.jobId, label)).orderBy(asc(aiCalls.callIndex))

describe('warmUpLayerSplit', () => {
  it('splits a plain picture at 512 px until a container starts from a snapshot, logging each call on its own', async () => {
    const label = `deploy-${newId()}`
    const writing = { startSeconds: 150, workSeconds: 5, waitSeconds: 5 }
    const restored = { startSeconds: 30, workSeconds: 5, waitSeconds: 5 }
    const { seller, seen } = fakeSeller([writing, writing, restored, restored])
    const calls = await warmUpLayerSplit(db, seller, label, { pauseMs: 0 })

    expect(calls.map((c) => c.timing)).toEqual([writing, writing, restored])
    expect(seen.map((r) => r.input)).toEqual(Array(3).fill({ kind: 'layer-split', picture: 'warm-up', size: 512 }))
    expect((await seen[0]?.readPicture('warm-up'))?.byteLength).toBeGreaterThan(0)
    const rows = await rowsOf(label)
    expect(rows.map((r) => [r.callIndex, r.feature, r.function, r.preset, r.state, r.sellerRequestId])).toEqual([
      [1, 'deploy-warm-up', 'layer-split', 'warm-up', 'done', 'fc-1'],
      [2, 'deploy-warm-up', 'layer-split', 'warm-up', 'done', 'fc-2'],
      [3, 'deploy-warm-up', 'layer-split', 'warm-up', 'done', 'fc-3'],
    ])
    const first = rows[0]
    if (!first?.usage) throw new Error('no usage logged')
    const priced = await priceUsage(db, 'modal', first.model, first.usage)
    expect([first.realCost, first.chargeCost, first.chargedAt, first.timing]).toEqual([
      priced.realCost,
      0n,
      null,
      writing,
    ])
    expect(calls[0]?.realCost).toBe(priced.realCost)
  })

  it('stops after its most calls when no container starts from a snapshot', async () => {
    const label = `deploy-${newId()}`
    const writing = { startSeconds: 150, workSeconds: 5, waitSeconds: 5 }
    const { seller } = fakeSeller(Array(WARM_UP_CALLS + 2).fill(writing))
    expect(await warmUpLayerSplit(db, seller, label, { pauseMs: 0 })).toHaveLength(WARM_UP_CALLS)
  })

  it('logs a failed call as failed, with why, and ends with its error', async () => {
    const label = `deploy-${newId()}`
    const writing = { startSeconds: 150, workSeconds: 5, waitSeconds: 5 }
    const { seller } = fakeSeller([writing], new Error('the app is not deployed'))
    await expect(warmUpLayerSplit(db, seller, label, { pauseMs: 0 })).rejects.toThrow('the app is not deployed')
    expect((await rowsOf(label)).map((r) => [r.state, r.error, r.realCost])).toEqual([
      ['done', null, expect.any(BigInt)],
      ['failed', 'the app is not deployed', null],
    ])
  })

  it('waits long enough between calls for the last container to have stopped, which Modal kept 18 s once', () => {
    expect(WARM_UP_PAUSE_MS).toBeGreaterThanOrEqual(30_000)
  })
})
