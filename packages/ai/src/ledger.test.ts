// The allowance ledger against Postgres: expiry order, worked example, overrun, concurrency, idempotency, immutability.
import { eq, sql } from 'drizzle-orm'
import { afterEach, describe, expect, it } from 'vitest'

import { aiGrants, aiLedger, aiSettings } from '@dazbee/db'

import { charge, endHold, giveGrant, grantsOf, hold, layerSize, left, usageShare } from './ledger.ts'
import { addGrant, addJob, db, ledgerOf, newWorkspace, RUPEE } from './test-ai.ts'

const touched: string[] = []
function workspace(): string {
  const id = newWorkspace()
  touched.push(id)
  return id
}

const rupees = (n: number) => BigInt(Math.round(n * 1e6))
const holdOn = (ws: string, job: string, cost: bigint) => db.transaction((tx) => hold(tx, { workspace: ws, job, cost }))
const chargeOn = (ws: string, job: string, call: string, cost: bigint) =>
  db.transaction((tx) => charge(tx, { workspace: ws, job, call, cost }))
const endOn = (ws: string, job: string) => db.transaction((tx) => endHold(tx, { workspace: ws, job }))
async function leftOn(ws: string): Promise<Record<string, bigint>> {
  return Object.fromEntries((await grantsOf(db, ws)).map((g) => [g.id, g.left]))
}

afterEach(async () => {
  for (const ws of touched.splice(0)) {
    const rows = await db
      .select({
        id: aiGrants.id,
        sum: sql<string>`"ai_grants"."amount" + coalesce((select sum(l.amount) from ai_ledger l where l.grant_id = "ai_grants"."id"), 0)`,
      })
      .from(aiGrants)
      .where(eq(aiGrants.workspaceId, ws))
    const read = await leftOn(ws)
    for (const row of rows) expect(read[row.id]).toBe(BigInt(row.sum))
  }
})

