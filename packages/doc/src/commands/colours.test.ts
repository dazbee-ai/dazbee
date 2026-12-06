import { describe, expect, it } from 'vitest'

import { readDesign } from '../store.ts'
import { linkedDesign, openTestSession } from '../test-design.ts'
import { openTestStore } from '../test-store.ts'

function open() {
  const store = openTestStore(linkedDesign())
  return { store, tab: openTestSession(store) }
}

describe('design.swapColours', () => {
  it('replaces a solid colour across all frames and binds to a brand kit token in one undo step', () => {
    const { store, tab } = open()
    const changed = tab.run('design.swapColours', {
      swaps: [{ from: '#FF5A36', to: '#F2C230FF', bind: 'brand:accent' }],
    })

    expect(changed).toBe(7)
    const after = readDesign(store)
    expect(after.nodes.bg).toMatchObject({
      props: { fills: [{ type: 'solid', color: '#F2C230FF' }] },
      bindings: { fill: 'brand:accent' },
    })
    expect(after.nodes['wide-bg']).toMatchObject({
      props: { fills: [{ type: 'solid', color: '#F2C230FF' }] },
      bindings: { fill: 'brand:accent' },
    })

    tab.undo()
    const undone = readDesign(store)
    expect(undone.nodes.bg?.props).toMatchObject({ fills: [{ color: '#FF5A36FF' }] })
    expect(undone.nodes.bg?.bindings).toBeUndefined()
    expect(undone.nodes['wide-bg']?.props).toMatchObject({ fills: [{ color: '#FF5A36FF' }] })
  })

  it('scopes replacement to the given frameIds when specified', () => {
    const { store, tab } = open()
    const changed = tab.run('design.swapColours', {
      swaps: [{ from: '#FF5A36', to: '#3C7A4A' }],
      frameIds: ['sq'],
    })

    expect(changed).toBe(2)
    const after = readDesign(store)
    expect(after.nodes.bg?.props).toMatchObject({ fills: [{ color: '#3C7A4AFF' }] })
    expect(after.nodes['wide-bg']?.props).toMatchObject({ fills: [{ color: '#FF5A36FF' }] })
  })

  it('applies multiple swaps together (Fix both) in one undo step across fills, text, strokes and frames', () => {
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
    tab.run('frame.update', {
      frameId: 'sq',
      fills: [{ type: 'solid', color: '#F4C531FF' }],
    })

    const changed = tab.run('design.swapColours', {
      swaps: [
        { from: '#F4C531', to: '#F2C230', bind: 'brand:accent' },
        { from: '#2B2B2B', to: '#1B1E1C', bind: 'brand:text' },
      ],
    })

    expect(changed).toBe(3)
    const after = readDesign(store)
    // Preserves existing alpha on badge fill (0x80) and swaps its stroke too.
    expect(after.nodes.badge).toMatchObject({
      props: {
        fills: [{ color: '#F2C23080' }],
        strokes: [{ paint: { color: '#1B1E1CFF' } }],
      },
      bindings: { fill: 'brand:accent' },
    })
    expect(after.nodes.title).toMatchObject({
      props: { style: { color: '#1B1E1CFF' } },
      bindings: { textColor: 'brand:text' },
    })
    expect(after.frames.sq?.fills).toEqual([{ type: 'solid', color: '#F2C230FF' }])

    tab.undo()
    const undone = readDesign(store)
    expect(undone.nodes.badge?.props).toMatchObject({
      fills: [{ color: '#F4C53180' }],
      strokes: [{ paint: { color: '#2B2B2BFF' } }],
    })
    expect(undone.nodes.title?.props).toMatchObject({ style: { color: '#2B2B2BFF' } })
    expect(undone.frames.sq?.fills).toEqual([{ type: 'solid', color: '#F4C531FF' }])
  })

  it('skips style-locked layers and clears existing bindings when swapping without bind', () => {
    const { store, tab } = open()
    tab.run('node.bind', { ids: ['bg'], property: 'fill', ref: 'brand:primary', value: '#FF5A36FF' })
    tab.run('node.lock', { ids: ['wide-bg'], lock: { style: true } })

    const changed = tab.run('design.swapColours', {
      swaps: [{ from: '#FF5A36', to: '#112233' }],
    })

    expect(changed).toBe(6)
    const after = readDesign(store)
    expect(after.nodes.bg?.props).toMatchObject({ fills: [{ color: '#112233FF' }] })
    expect(after.nodes.bg?.bindings).toBeUndefined()
    expect(after.nodes['wide-bg']?.props).toMatchObject({ fills: [{ color: '#FF5A36FF' }] })
  })

  it('refuses a missing frame id', () => {
    const { tab } = open()
    expect(() =>
      tab.run('design.swapColours', {
        swaps: [{ from: '#FF5A36', to: '#112233' }],
        frameIds: ['missing'],
      }),
    ).toThrow(/missing/)
  })
})
