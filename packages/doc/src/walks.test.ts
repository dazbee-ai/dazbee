// Randomized single-tab undo walk and multi-tab sync walks (plus targeted multi-tab regressions).
// Env overrides `WALK_SEEDS` / `TABS_SEEDS` / `WALK_STEPS` still work for deep fuzzing.
import { describe, expect, it, vi } from 'vitest'

import type { Design, DesignInput } from '@dazbee/schema'

import type { Session } from './session.ts'
import { readDesign } from './store.ts'
import { registerBuggyCommands } from './test-commands.ts'
import { kindsDesign, linkedDesign, sectionedDesign, testDesign } from './test-design.ts'
import { restartIds } from './test-ids.ts'
import { expectFullRead } from './test-invariants.ts'
import {
  closeTabs,
  deliver,
  endChecks,
  openTabs,
  quiesce,
  readChecks,
  type SimTab,
  TAB_STEPS,
  tabsOn,
  tabsWalk,
  takeTabStep,
} from './test-tabs.ts'
import {
  differenceOf,
  FAULT_STEPS,
  openTab,
  SESSION_STEPS,
  stepsOf,
  type Tab,
  takeSessionStep,
  type Walk,
  walk,
  walkSeeds,
  walkSteps,
} from './test-walk.ts'

vi.mock('nanoid', () => import('./test-ids.ts'))

interface OneTab extends Tab {
  start: Design
  done: { before: Design; after: Design }[]
  undone: { before: Design; after: Design }[]
}

const DESIGNS: readonly (() => DesignInput)[] = [kindsDesign, linkedDesign, testDesign, sectionedDesign]
const WALK_TIMEOUT = 60_000
const TABS_SEEDS = walkSeeds([], 'TABS_SEEDS')

function expectSame(actual: Design, expected: Design, what: string) {
  const diff = differenceOf(actual, expected)
  if (diff) throw new Error(`${what}: ${diff}`)
}

function stepOn(tab: OneTab, kind: string, take: () => void) {
  const before = readDesign(tab.store)
  take()
  const after = readDesign(tab.store)
  expectFullRead(tab.session, tab.store)
  if (kind === 'undo' || kind === 'redo') {
    const [from, to, lands] =
      kind === 'undo' ? ([tab.done, tab.undone, 'before'] as const) : ([tab.undone, tab.done, 'after'] as const)
    const step = from.pop()
    expectSame(after, step ? step[lands] : before, `${kind} mismatch`)
    if (step) to.push(step)
    return
  }
  if (differenceOf(after, before) === undefined) return
  tab.undone.length = 0
  tab.done.push({ before, after })
}

const oneTab: Walk<OneTab> = {
  kinds: { ...SESSION_STEPS, ...FAULT_STEPS },
  open: (seed) => {
    const make = DESIGNS[seed % DESIGNS.length]
    if (!make) throw new Error('missing design factory')
    const tab = openTab(make())
    return { ...tab, start: readDesign(tab.store), done: [], undone: [] }
  },
  take: (tab, step, say) => stepOn(tab, step.kind, () => takeSessionStep(tab, step, say)),
  end: (tab) => {
    const end = readDesign(tab.store)
    const kept = tab.undone.length
    for (let n = 0; tab.session.canUndo(); n++) {
      if (n > 10_000) throw new Error('undo loop')
      stepOn(tab, 'undo', () => tab.session.undo())
    }
    expectSame(readDesign(tab.store), tab.start, 'undo all != start')
    while (tab.undone.length > kept) stepOn(tab, 'redo', () => tab.session.redo())
    expectSame(readDesign(tab.store), end, 'redo all != end')
  },
  close: ({ session }) => session.destroy(),
}

describe('single-tab undo walk', () => {
  registerBuggyCommands()

  it.each(walkSeeds([0, 1, 2, 3]))(
    'holds invariants after every step and round-trips undo-all/redo-all (seed %i)',
    (seed) => walk(oneTab, seed, walkSteps(50)),
    WALK_TIMEOUT,
  )
})

