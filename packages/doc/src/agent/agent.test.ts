import { describe, expect, it } from 'vitest'

import { type DesignInput, parseDesign } from '@dazbee/schema'

import { badge, linkedDesign, openTestSession } from '../test-design.ts'
import { openTestStore } from '../test-store.ts'
import { runAgentBatch } from './batch.ts'
import { compactTree } from './tree.ts'

function idsFrom(prefix: string) {
  let next = 0
  return () => `${prefix}${++next}`
}

const open = () => {
  const store = openTestStore()
  const session = openTestSession(store, { newId: idsFrom('n') })
  return { store, session, before: store.snapshot() }
}

const designOf = (input: DesignInput) => {
  const result = parseDesign(input)
  if (!result.success) throw new Error(result.errors.join('\n'))
  return result.design
}

const bytesOf = (value: unknown) => new TextEncoder().encode(JSON.stringify(value)).length

describe('runAgentBatch', () => {
  it('runs commands with $ref and $ref.field as one atomic undo step', () => {
    const { store, session, before } = open()
    const result = runAgentBatch(session, [
      { command: 'node.create', as: 'badge', input: { parentId: 'sq', layer: badge } },
      { command: 'node.duplicate', as: 'copy', input: { ids: [{ $ref: 'badge' }] } },
      { command: 'node.rename', input: { id: { $ref: 'copy', field: '0' }, name: 'Copy' } },
    ])
    expect(result.kept).toBe(true)
    const copyId = result.steps[1]?.ok && (result.steps[1].result as string[])[0]
    expect(session.design().nodes[copyId as string]?.name).toBe('Copy')
    session.undo()
    expect(store.snapshot()).toEqual(before)
    expect(session.canUndo()).toBe(false)
  })

  it('rolls back everything on mid-batch refusal, bad input, or deep nesting', () => {
    const { store, session, before } = open()
    const refused = runAgentBatch(session, [
      { command: 'node.create', as: 'badge', input: { parentId: 'sq', layer: badge } },
      { command: 'node.update', input: { ids: ['nowhere'], patch: { opacity: 0.5 } } },
    ])
    expect(refused).toMatchObject({ kept: false, steps: [{ ok: true }, { ok: false, kind: 'refused' }] })
    expect(store.snapshot()).toEqual(before)

    let deep: unknown = 'box'
    for (let i = 0; i < 70; i++) deep = [deep]
    const tooDeep = runAgentBatch(session, [
      { command: 'node.create', input: { parentId: 'sq', layer: badge } },
      { command: 'node.rename', input: { id: deep, name: 'Deep' } },
    ])
    expect(tooDeep.steps[1]).toMatchObject({ kind: 'input', reason: expect.stringMatching(/deeper than 64/) })
    expect(store.snapshot()).toEqual(before)
  })

  it('validates step refs, duplicate/empty aliases, unknown commands, malformed steps, and open gestures', () => {
    const { store, session, before } = open()
    const later = runAgentBatch(session, [
      { command: 'node.rename', input: { id: { $ref: 'next' }, name: 'A' } },
      { command: 'node.create', as: 'next', input: { parentId: 'sq', layer: badge } },
    ])
    expect(later.steps[0]).toMatchObject({ kind: 'input', reason: expect.stringMatching(/not an earlier/) })

    const dup = runAgentBatch(session, [
      { command: 'node.create', as: 'a', input: { parentId: 'sq', layer: badge } },
      { command: 'node.create', as: 'a', input: { parentId: 'sq', layer: badge } },
    ])
    expect(dup).toMatchObject({ kept: false, steps: [{ step: 1, kind: 'input' }] })

    expect(runAgentBatch(session, [{ command: 'node.paint', input: {} }]).steps[0]).toMatchObject({
      kind: 'input',
      issues: [{ path: ['command'] }],
    })
    expect(runAgentBatch(session, [null as never]).steps[0]).toMatchObject({ kind: 'input' })
    expect(runAgentBatch(session, [])).toEqual({ kept: true, steps: [] })
    expect(store.snapshot()).toEqual(before)

    const gesture = session.beginGesture()
    expect(() => runAgentBatch(session, [])).toThrow(/gesture is open/)
    gesture.end()
  })
})

describe('compactTree', () => {
  const nested = (() => {
    const input = linkedDesign()
    const nodes = input.nodes as Record<string, { props: Record<string, unknown> }>
    nodes['title'] = { ...nodes['title'], props: { ...nodes['title']?.props, visible: false } } as never
    nodes['price'] = { ...nodes['price'], props: { ...nodes['price']?.props, text: 'é'.repeat(130) } } as never
    return designOf(input)
  })()

  it('builds frame outline with truncated text, optional fields/style props, and rejects missing frames', () => {
    expect(compactTree(nested, 'sq')).toMatchObject({
      id: 'sq',
      type: 'frame',
      children: [
        { id: 'bg', type: 'graphic' },
        {
          id: 'grp',
          type: 'group',
          children: [
            { id: 'title', visible: false, text: 'title' },
            { id: 'price', text: `${'é'.repeat(120)}...` },
          ],
        },
        { id: 'badge', type: 'graphic' },
      ],
    })

    const withFields = compactTree(nested, 'sq', { fields: ['x', 'text', 'fontSize', 'fontFamily', 'unknown'] })
    expect(withFields.children?.[1]?.children?.[1]).toMatchObject({
      id: 'price',
      x: 100,
      text: 'é'.repeat(130),
      fontSize: 60,
      fontFamily: 'Noto Sans',
    })
    expect(() => compactTree(nested, 'nowhere')).toThrow(/no frame "nowhere"/)
    expect(() => compactTree(nested, 'constructor')).toThrow(/no frame "constructor"/)
  })

  it('truncates long lists to fit maxBytes while keeping short lists intact', () => {
    const input = linkedDesign()
    const nodes = { ...input.nodes } as Record<string, unknown>
    for (let i = 0; i < 60; i++)
      nodes[`s${i}`] = {
        type: 'graphic',
        parentId: 'grp',
        link: `s${i}`,
        index: `b${String(i).padStart(3, '0')}`,
        name: `Spot ${i}`,
        props: { x: 0, y: 0, width: 10, height: 10, shape: { kind: 'ellipse' } },
      }
    const design = designOf({ ...input, nodes: nodes as DesignInput['nodes'] })
    const whole = compactTree(design, 'sq')
    const maxBytes = Math.floor(bytesOf(whole) / 2)
    const cut = compactTree(design, 'sq', { maxBytes })
    expect(bytesOf(cut)).toBeLessThanOrEqual(maxBytes)
    expect(cut.children).toHaveLength(3)
    const group = cut.children?.[1]
    expect((group?.children?.length ?? 0) + (group?.notShown ?? 0)).toBe(62)
    expect(group?.notShown).toBeGreaterThan(0)
  })
})
