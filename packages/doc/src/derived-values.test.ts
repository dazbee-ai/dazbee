import { describe, expect, it } from 'vitest'

import type { Change, Design, DesignInput, DesignRecords } from '@dazbee/schema'

import { ancestorsOf } from './children.ts'
import { boxPlan } from './commands/box-plan.ts'
import { planHug } from './commands/groups.ts'
import { derivedValues, type FitText } from './derived-values.ts'
import { fittedText } from './fitted-text.ts'
import { repair } from './repair.ts'
import { type RecordKey, recordKey } from './sync/changes.ts'
import { touchedBy } from './sync/follow-up.ts'
import { DesignState, type ReadState } from './sync/state.ts'
import { kindsDesign, linkedDesign, testDesign } from './test-design.ts'
import { testMeasure } from './test-measure.ts'
import { seeded } from './test-walk.ts'

const fit: FitText = (layer) => fittedText(layer, testMeasure)
const derived = derivedValues(fit)
const layers = (...ids: string[]): Set<RecordKey> => new Set(ids.map((id) => recordKey('layer', id)))
const boxOf = (state: ReadState, id: string) => {
  const { x, y, width, height } = state.get('layer', id)?.props as Record<string, number>
  return { x, y, width, height }
}
const sorted = (changes: Change[]) => changes.map((c) => JSON.stringify(c)).sort()

type Nodes = Record<string, { parentId: string; props: Record<string, unknown> }>
function stateOf(edit: (nodes: Nodes) => void = () => {}) {
  const design = linkedDesign() as unknown as DesignRecords
  edit(design.nodes as unknown as Nodes)
  return DesignState.fromRecords(design)
}

function after(state: DesignState, touched: ReadonlySet<RecordKey>, recompute = derived) {
  const next = state.overlay()
  const changes = recompute(state, touched)
  if (changes === 'wait') throw new Error('the recompute waits')
  for (const change of changes) next.apply(change, 'strict')
  return next
}

function overTheWholeDesign(state: ReadState, touched: ReadonlySet<RecordKey>): Change[] {
  const { design } = repair(state.toRecords())
  const ids = [...touched].map((k) => k.slice('layer/'.length)).filter((id) => design.nodes[id])
  const far = (box: Readonly<Record<string, unknown>>) =>
    (['x', 'y', 'width', 'height'] as const).some((k) => !(Math.abs(Number(box[k] ?? 0)) <= 2 ** 53 / 100))
  const leave = new Set(
    Object.entries(design.nodes).flatMap(([id, l]) => (far(l.props) ? ancestorsOf(design, id) : [])),
  )
  const plan = boxPlan(design)
  for (const id of ids) {
    const size = leave.has(id) ? undefined : fittedText(design.nodes[id], testMeasure)
    if (size && !far(size)) plan.set(id, size)
  }
  planHug(design as Design, plan, ids, leave)
  const changes: Change[] = []
  plan.write({
    setProp: (id, prop, to) => void changes.push({ op: 'set', value: { part: 'layer', id, key: 'props', prop }, to }),
  })
  return changes
}

