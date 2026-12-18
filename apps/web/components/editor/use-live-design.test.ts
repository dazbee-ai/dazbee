// liveDesignStore invariants against the real editor core in Node: every-change vs held-places during drags,
// Alt-drag copy, Escape drop, panel scrub gesture, section edits, brand kit variables, and unsubscribe cleanup.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { type TestEditor, testEditor } from '@dazbee/editor/test-editor'
import { frameDesign, type Seeded } from '@dazbee/editor/test-matrix'
import type { Point } from '@dazbee/schema'

import { type Follows, liveDesignStore } from './use-live-design.ts'

const PAGE = frameDesign({
  name: 'Twelve layers',
  nodes: Object.fromEntries(
    Array.from({ length: 12 }, (_, i): [string, Seeded] => [
      `n${i}`,
      {
        type: 'graphic',
        parentId: 'sq',
        index: `a${String(i).padStart(4, '0')}`,
        name: `Item ${i}`,
        props: {
          x: (i % 4) * 120 + 10,
          y: Math.floor(i / 4) * 60 + 10,
          width: 100,
          height: 40,
          shape: { kind: 'rect' },
          fills: [{ type: 'solid', color: '#3366FFFF' }],
        },
      },
    ]),
  ),
})
const MOVES = 12

function follow(e: TestEditor, follows: Follows) {
  const store = liveDesignStore(e.core, follows)
  let told = 0
  const stop = store.subscribe(() => told++)
  return { told: () => told, read: store.read, stop }
}

describe('liveDesignStore', () => {
  let e: TestEditor
  let n1: Point
  beforeAll(async () => {
    e = await testEditor(PAGE)
    n1 = e.core.stagePoint(180, 30, 'sq')
  })
  afterAll(() => e.end())

  function dragN1(stores: ReturnType<typeof follow>[], keys: { alt?: boolean } = {}) {
    e.core.select(['n1'])
    e.core.redraw()
    const before = stores.map((s) => s.told())
    const during: number[][] = []
    const placeOf = () => JSON.stringify(e.core.drawnPropsOf('n1'))
    let place = placeOf()
    let moved = 0
    e.mouse.move(n1.x, n1.y)
    if (keys.alt) e.keys.down('Alt')
    e.mouse.down()
    for (let k = 1; k <= MOVES; k++) {
      e.mouse.move(n1.x + (120 * k) / MOVES, n1.y + (80 * k) / MOVES)
      during.push(stores.map((s, i) => s.told() - (before[i] ?? 0)))
      if (placeOf() !== place) moved++
      place = placeOf()
    }
    e.mouse.up()
    if (keys.alt) e.keys.up('Alt')
    return { during, moved, after: stores.map((s, i) => s.told() - (before[i] ?? 0)) }
  }

  it('notifies every-change per move while holding held-places until drag end, and immediately on Alt-drag copy', () => {
    const every = follow(e, 'every change')
    const held = follow(e, 'held places')
    const { during, moved, after } = dragN1([every, held])
    expect([moved > MOVES / 2, during.at(-1), after[1], held.read()]).toEqual([true, [moved, 0], 1, 1])
    e.press('undo')

    const alt = dragN1([held], { alt: true })
    e.press('undo')
    every.stop()
    held.stop()
    expect(alt.during.at(-1)?.[0]).toBeGreaterThan(0)
  })

  it('notifies held-places immediately on non-gesture edits and once when Escape drops a drag or scrub gesture ends', () => {
    const held = follow(e, 'held places')
    e.core.select(['n1'])
    e.core.renameLayer('n1', 'Renamed')
    e.core.redraw()
    const renamed = held.told()
    e.press('nudgeRight')
    const nudged = held.told()
    e.press('undo')
    e.press('undo')
    expect([renamed, nudged]).toEqual([1, 2])

    // Escape drops a drag -> notified once on Escape, 0 during drag.
    const beforeEsc = held.told()
    e.core.select(['n1'])
    e.core.redraw()
    e.mouse.move(n1.x, n1.y)
    e.mouse.down()
    e.mouse.move(n1.x + 100, n1.y + 60, { steps: 5 })
    const duringEsc = held.told() - beforeEsc
    e.keys.press('Escape')
    e.mouse.up()
    expect([duringEsc, held.told() - beforeEsc]).toEqual([0, 1])

    // Panel scrub gesture -> notified once at end() without needing another redraw.
    const beforeScrub = held.told()
    const end = e.core.beginGesture()
    for (const x of [200, 220]) {
      e.core.setProps(['n1'], () => ({ x }))
      e.core.redraw()
    }
    const duringScrub = held.told() - beforeScrub
    end()
    expect([duringScrub, held.told() - beforeScrub]).toEqual([0, 1])
    e.press('undo')
    held.stop()
  })

  it('notifies immediately on section changes mid-gesture, brand kit variable updates, and stops on unsubscribe', async () => {
    const every = follow(e, 'every change')
    const held = follow(e, 'held places')
    e.core.session.run('section.add', { pageId: 'p1', id: 'group', frameIds: ['sq'] })
    e.core.redraw()
    const before = held.told()
    const end = e.core.beginGesture()
    e.core.setProps(['n1'], () => ({ x: 200 }))
    e.core.redraw()
    e.core.session.run('section.update', { sectionId: 'group', title: 'Renamed' })
    e.core.redraw()
    expect(held.told() - before).toBe(1)
    end()
    e.press('undo')
    e.press('undo')

    const vBefore = [every.told(), held.told()]
    await e.core.setVariables({ 'brand:primary': '#FF0000FF' })
    e.core.redraw()
    const vAfter = [every.told() - (vBefore[0] ?? 0), held.told() - (vBefore[1] ?? 0)]
    e.core.redraw()
    expect([vAfter, [every.told() - (vBefore[0] ?? 0), held.told() - (vBefore[1] ?? 0)]]).toEqual([
      [1, 1],
      [1, 1],
    ])

    every.stop()
    held.stop()
    const stopped = held.told()
    e.core.renameLayer('n1', 'Gone')
    e.core.redraw()
    e.press('undo')
    expect(held.told()).toBe(stopped)
  })
})
