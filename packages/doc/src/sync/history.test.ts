// Per-person sync undo/redo history: remote-write preservation, create/delete/link-swap inversion,
// waiting & split steps, placedSince refusal/fallback, and reload/catch-up resilience.
import { describe, expect, it } from 'vitest'

import type { Change, DesignRecords, Target } from '@dazbee/schema'

import { sameValue } from '../same-value.ts'
import { linkedDesign, testDesign } from '../test-design.ts'
import { BACK, Step, Touches } from './history.ts'
import { openServer } from './server.ts'
import { DesignState } from './state.ts'
import { comeBack, down, edit, exchange, joinClient, testServer, testServerOptions, up } from './test-session.ts'

const badgeProps = { x: 900, y: 40, width: 120, height: 120, shape: { kind: 'ellipse' } }
const layerKey = (id: string, key: string): Target => ({ part: 'layer', id, key })
const prop = (id: string, name: string): Target => ({ part: 'layer', id, key: 'props', prop: name })
const binding = (id: string, property: string): Target => ({ part: 'layer', id, key: 'bindings', prop: property })
const set = (value: Target, to: unknown): Change => ({ op: 'set', value, to })

function session() {
  const server = testServer()
  const a = joinClient(server)
  const b = joinClient(server)
  return { server, a, b, everyone: [a, b] }
}