describe('multi-tab sync walks and regressions', () => {
  registerBuggyCommands()

  it('rolls back a refused batch alone, and keeps earlier writes inside an outer gesture with fitted text', async () => {
    const refusedBatch = (session: Session) =>
      expect(() =>
        session.batch(() => {
          session.run('text.fit', { id: 'headline', width: 120, height: 48 })
          session.run('node.reshape', { id: 'headline', d: 'M0 0L40 0L20 30Z', dx: 3, dy: 4, width: 40, height: 30 })
        }),
      ).toThrow('not a path')

    restartIds()
    const w1 = await tabsOn(testDesign(), 2)
    try {
      const { session } = w1.tabs[1] as SimTab
      const was = session.design().nodes.headline
      refusedBatch(session)
      expect([session.design().nodes.headline, session.canUndo()]).toEqual([was, false])
      await quiesce(w1)
    } finally {
      closeTabs(w1)
    }

    restartIds()
    const w2 = await tabsOn(testDesign(), 2)
    try {
      const { session } = w2.tabs[1] as SimTab
      const gesture = session.beginGesture()
      refusedBatch(session)
      gesture.end()
      expect(session.design().nodes.headline?.props).toMatchObject({ width: 120, height: 604.8 })
      await quiesce(w2)
    } finally {
      closeTabs(w2)
    }
  })

  it('handles unheard frame-delete catch-up (seed 4152) and untracked group delete across tabs (seed 4683)', async () => {
    restartIds()
    const w1 = await tabsOn(linkedDesign(), 2, { limits: { logChangeSets: 1 } })
    try {
      const [a, b] = w1.tabs as [SimTab, SimTab]
      a.session.run('node.delete', { ids: ['badge'] })
      await deliver(w1)
      a.session.undo()
      b.session.run('frame.delete', { frameId: 'sq' })
      while (w1.sim.design().get('frame', 'sq')) {
        await w1.sim.step()
        w1.gone.watchServer(w1.sim.design())
      }
      w1.sim.disconnect(1)
      for (const name of ['One', 'Two']) {
        a.session.run('node.rename', { id: 'other-x', name })
        await deliver(w1)
      }
      await quiesce(w1)
      expect(w1.sim.counts.wholeDesigns).toBeGreaterThan(0)
      expect((await endChecks(w1)).missing).toEqual([])
    } finally {
      closeTabs(w1)
    }

    restartIds()
    const w2 = await tabsOn(linkedDesign(), 2)
    try {
      const [a, b] = w2.tabs as [SimTab, SimTab]
      w2.sim.disconnect(0)
      b.session.run('node.move', { id: 'badge', parentId: 'grp' })
      await deliver(w2)
      w2.sim.disconnect(1)
      a.session.untracked(() => a.session.run('node.delete', { ids: ['grp'] }))
      w2.sim.reconnect(0)
      await deliver(w2)
      b.session.undo()
      expect((await readChecks(w2)).missing).toEqual([])
    } finally {
      closeTabs(w2)
    }
  })

  it.each([
    [1, 2],
    [4, 2],
    [6, 3],
  ])(
    'converges with clean end checks across %i-seed %i-tab random walk',
    (seed, tabs) => walk(tabsWalk(tabs), seed, walkSteps(60)),
    WALK_TIMEOUT,
  )

  it.runIf(TABS_SEEDS.length > 0)('passes every seed in TABS_SEEDS', { timeout: 14_400_000 }, async () => {
    const tabs = (seed: number) =>
      process.env.TABS_COUNT === '3-4' ? 3 + (seed % 2) : Number(process.env.TABS_COUNT ?? 2)
    const failures: string[] = []
    for (const seed of TABS_SEEDS) {
      restartIds()
      const world = await openTabs(seed, tabs(seed))
      try {
        for (const step of stepsOf(seed, walkSteps(200), TAB_STEPS)) await takeTabStep(world, step, () => {})
        const { leftOut, repaired, missing } = await endChecks(world)
        if (leftOut.length || repaired.length || missing.length)
          failures.push(`seed ${seed}: ${JSON.stringify({ leftOut, repaired, missing })}`)
      } catch (error) {
        failures.push(`seed ${seed}: ${error instanceof Error ? error.message : String(error)}`)
      } finally {
        closeTabs(world)
      }
    }
    expect(failures).toEqual([])
  })
})
