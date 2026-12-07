import { describe, expect, it } from 'vitest'

import { readDesign } from '../store.ts'
import { linkedDesign, openTestSession } from '../test-design.ts'
import { openTestStore } from '../test-store.ts'

function open() {
  const store = openTestStore(linkedDesign())
  return { store, tab: openTestSession(store) }
}

describe('design.swapColours', () => {
  it('applies multiple swaps across fills (preserving alpha), strokes, text and frames with brand bindings in one undo step', () => {
    const { store, tab } = open()
    tab.run('node.update', {
      ids: ['badge'],
      patch: {
        fills: [{ type: 'solid', color: '#F4C53180' }],
        strokes: [{ paint: { type: 'solid', color: '#2B2B2BFF' }, width: 2 }],
      },
    })
    tab.run('node.update', {
      ids: ['title'],
      patch: { style: { fontFamily: 'Inter', fontSize: 64, fontWeight: 700, color: '#2B2B2BFF' } },
    })
    tab.run('frame.update', { frameId: 'sq', fills: [{ type: 'solid', color: '#F4C531FF' }] })

    const changed = tab.run('design.swapColours', {
      swaps: [
        { from: '#F4C531', to: '#F2C230', bind: 'brand:accent' },
        { from: '#2B2B2B', to: '#1B1E1C', bind: 'brand:text' },
      ],
    })
    expect(changed).toBe(3)
    const after = readDesign(store)
    expect(after.nodes.badge).toMatchObject({
      props: { fills: [{ color: '#F2C23080' }], strokes: [{ paint: { color: '#1B1E1CFF' } }] },
      bindings: { fill: 'brand:accent' },
    })
    expect(after.nodes.title).toMatchObject({
      props: { style: { color: '#1B1E1CFF' } },
      bindings: { textColor: 'brand:text' },
    })
    expect(after.frames.sq?.fills).toEqual([{ type: 'solid', color: '#F2C230FF' }])

    tab.undo()
    const undone = readDesign(store)
    expect(undone.nodes.badge).toMatchObject({
      props: { fills: [{ color: '#F4C53180' }], strokes: [{ paint: { color: '#2B2B2BFF' } }] },
    })
    expect(undone.nodes.badge?.bindings).toBeUndefined()
    expect(undone.frames.sq?.fills).toEqual([{ type: 'solid', color: '#F4C531FF' }])
  })

  it('scopes to frameIds when given and refuses a missing frame id', () => {
    const { store, tab } = open()
    expect(tab.run('design.swapColours', { swaps: [{ from: '#FF5A36', to: '#3C7A4A' }], frameIds: ['sq'] })).toBe(2)
    const after = readDesign(store)
    expect(after.nodes.bg?.props).toMatchObject({ fills: [{ color: '#3C7A4AFF' }] })
    expect(after.nodes['wide-bg']?.props).toMatchObject({ fills: [{ color: '#FF5A36FF' }] })
    expect(() =>
      tab.run('design.swapColours', { swaps: [{ from: '#FF5A36', to: '#112233' }], frameIds: ['missing'] }),
    ).toThrow(/missing/)
  })

  it('skips style-locked layers and clears existing bindings when swapping without bind', () => {
    const { store, tab } = open()
    tab.run('node.bind', { ids: ['bg'], property: 'fill', ref: 'brand:primary', value: '#FF5A36FF' })
    tab.run('node.lock', { ids: ['wide-bg'], lock: { style: true } })

    expect(tab.run('design.swapColours', { swaps: [{ from: '#FF5A36', to: '#112233' }] })).toBe(6)
    const after = readDesign(store)
    expect(after.nodes.bg?.props).toMatchObject({ fills: [{ color: '#112233FF' }] })
    expect(after.nodes.bg?.bindings).toBeUndefined()
    expect(after.nodes['wide-bg']?.props).toMatchObject({ fills: [{ color: '#FF5A36FF' }] })
  })
})
