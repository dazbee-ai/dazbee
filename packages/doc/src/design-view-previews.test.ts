// Live immutable designView, previewedDesign overlay with structural guards & memo, and store previews.
import { describe, expect, it } from 'vitest'

import { type Design, parseDesign } from '@dazbee/schema'

import { childrenOf } from './children.ts'
import { designView } from './design-view.ts'
import { previewedDesign } from './previewed-design.ts'
import type { Session } from './session.ts'
import type { DesignStore, StorePreviews } from './store.ts'
import { openTestSession, testDesign } from './test-design.ts'
import { openTestStore, twoTabs } from './test-store.ts'

const working = (): Design => {
  const parsed = parseDesign(testDesign())
  if (!parsed.success) throw new Error(parsed.errors.join('\n'))
  return parsed.design
}

const group = (parentId: string, index = 'a5') => ({
  type: 'group',
  parentId,
  link: `link-${parentId}-${index}`,
  index,
  name: 'Group',
  props: { x: 0, y: 0, width: 10, height: 10 },
})

const previewsOf = (store: DesignStore) => store.previews as StorePreviews
const xOf = (layer: unknown) => (layer as { props: { x: number } } | undefined)?.props.x

describe('designView', () => {
  it('returns live frozen view with structural sharing, tracks changes/batch count, and updates before listeners', () => {
    const { tabA, tabB, sync } = twoTabs()
    const design = tabA.design()
    const [banner, pages, meta, oldBox] = [design.frames.banner, design.pages, design.meta, design.nodes.box]

    expect(() => {
      ;(design.nodes.box as { props: { width: number } }).props.width = -50
    }).toThrow()

    const beforeChanges = tabA.changes() ?? 0
    const inside: unknown[] = []
    tabA.batch(() => {
      inside.push(tabA.changes())
      tabA.run('node.update', { ids: ['box'], patch: { x: 7 } })
      inside.push(tabA.design().nodes.box?.props.x)
    })
    expect(inside).toEqual([null, 7])
    expect(tabA.changes()).toBe(beforeChanges + 1)
    expect([design.nodes.box?.props.x, oldBox?.props.x]).toEqual([7, 100])

    tabA.run('frame.update', { frameId: 'sq', width: 1000 })
    const after = tabA.design()
    expect([after.frames.banner, after.pages, after.meta]).toEqual([banner, pages, meta])

    tabB.run('node.update', { ids: ['box'], patch: { y: 9 } })
    sync()
    expect(tabA.changes()).toBeGreaterThan(beforeChanges + 1)

    // Current for listeners added before or after session open.
    const store = openTestStore()
    const seen: number[] = []
    const ref: Session[] = []
    store.onChange(() => seen.push((ref[0] as Session).design().nodes.box?.props.x ?? -1))
    const s = openTestSession(store)
    ref.push(s)
    s.design()
    s.run('node.update', { ids: ['box'], patch: { x: 55 } })
    expect(seen).toEqual([55])
  })

  it('bumps revision only on real changes (undo restore, frame/meta write, not no-op set)', () => {
    const store = openTestStore()
    const view = designView(store)
    const session = openTestSession(store)
    view.read()
    const rev0 = view.revision()
    store.transact(() => store.setProp('box', 'x', store.prop('box', 'x')))
    view.read()
    expect(view.revision()).toBe(rev0)

    session.run('node.delete', { ids: ['box'] })
    view.read()
    const rev1 = view.revision()
    session.undo()
    view.read()
    expect(view.revision()).toBeGreaterThan(rev1)

    store.transact(() => store.setMeta('name', 'Renamed'))
    view.read()
    expect(view.revision()).toBeGreaterThan(rev1 + 1)
  })
})

describe('previewedDesign', () => {
  it('overlays valid moves/creates/deletes with memoization, and rejects invalid records, cycles, and frame-id collisions', () => {
    const design = working()
    expect(previewedDesign(design, new Map())).toBe(design)

    const box = design.nodes.box
    if (!box) throw new Error('missing box')
    const memo = new Map()
    const moved = { ...box, props: { ...box.props, x: 300 } }
    const shown = previewedDesign(design, new Map([['box', moved]]), memo)
    expect([shown.nodes.box?.props.x, design.nodes.box?.props.x, shown.nodes.headline]).toEqual([
      300,
      100,
      design.nodes.headline,
    ])
    expect(previewedDesign(design, new Map([['box', moved]]), memo).nodes.box).toBe(shown.nodes.box)
    previewedDesign(design, new Map(), memo)
    expect(memo.size).toBe(0)

    const created = previewedDesign(
      design,
      new Map<string, unknown>([
        ['headline', undefined],
        ['g', group('sq', 'Zz')],
      ]),
    )
    expect(childrenOf(created, 'sq').map(([id]) => id)).toEqual(['g', 'box'])

    // Rejects invalid schema, non-container parent, cycle, frame-id clash, and deleting parent of live child.
    const bad = { ...box, props: { ...box.props, width: 'wide' } }
    expect(previewedDesign(design, new Map([['box', bad]])).nodes.box).toBe(box)
    expect(previewedDesign(design, new Map([['box', { ...box, parentId: 'headline' }]])).nodes.box).toBe(box)
    const cycle = previewedDesign(
      design,
      new Map<string, unknown>([
        ['g1', group('g2')],
        ['g2', group('g1')],
      ]),
    )
    expect([cycle.nodes.g1, cycle.nodes.g2]).toEqual([undefined, undefined])
    expect(previewedDesign(design, new Map([['banner', group('sq')]])).nodes.banner).toBeUndefined()
  })
})

describe('store previews', () => {
  it('shows remote drags/typing without mutating design, prioritizes own open step (C41), and isolates listener errors', () => {
    const { a, b, tabA, tabB, sync } = twoTabs()
    const heard: number[] = []
    const stopThrowing = previewsOf(a).onChange(() => {
      throw new Error('broken listener')
    })
    previewsOf(a).onChange(() => heard.push(previewsOf(a).revision()))

    const drag = tabB.beginGesture()
    tabB.run('node.update', { ids: ['box'], patch: { x: 300 } })
    tabB.run('text.edit', { id: 'headline', op: { kind: 'insert', at: 0, text: 'Hot ' } })
    expect(() => b.preview()).toThrow('broken listener')
    stopThrowing()
    expect([xOf(previewsOf(a).layers().get('box')), tabA.design().nodes.box?.props.x]).toEqual([300, 100])
    expect([previewsOf(a).typingIn('headline'), previewsOf(a).typingIn('box')]).toEqual([['local'], []])
    expect(heard).toEqual([1])

    // Own open step overrides remote preview (C41).
    const own = tabA.beginGesture()
    tabA.run('node.update', { ids: ['box'], patch: { x: 50 } })
    expect(xOf(previewsOf(a).layers().get('box'))).toBe(50)
    own.cancel()

    drag.end()
    sync()
    expect([previewsOf(a).layers().size, tabA.design().nodes.box?.props.x]).toEqual([0, 300])
  })
})