describe('sync history (Step)', () => {
  it('undoes/redoes only own writes (including bindings), leaving later remote edits intact', () => {
    const { server, a, b, everyone } = session()
    exchange(server, a, edit(a, 'edit', set(layerKey('box', 'name'), 'Mine'), set(prop('box', 'x'), 10)), everyone)
    exchange(server, b, edit(b, 'move', set(prop('box', 'x'), 99)), everyone)
    exchange(server, a, a.undo(), everyone)
    expect(server.state().get('layer', 'box')).toMatchObject({ name: 'Box', props: { x: 99 } })
    exchange(server, a, a.redo(), everyone)
    expect(server.state().get('layer', 'box')).toMatchObject({ name: 'Mine', props: { x: 99 } })

    // Whole-bindings overwrite by another tab blocks undo of earlier per-binding write.
    exchange(server, a, edit(a, 'bind', set(binding('box', 'fill'), 'brand:primary')), everyone)
    const whole = set(layerKey('box', 'bindings'), { fill: 'brand:accent' })
    exchange(
      server,
      b,
      edit(b, 'bind all', whole).map((m) => (m.type === 'changes' ? { ...m, changes: [whole] } : m)),
      everyone,
    )
    exchange(server, a, a.undo(), everyone)
    expect(server.state().get('layer', 'box')?.bindings).toEqual({ fill: 'brand:accent' })
  })

  it('inverts creates, deletes, and same-link swaps with exact ids/order keys, and assigns fresh links on collision', () => {
    const { server, a, b, everyone } = session()
    const start = server.state().toRecords()
    const badge = { type: 'graphic', parentId: 'sq', link: 'badge', index: 'a0V', name: 'Badge', props: badgeProps }
    exchange(server, a, edit(a, 'add', { op: 'create', part: 'layer', id: 'badge', record: badge }), everyone)
    exchange(server, a, a.undo(), everyone)
    expect(sameValue(server.state().toRecords(), start)).toBe(true)

    // Same-link swap round-trips cleanly.
    const box = server.state().get('layer', 'box')
    exchange(
      server,
      a,
      edit(
        a,
        'swap',
        { op: 'delete', part: 'layer', id: 'box' },
        { op: 'create', part: 'layer', id: 'swapped', record: { ...box, name: 'Swapped' } },
      ),
      everyone,
    )
    exchange(server, a, a.undo(), everyone)
    expect(sameValue(server.state().toRecords(), start)).toBe(true)

    // Restoring a deleted layer when another tab took its link gives a unique link.
    exchange(server, a, edit(a, 'delete', { op: 'delete', part: 'layer', id: 'box' }), everyone)
    exchange(
      server,
      b,
      edit(b, 'copy', { op: 'create', part: 'layer', id: 'copy', record: { ...box, name: 'Copy' } }),
      everyone,
    )
    exchange(server, a, a.undo(), everyone)
    expect([server.state().get('layer', 'box')?.link, server.state().get('layer', 'copy')?.link]).toEqual([
      'box-2',
      'box',
    ])
  })

  it('keeps frames/groups another tab populated (placedSince), falls back to frame when group is gone, and splits partial undos', () => {
    const { server, a, b, everyone } = session()
    const start = server.state().toRecords()
    exchange(
      server,
      a,
      edit(a, 'delete', { op: 'delete', part: 'layer', id: 'box' }, { op: 'delete', part: 'layer', id: 'banner-box' }),
      everyone,
    )
    exchange(server, b, edit(b, 'delete frame', { op: 'delete', part: 'frame', id: 'sq' }), everyone)
    exchange(server, a, a.undo(), everyone)
    expect([Boolean(server.state().get('layer', 'banner-box')), a.undoName(), a.redoName()]).toEqual([
      true,
      undefined,
      'delete',
    ])
    exchange(server, b, b.undo(), everyone)
    expect(a.undoName()).toBe('delete')
    exchange(server, a, a.undo(), everyone)
    expect(sameValue(server.state().toRecords(), start)).toBe(true)

    // Group populated by another tab resists undo delete with placedSince.
    const s2 = session()
    const g = {
      type: 'group',
      parentId: 'sq',
      link: 'g',
      index: 'a5',
      name: 'G',
      props: { x: 0, y: 0, width: 1, height: 1 },
    }
    exchange(
      s2.server,
      s2.a,
      edit(s2.a, 'group', { op: 'create', part: 'layer', id: 'g', record: g }, set(layerKey('box', 'parentId'), 'g')),
      s2.everyone,
    )
    exchange(s2.server, s2.b, edit(s2.b, 'delete', { op: 'delete', part: 'layer', id: 'box' }), s2.everyone)
    const undoA = s2.a.undo()
    const outB = up(s2.server, s2.b, s2.b.undo())
    const outA = up(s2.server, s2.a, undoA)
    for (const c of s2.everyone) down(c, [...outB, ...outA])
    expect(s2.a.takeNotices()).toEqual([
      { kind: 'rejected', changeSetId: 2, changeSetKind: 'undo', reason: 'placedSince' },
    ])
    expect(s2.server.state().get('layer', 'box')?.parentId).toBe('g')
  })

  it('drops rejected edits and queued undos behind them, and preserves waiting undos across reload/restart/catch-up', () => {
    const { server, a, b } = session()
    const outB = up(server, b, edit(b, 'delete', { op: 'delete', part: 'layer', id: 'box' }))
    const rename = edit(a, 'rename', set(layerKey('box', 'name'), 'Gone'), set(layerKey('banner-box', 'name'), 'Kept?'))
    expect(a.undo()).toEqual([])
    const outA = up(server, a, rename)
    down(a, [...outB, ...outA])
    expect([a.canUndo(), a.canRedo(), a.queued(), server.state().get('layer', 'banner-box')?.name]).toEqual([
      false,
      false,
      0,
      'Box',
    ])

    // Waiting undo survives server restart and whole-design catch-up.
    let srv = testServer()
    const [c1, c2] = [joinClient(srv), joinClient(srv)]
    const start = srv.state().toRecords()
    exchange(srv, c1, edit(c1, 'delete', { op: 'delete', part: 'layer', id: 'box' }), [c1, c2])
    const undo = c1.undo()
    down(c2, up(srv, c2, edit(c2, 'delete frame', { op: 'delete', part: 'frame', id: 'sq' })))
    up(srv, c1, undo)
    const saved = srv.save()
    srv = openServer({ saved, journal: [], lastEntry: saved.entry }, testServerOptions())
    exchange(srv, c1, comeBack(srv, c1), [c1])
    exchange(srv, c2, comeBack(srv, c2), [c1, c2])
    expect(c1.canUndo()).toBe(false)
    exchange(srv, c2, c2.undo(), [c1, c2])
    exchange(srv, c1, c1.undo(), [c1, c2])
    expect(sameValue(srv.state().toRecords(), start)).toBe(true)

    // Snapshot catch-up preserves redo when layer was moved out of deleted page, and split step tracks remote writes.
    const s3 = testServer(linkedDesign(), { limits: { logChangeSets: 1 } })
    const [x, y] = [joinClient(s3), joinClient(s3)]
    const rmPage = edit(x, 'delete page', { op: 'delete', part: 'page', id: 'p2' })
    const mv = up(s3, y, edit(y, 'move', set(layerKey('far-bg', 'parentId'), 'other')))
    x.disconnect()
    down(y, [...mv, ...up(s3, x, rmPage)])
    for (const n of [1, 2]) exchange(s3, y, edit(y, 'rename', set(layerKey('bg', 'name'), `bg ${n}`)), [y])
    expect(comeBack(s3, x)).toEqual([])
    exchange(s3, x, x.undo(), [x, y])
    exchange(s3, x, x.redo(), [x, y])
    expect([s3.state().get('page', 'p2'), s3.state().get('layer', 'far-bg')?.parentId]).toEqual([undefined, 'other'])

    // Split step ignores record recreated by another tab.
    const pre = DesignState.fromRecords(testDesign() as unknown as DesignRecords)
    const post = pre.overlay()
    const mine = [set(layerKey('box', 'name'), 'M'), set(layerKey('headline', 'name'), 'M')]
    for (const c of mine) post.apply(c, 'strict')
    const st = Step.of('rename', pre, post, mine)
    const view = post.overlay()
    view.apply({ op: 'delete', part: 'layer', id: 'headline' }, 'strict')
    const after = view.overlay()
    for (const c of st.toward(BACK, view)) after.apply(c, 'strict')
    const rest = st.split(BACK, after) as Step
    const theirs: Change = {
      op: 'create',
      part: 'layer',
      id: 'headline',
      record: { ...pre.get('layer', 'headline'), name: 'Theirs' },
    }
    rest.othersWrote(Touches.of([theirs]))
    after.apply(theirs, 'strict')
    expect(rest.toward(BACK, after)).toEqual([])
  })
})
