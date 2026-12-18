// Convergence and undo in random multi-tab sessions over the sync simulator: concurrent edits,
// undo/redo, drops, short catch-up logs, storage faults/restarts/folds, reloads, long queues,
// derived-value follow-ups, and live previews. SIM_SEEDS runs deep sweeps on demand.
import { describe, expect, it } from 'vitest'

import { linkedDesign } from '../test-design.ts'
import { walkSeeds } from '../test-walk.ts'
import type { Client } from './client.ts'
import { DesignState } from './state.ts'
import { openSim, type Sim } from './test-sim.ts'
import { groupHeights, randomEdit, staleGroups, withGroupHeights, writeDerived } from './test-sim-edits.ts'

interface Run {
  tabs: number
  rounds: number
  maxDelay: number
  undo: boolean
  drops: boolean
  logChangeSets?: number
  checkEach?: boolean
  storage?: boolean
  reloads?: boolean
  derived?: { followUps: boolean }
  previews?: boolean
}

const STORAGE = { lostWrite: 0.04, crashAfterStore: 0.04, maxLatency: 6 }

async function run(seed: number, r: Run): Promise<Sim> {
  const sim = await openSim({
    tabs: r.tabs,
    seed,
    maxDelay: r.maxDelay,
    design: r.derived ? withGroupHeights(linkedDesign()) : linkedDesign(),
    limits: r.logChangeSets === undefined ? {} : { logChangeSets: r.logChangeSets },
    checkEach: r.checkEach ?? true,
    ...(r.storage ? { storage: { ...STORAGE, foldEntries: 2 + (seed % 5) } } : {}),
    ...(r.derived?.followUps ? { recompute: groupHeights } : {}),
    ...(r.reloads ? { tabCopies: true } : {}),
  })
  let made = 0
  const names: (string | undefined)[] = []
  const kit = (i: number) => ({ dice: sim.dice, newId: () => `t${i}-${++made}` })
  const tab = (i: number) => sim.tabs[i] as Client
  const endOpen = (i: number) => {
    if (tab(i).stepOpen()) sim.send(i, tab(i).end(names[i] ?? 'edit'))
  }
  const editIn = (i: number) => {
    const c = tab(i)
    const before = r.derived ? DesignState.fromRecords(c.working().toRecords()) : undefined
    const name = randomEdit(c, kit(i))
    if (before) writeDerived(c, before, groupHeights)
    const preview = r.previews && sim.dice.chance(0.7) ? c.preview() : undefined
    if (preview) sim.send(i, [preview])
    return name
  }
  for (let round = 0; round < r.rounds; round++) {
    const i = sim.dice.below(r.tabs)
    const c = tab(i)
    const roll = sim.dice.below(14)
    if (r.undo && roll < 3) {
      endOpen(i)
      sim.send(i, roll < 2 ? c.undo() : c.redo())
    } else if (r.drops && roll === 3) {
      if (sim.isOnline(i)) sim.disconnect(i)
      else sim.reconnect(i)
    } else if (roll === 4 || c.stepOpen()) {
      const next = c.stepOpen() ? sim.dice.below(4) : 3
      if (next === 0) sim.send(i, c.cancel())
      else if (next === 1) endOpen(i)
      else if (c.stepOpen()) editIn(i)
      else {
        c.open()
        names[i] = editIn(i)
      }
    } else {
      c.open()
      const name = editIn(i) ?? 'edit'
      sim.send(i, c.end(sim.dice.chance(0.1) ? null : name))
    }
    if (r.storage && sim.dice.chance(0.03)) await sim.restart(sim.dice.chance(0.5))
    if (r.reloads && sim.dice.chance(0.05)) sim.reload(sim.dice.below(r.tabs))
    for (let n = sim.dice.below(4); n > 0; n--) await sim.step()
  }
  for (const i of sim.tabs.keys()) {
    endOpen(i)
    sim.reconnect(i)
  }
  await sim.settle()
  const differs = sim.converged()
  if (differs !== undefined) throw new Error(`seed ${seed}: ${differs}`)
  if (sim.violations.length > 0) throw new Error(`seed ${seed}: ${sim.violations.join('\n')}`)
  const stale = r.derived?.followUps ? staleGroups(sim.design()) : []
  if (stale.length > 0) throw new Error(`seed ${seed}: stale groups ${stale.join(', ')}`)
  return sim
}