describe('ledger', () => {
  it('gives grants at current usage rate, draws earliest-expiring live grant, and refuses expired or insufficient holds', async () => {
    const ws = workspace()
    const [settings] = await db.select().from(aiSettings)
    const expired = await addGrant(ws, rupees(100), { days: -1 })
    const later = await giveGrant(db, {
      workspace: ws,
      amount: rupees(20),
      expiresAt: new Date(Date.now() + 60 * 86_400_000),
    })
    const sooner = await addGrant(ws, rupees(10), { days: 10 })
    const job = await addJob(ws)

    expect(await holdOn(ws, job, rupees(30.000001))).toBe(false)
    expect(await ledgerOf(job)).toEqual([])
    expect(await holdOn(ws, job, rupees(15))).toBe(true)
    expect(await leftOn(ws)).toEqual({ [expired]: rupees(100), [sooner]: 0n, [later]: rupees(15) })
    expect(await left(db, ws)).toBe(rupees(15))
    expect((await grantsOf(db, ws)).find((g) => g.id === later)?.usageRate).toBe(settings?.usageRate)

    await endOn(ws, job)
    await endOn(ws, job)
    expect(await left(db, ws)).toBe(rupees(30))
  })

  it('matches the worked example across differing usage rates to the millionth', async () => {
    const ws = workspace()
    const a = await addGrant(ws, rupees(10), { rate: 2n * RUPEE, days: 10 })
    const b = await addGrant(ws, rupees(100), { rate: RUPEE, days: 20 })
    const job = await addJob(ws)
    await holdOn(ws, job, rupees(8))
    expect(await leftOn(ws)).toEqual({ [a]: 0n, [b]: rupees(97) })
    await chargeOn(ws, job, `${job}-1`, rupees(6))
    await endOn(ws, job)
    expect(await ledgerOf(job)).toEqual([
      { grant: a, kind: 'hold', amount: -rupees(10), call: null },
      { grant: b, kind: 'hold', amount: -rupees(3), call: null },
      { grant: a, kind: 'charge', amount: -rupees(10), call: `${job}-1` },
      { grant: b, kind: 'charge', amount: -rupees(1), call: `${job}-1` },
      { grant: a, kind: 'give-back', amount: rupees(10), call: `${job}-1` },
      { grant: b, kind: 'give-back', amount: rupees(1), call: `${job}-1` },
      { grant: b, kind: 'give-back', amount: rupees(2), call: null },
    ])
    expect(await leftOn(ws)).toEqual({ [a]: 0n, [b]: rupees(99) })
  })

  it('draws overruns from subsequent grants and drives the last held grant below zero', async () => {
    const ws = workspace()
    const a = await addGrant(ws, rupees(10), { days: 10 })
    const b = await addGrant(ws, rupees(5), { days: 20 })
    const job = await addJob(ws)
    await holdOn(ws, job, rupees(4))
    await chargeOn(ws, job, `${job}-1`, rupees(20))
    await endOn(ws, job)
    expect(await leftOn(ws)).toEqual({ [a]: -rupees(5), [b]: 0n })
    expect(await left(db, ws)).toBe(0n)
  })

  it('serializes concurrent holds and concurrent charges safely', async () => {
    const ws1 = workspace()
    await addGrant(ws1, rupees(100))
    const held = await Promise.all([
      holdOn(ws1, await addJob(ws1), rupees(60)),
      holdOn(ws1, await addJob(ws1), rupees(60)),
    ])
    expect(held.filter(Boolean)).toHaveLength(1)
    expect(await left(db, ws1)).toBe(rupees(40))

    const ws2 = workspace()
    const a = await addGrant(ws2, rupees(10), { days: 10 })
    const b = await addGrant(ws2, rupees(100), { days: 20 })
    const job = await addJob(ws2)
    await Promise.all([chargeOn(ws2, job, `${job}-1`, rupees(8)), chargeOn(ws2, job, `${job}-2`, rupees(8))])
    expect(await leftOn(ws2)).toEqual({ [a]: 0n, [b]: rupees(94) })
  })

  it('charges each call at most once and enforces ledger row immutability in Postgres', async () => {
    const ws = workspace()
    const grant = await addGrant(ws, rupees(100))
    const job = await addJob(ws)
    await holdOn(ws, job, rupees(10))
    expect(await chargeOn(ws, job, `${job}-1`, rupees(3))).toBe(true)
    expect(await chargeOn(ws, job, `${job}-1`, rupees(3))).toBe(false)
    await endOn(ws, job)
    expect(await leftOn(ws)).toEqual({ [grant]: rupees(97) })
    await expect(db.update(aiLedger).set({ amount: 0n }).where(eq(aiLedger.jobId, job))).rejects.toThrow()
    await expect(db.delete(aiLedger).where(eq(aiLedger.jobId, job))).rejects.toThrow()
  })

  it('computes layerSize from first live grant with balance and usageShare across live grants', async () => {
    const ws = workspace()
    expect(await layerSize(db, ws)).toBe(512)
    expect(await usageShare(db, ws)).toBe(1)
    const soon = new Date(Date.now() + 10 * 86_400_000)
    const later = new Date(Date.now() + 20 * 86_400_000)
    await giveGrant(db, { workspace: ws, amount: rupees(5), expiresAt: new Date(Date.now() - 1000), layerSize: 1024 })
    await giveGrant(db, { workspace: ws, amount: rupees(5), expiresAt: soon, layerSize: 512 })
    await giveGrant(db, { workspace: ws, amount: rupees(5), expiresAt: later, layerSize: 1024 })
    expect(await layerSize(db, ws)).toBe(512)
    const job = await addJob(ws)
    await holdOn(ws, job, rupees(5))
    expect(await layerSize(db, ws)).toBe(1024)
    expect(await usageShare(db, ws)).toBe(0.5)
  })
})
