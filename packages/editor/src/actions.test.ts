import { describe, expect, it } from 'vitest'

import { childrenOf } from '@dazbee/doc'
import type { Design } from '@dazbee/schema'

import { byFrame, toggled, withCopies } from './across-frames.ts'
import { cropItemOf } from './actions.ts'
import { boundsOf, centreOf } from './layers/transform.ts'
import { idsOf, pairsIn } from './selection.ts'
import { APART, COPIES, FLOW, harness, PHOTOS, TURNED } from './test-actions.ts'
import { testEditor } from './test-editor.ts'

describe('editorActions', () => {
  it('handles zoom/tool/escape/no-selection boundaries and leaves undo to the editor', () => {
    const { actions, session, selection, frame, log } = harness()
    expect(actions.perform('zoomToFit')).toBe(true)
    expect(actions.perform('toolPen')).toBe(true)
    expect(actions.perform('delete')).toBe(false)
    expect(session.canUndo()).toBe(false)

    selection.select(['a'], frame.id)
    actions.perform('toolRect')
    expect(actions.perform('deselect')).toBe(true)
    expect(idsOf(selection.current())).toEqual(['a'])
    expect(actions.perform('deselect')).toBe(true)
    expect(selection.current()).toBeNull()

    selection.select(['a'], frame.id)
    actions.perform('nudgeRight')
    expect(actions.perform('undo')).toBe(false)
    expect(log).toContain('fitAll')
  })

  it('groups, refuses cross-parent wraps, and ungroups preserving drawn positions and flow safety', () => {
    const { actions, session, selection, frame, at, log } = harness()
    session.run('node.group', { ids: ['b'], id: 'g' })
    const before = session.design()
    selection.select(['a', 'inRow'], frame.id)
    actions.perform('group')
    expect(log).toContain('refused apart')
    expect(session.design().nodes).toEqual(before.nodes)

    selection.select(['row'], frame.id)
    expect(actions.perform('ungroup')).toBe(true)
    expect([session.design().nodes.row, session.design().nodes.inRow?.parentId, at('inRow')]).toEqual([
      undefined,
      'sq',
      { x: 100, y: 500 },
    ])
    session.undo()
    expect(session.design().nodes.inRow?.parentId).toBe('row')

    // Box in a flow whose auto layout would displace children stays whole without undo noise.
    const flow = harness(false, FLOW)
    const beforeDrawn = flow.drawn()
    flow.selection.select(['hugging'], flow.frame.id)
    expect(flow.actions.perform('ungroup')).toBe(true)
    expect(flow.drawn()).toEqual(beforeDrawn)
    expect([flow.session.design().nodes.hugging?.type, flow.session.canUndo()]).toEqual(['box', false])
  })

  it('aligns, distributes, and nudges layers including turned layers, flow layers, and hidden flow layers', () => {
    const { actions, selection, frame, at, log } = harness()
    selection.select(['a', 'b', 'c'], frame.id)
    actions.perform('distributeHorizontal')
    expect([at('a'), at('b'), at('c')]).toEqual([
      { x: 100, y: 100 },
      { x: 400, y: 300 },
      { x: 700, y: 120 },
    ])

    selection.select(['b', 'c', 'inRow'], frame.id)
    actions.perform('alignTop')
    expect(log).toContain('placedByLayout')
    expect([at('b'), at('inRow')]).toEqual([
      { x: 400, y: 120 },
      { x: 0, y: 0 },
    ])

    // Turned layer aligns by its drawn bounds and nudges along frame axes.
    const turned = harness(false, TURNED)
    turned.selection.select(['tilt'], turned.frame.id)
    turned.actions.perform('alignLeft')
    const drawn = turned.boxes.drawnBoxOf(turned.frame, 'tilt')
    expect(drawn?.rotation).toBe(30)
    expect(drawn && boundsOf([drawn]).x).toBeCloseTo(0, 0)

    const centre = (id: string) => {
      const box = turned.boxes.drawnBoxOf(turned.frame, id)
      const c = box ? centreOf(box) : { x: NaN, y: NaN }
      return { x: Math.round(c.x), y: Math.round(c.y) }
    }
    turned.selection.select(['a', 'inTurned'], turned.frame.id)
    const was = [centre('a'), centre('inTurned')]
    turned.actions.perform('nudgeRightFar')
    expect([centre('a'), centre('inTurned')]).toEqual(was.map(({ x, y }) => ({ x: x + 10, y })))

    // Hidden layer in a flow nudges by stored coordinates without changing order.
    const flow = harness(false, FLOW)
    flow.session.run('node.update', { ids: ['fixed'], patch: { visible: false } })
    const order = () => childrenOf(flow.session.design(), 'flow').map(([id]) => id)
    const beforeOrder = order()
    flow.selection.select(['fixed'], flow.frame.id)
    flow.actions.perform('nudgeRight')
    expect(order()).toEqual(beforeOrder)
    expect(flow.session.design().nodes.fixed?.props).toMatchObject({ x: 1, y: 0 })
    expect(flow.log).not.toContain('placedByLayout')
  })

  it('orders, locks, hides, and deletes layers in one frame without mutating linked copies', () => {
    const { actions, session, selection, frame } = harness(false, APART)
    const before = JSON.parse(JSON.stringify(session.design())) as Design
    const copyBefore = before.nodes['wide-a']
    selection.select(['a'], frame.id)
    expect(actions.perform('lock')).toBe(true)
    expect(session.design().nodes.a?.lock).toEqual({
      move: true,
      resize: true,
      content: true,
      style: true,
      delete: true,
    })
    actions.perform('delete')
    expect(session.design().nodes.a).toBeDefined()
    expect(session.design().nodes['wide-a']).toEqual(copyBefore)
    actions.perform('lock')
    expect(session.design().nodes.a?.lock).toBeUndefined()

    actions.perform('hide')
    expect(session.design().nodes.a?.props.visible).toBe(false)
    expect(session.design().nodes['wide-a']).toEqual(copyBefore)

    actions.perform('delete')
    expect(session.design().nodes.a).toBeUndefined()
    session.undo()
    expect(session.design().nodes.a).toBeDefined()
  })

  it('deletes, duplicates, nudges, and selects all on a picked frame cleanly with undo', () => {
    const { actions, frameActions, session, selection, frame, wide, log } = harness()
    frameActions.onFrameDelete((name) => log.push(`deleted ${name}`))

    selection.pickFrame(frame.id)
    expect(actions.perform('duplicate')).toBe(true)
    const copy = selection.pickedFrame() ?? ''
    expect(copy).not.toBe(frame.id)
    const links = Object.values(session.design().nodes)
      .filter((node) => node.parentId === copy)
      .map((node) => node.link)
    expect(links.sort()).toEqual(['a', 'b', 'c', 'pin', 'row'])
    session.undo()
    expect(session.design().frames[copy]).toBeUndefined()

    selection.pickFrame(wide.id)
    actions.perform('nudgeRight')
    actions.perform('nudgeDownFar')
    expect(session.design().frames[wide.id]).toMatchObject({ x: 1281, y: 10 })

    selection.pickFrame(frame.id)
    expect(actions.perform('delete')).toBe(true)
    expect([session.design().frames[frame.id], session.design().nodes.a, selection.pickedFrame()]).toEqual([
      undefined,
      undefined,
      null,
    ])
    expect(session.design().nodes['wide-a']).toBeDefined()
    expect(log).toContain('deleted Square')
    session.undo()
    expect(session.design().frames[frame.id]).toBeDefined()
  })

  it('computes cropItemOf and enforces read-only/locked boundaries', () => {
    const { session } = harness(false, PHOTOS)
    expect(cropItemOf(session.design(), ['photo'])).toEqual({ id: 'photo', path: false })
    expect(cropItemOf(session.design(), ['zig'])).toEqual({ id: 'zig', path: true })
    expect(cropItemOf(session.design(), ['photo'], { readOnly: true })).toBeNull()
    session.run('node.lock', { ids: ['photo'], lock: { style: true } })
    expect(cropItemOf(session.design(), ['photo'])).toBeNull()
  })

  describe('across frames', () => {
    it('splits, toggles, and expands linked copies across frames respecting locks and page boundaries', () => {
      const { session, frame, wide } = harness()
      const design = session.design()
      const sel = [...pairsIn(wide.id, ['wide-a']), ...pairsIn(frame.id, ['a', 'b'])]
      expect(byFrame(sel)).toEqual([
        { frameId: wide.id, ids: ['wide-a'] },
        { frameId: frame.id, ids: ['a', 'b'] },
      ])
      expect(toggled(pairsIn(frame.id, ['a']), { id: 'wide-a', frameId: wide.id }, design)).toEqual([
        ...pairsIn(frame.id, ['a']),
        ...pairsIn(wide.id, ['wide-a']),
      ])
      expect(toggled(pairsIn(frame.id, ['b']), { id: 'wide-a', frameId: wide.id }, design)).toEqual(
        pairsIn(wide.id, ['wide-a']),
      )
      expect(withCopies(pairsIn(frame.id, ['a']), design)).toEqual([
        ...pairsIn(frame.id, ['a']),
        ...pairsIn(wide.id, ['wide-a']),
      ])
      session.run('node.lock', { ids: ['wide-a'], lock: { move: true } })
      expect(withCopies(pairsIn(frame.id, ['a']), session.design())).toEqual(pairsIn(frame.id, ['a']))
    })

    it('nudges, deletes, groups, masks, and duplicates across frames as single undo steps respecting locks', () => {
      const { actions, session, selection, frame, wide, at } = harness()
      session.run('node.lock', { ids: ['a'], lock: { move: true } })
      selection.selectAcross([...pairsIn(wide.id, ['wide-a']), ...pairsIn(frame.id, ['a'])])
      actions.perform('nudgeRight')
      expect([at('wide-a'), at('a')]).toEqual([
        { x: 101, y: 100 },
        { x: 100, y: 100 },
      ])

      // Grouping across frames creates one group per frame as one undo step.
      session.run('node.lock', { ids: ['a'], lock: { move: false } })
      selection.selectAcross([...pairsIn(frame.id, ['a', 'b']), ...pairsIn(wide.id, ['wide-a'])])
      actions.perform('group')
      const groups = selection.current() ?? []
      expect(groups.map((layer) => layer.frameId)).toEqual([frame.id, wide.id])
      session.undo()
      expect([session.design().nodes.a?.parentId, session.design().nodes['wide-a']?.parentId]).toEqual([
        frame.id,
        wide.id,
      ])

      // Masking a lone layer wraps it in a Mask group (never a loose mask).
      selection.select(['wide-a'], wide.id)
      actions.perform('mask')
      const [maskGroup = ''] = idsOf(selection.current())
      expect(session.design().nodes[maskGroup]?.type).toBe('group')
      expect(session.design().nodes['wide-a']?.props.mask).toBe('alpha')
      session.undo()

      // Deleting across frames removes all selected in one undo step.
      selection.selectAcross([...pairsIn(frame.id, ['a', 'b']), ...pairsIn(wide.id, ['wide-a'])])
      actions.perform('delete')
      expect(['a', 'b', 'wide-a'].map((id) => session.design().nodes[id])).toEqual([undefined, undefined, undefined])
      session.undo()
      expect(['a', 'b', 'wide-a'].every((id) => session.design().nodes[id])).toBe(true)
    })

    it('selects same fill and same font across frames on the page', async () => {
      const { core, end } = await testEditor(COPIES)
      try {
        core.select(['wide-badge', 'mark', 'story-dot'])
        expect(core.setProps(core.selection(), () => ({ fills: [{ type: 'solid', color: '#E5484DFF' }] }))).toBe(true)
        core.select(['wide-badge', 'badge'])
        core.perform('selectSameFill')
        expect(core.selection()).toEqual(['wide-badge', 'mark', 'story-dot'])
        core.select(['story-cta'])
        core.perform('selectSameFont')
        expect(core.selection()).toEqual([
          'story-cta',
          'cta',
          'headline',
          'story-headline',
          'wide-cta',
          'wide-headline',
        ])
      } finally {
        end()
      }
    })
  })
})