function sweepRun(seed: number): Run {
  return {
    tabs: 2 + (seed % 3),
    rounds: 80,
    maxDelay: 1 + (seed % 15),
    undo: true,
    drops: seed % 2 === 0,
    ...(seed % 3 === 0 ? { logChangeSets: 1 + (seed % 5) } : {}),
    checkEach: process.env.SIM_CHECK_EACH === '1',
    storage: seed % 5 === 1 || seed % 5 === 3,
    reloads: seed % 5 === 3 || seed % 5 === 4,
    derived: { followUps: true },
    previews: seed % 5 === 1 || seed % 5 === 4,
  }
}

describe('random sync sessions', () => {
  it('converge with concurrent edits, undo/redo, drops, and short logs', { timeout: 30_000 }, async () => {
    let [undos, wholeDesigns] = [0, 0]
    for (const seed of [1, 20, 21]) {
      const sim = await run(seed, { tabs: 3, rounds: 50, maxDelay: 10, undo: true, drops: true, logChangeSets: 4 })
      undos += sim.counts.undos
      wholeDesigns += sim.counts.wholeDesigns
    }
    expect(undos).toBeGreaterThan(10)
    expect(wholeDesigns).toBeGreaterThan(0)
  })

  it(
    'converge through storage faults, restarts, folds, reloads, and previews with nothing lost or duplicated',
    { timeout: 30_000 },
    async () => {
      let [restarts, folds, reloads, previews] = [0, 0, 0, 0]
      for (const seed of [60, 61, 80]) {
        const sim = await run(seed, {
          tabs: 3,
          rounds: 60,
          maxDelay: 10,
          undo: true,
          drops: true,
          logChangeSets: 4,
          storage: true,
          reloads: true,
          derived: { followUps: true },
          previews: true,
          checkEach: true,
        })
        restarts += sim.counts.restarts
        folds += sim.counts.folds
        reloads += sim.counts.reloads
        previews += sim.counts.previews
      }
      expect(restarts).toBeGreaterThan(0)
      expect(folds).toBeGreaterThan(0)
      expect(reloads).toBeGreaterThan(0)
      expect(previews).toBeGreaterThan(10)
    },
  )

  it('converges when an offline tab returns with a paced queue past burst', { timeout: 30_000 }, async () => {
    const sim = await openSim({ tabs: 2, seed: 1, maxDelay: 5, design: linkedDesign() })
    const a = sim.tabs[0] as Client
    sim.disconnect(0)
    const count = 250
    for (let n = 0; n < count; n++) {
      a.open()
      a.write({ op: 'set', value: { part: 'layer', id: 'title', key: 'name' }, to: `Offline ${n}` })
      sim.send(0, a.end('rename'))
    }
    sim.reconnect(0)
    await sim.settle()
    expect([sim.converged(), sim.violations, sim.design().get('layer', 'title')?.name, sim.counts.mostPaced]).toEqual([
      undefined,
      [],
      `Offline ${count - 1}`,
      count,
    ])
  })

  it(
    'eliminates stale derived group heights with follow-ups and exposes them without follow-ups',
    { timeout: 30_000 },
    async () => {
      const r: Run = { tabs: 3, rounds: 70, maxDelay: 12, undo: true, drops: false }
      let stale = 0
      for (const seed of [100, 101, 102]) {
        await run(seed, { ...r, derived: { followUps: true } })
        stale += staleGroups((await run(seed, { ...r, derived: { followUps: false } })).design()).length
      }
      expect(stale).toBeGreaterThan(0)
    },
  )

  const swept = walkSeeds([], 'SIM_SEEDS')
  it.runIf(swept.length > 0)('converge for every seed in SIM_SEEDS', { timeout: 3_600_000 }, async () => {
    const failures: string[] = []
    for (const seed of swept) {
      try {
        await run(seed, sweepRun(seed))
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error)
        failures.push(msg.startsWith('seed') ? msg : `seed ${seed}: ${msg}`)
      }
    }
    expect(failures).toEqual([])
  })
})