describe('derived values', () => {
  it('fits touched texts and ancestor groups, handles curved text, moves, wait, and minimal reads', () => {
    const state = stateOf()
    const next = after(state, layers('title', 'price'))
    expect(boxOf(next, 'title')).toEqual({ x: 100, y: 100, width: 600, height: 72 })
    expect(boxOf(next, 'grp')).toEqual({ x: 100, y: 100, width: 600, height: 272 })
    expect(derived(next, layers('title', 'price', 'grp'))).toEqual([])

    const curvedState = stateOf((n) => {
      if (n.title) Object.assign(n.title.props, { boxMode: 'fixed', curve: { shape: 'arcUp', amount: 50 } })
    })
    const curvedFit: FitText = (l) =>
      fittedText(l, (p, w) => (p.curve ? { width: 240, height: 90 } : testMeasure(p, w)))
    expect(boxOf(after(curvedState, layers('title'), derivedValues(curvedFit)), 'title')).toEqual({
      x: 100,
      y: 100,
      width: 240,
      height: 90,
    })

    const moved = state.overlay()
    moved.apply({ op: 'set', value: { part: 'layer', id: 'price', key: 'parentId' }, to: 'sq' }, 'strict')
    expect(boxOf(after(moved, touchedBy(state, moved, layers('price'))), 'grp')).toEqual({
      x: 100,
      y: 100,
      width: 600,
      height: 100,
    })

    const waiting = derivedValues((l) => (l?.type === 'text' ? 'wait' : undefined))
    expect([waiting(state, layers('title')), waiting(state, layers('badge'))]).toEqual(['wait', []])

    // Reads only touched layers, their groups, and what those groups hold.
    const readable = new Set(['title', 'price', 'grp'])
    const restricted: ReadState = {
      ...state,
      get: (part, id) => {
        if (state.partOf(id) === 'layer' && !readable.has(id)) throw new Error(`read "${id}"`)
        return state.get(part, id)
      },
      getKey: (k) => state.getKey(k),
      partOf: (id) => state.partOf(id),
      childrenOf: (h) => state.childrenOf(h),
      linkHolders: () => {
        throw new Error('read links')
      },
      ids: () => {
        throw new Error('read ids')
      },
      count: (p) => state.count(p),
      valueOf: (t) => state.valueOf(t),
      subtree: (id) => state.subtree(id),
      toRecords: () => {
        throw new Error('read whole')
      },
      toHeadRecords: () => {
        throw new Error('read head')
      },
    }
    expect(derived(restricted, layers('title'))).toEqual(derived(state, layers('title')))
  })

  it('guards against overflow past 2^53/100 and against group parent cycles', () => {
    const farState = stateOf((n) => {
      if (n.price) Object.assign(n.price.props, { x: -1.5e306 })
    })
    const next = after(farState, layers('price', 'title'))
    expect([boxOf(next, 'title').height, boxOf(next, 'grp'), boxOf(next, 'price')]).toEqual([
      72,
      boxOf(farState, 'grp'),
      boxOf(farState, 'price'),
    ])

    const okFar = 2 ** 53 / 200
    const okState = stateOf((n) => {
      if (n.price) Object.assign(n.price.props, { x: okFar })
    })
    expect(boxOf(after(okState, layers('price')), 'grp').width).toBe(okFar + 200 - 100)

    const looped = stateOf().overlay()
    looped.apply(
      {
        op: 'create',
        part: 'layer',
        id: 'g2',
        record: {
          type: 'group',
          parentId: 'grp',
          index: 'a9',
          link: 'g2',
          name: 'G',
          props: { x: 0, y: 0, width: 1, height: 1 },
        },
      },
      'lenient',
    )
    looped.apply({ op: 'set', value: { part: 'layer', id: 'grp', key: 'parentId' }, to: 'g2' }, 'lenient')
    expect(boxOf(after(looped, layers('title')), 'title').height).toBe(72)
    expect(derived(looped, layers('grp', 'g2'))).toEqual([])
  })

  it('matches whole-design recomputation over 30 seeded random designs', () => {
    const designs: readonly (() => DesignInput)[] = [kindsDesign, linkedDesign, testDesign]
    for (let seed = 1; seed <= 30; seed++) {
      const random = seeded(seed)
      const make = designs[seed % designs.length]
      if (!make) throw new Error('missing design factory')
      const design = make() as unknown as DesignRecords
      const ids = Object.keys(design.nodes)
      type Raw = { type: string; parentId: string; props: Record<string, unknown> }
      const raw = (id: string) => design.nodes[id] as Raw
      const inside = (id: string, holder: string) => {
        for (let up: string | undefined = holder; up !== undefined && design.nodes[up]; up = raw(up).parentId) {
          if (up === id) return true
        }
        return false
      }
      const groups = ids.filter((id) => raw(id).type === 'group')
      for (const id of ids) {
        const l = raw(id)
        if (random() < 0.3) l.props.height = Math.round(random() * 500)
        if (random() < 0.2) l.props.x = Math.round(random() * 1000 - 500)
        if (random() < 0.05) l.props.y = random() < 0.5 ? 2 ** 53 / 100 : (2 ** 53 / 100) * (1 + 2 ** -50)
        if (l.type === 'text' && random() < 0.3) l.props.text = 'word '.repeat(1 + Math.floor(random() * 10))
        const group = groups[Math.floor(random() * groups.length)]
        if (group && random() < 0.15 && !inside(id, group)) l.parentId = group
      }
      const state = DesignState.fromRecords(design)
      const touched = layers(...ids.filter(() => random() < 0.4))
      expect(sorted(derived(state, touched) as Change[]), `seed ${seed}`).toEqual(
        sorted(overTheWholeDesign(state, touched)),
      )
    }
  })
})
