// Sync follow-ups for derived values (D6): touchedBy, followUp, crossing edits, limit drop,
// queued/rejected/reloaded follow-ups, and wait/retry behavior.
import { describe, expect, it } from 'vitest'

import type { Change, Target } from '@dazbee/schema'

import { linkedDesign } from '../test-design.ts'
import type { RecordKey } from './changes.ts'
import { type Client, type ClientOptions, openClient, type Outgoing } from './client.ts'
import { followUp, type Recompute, touchedBy } from './follow-up.ts'
import type { Server } from './server.ts'
import { DesignState } from './state.ts'
import { down, exchange, joinClient, testServer, up, who, wire } from './test-session.ts'
import { groupHeights, staleGroups, withGroupHeights, writeDerived } from './test-sim-edits.ts'

const set = (value: Target, to: unknown): Change => ({ op: 'set', value, to })
const height = (id: string, to: number) => set({ part: 'layer', id, key: 'props', prop: 'height' }, to)
const box = (id: string, holder: string, index: string): Change => ({
  op: 'create',
  part: 'layer',
  id,
  record: {
    type: 'box',
    parentId: holder,
    link: id,
    index,
    name: id,
    props: { x: 0, y: 0, width: 10, height: 10, fills: [] },
  },
})
const into = (id: string, holder: string, index: string): Change[] => [
  set({ part: 'layer', id, key: 'parentId' }, holder),
  set({ part: 'layer', id, key: 'index' }, index),
]

function session(tabs: number, recompute: Recompute = groupHeights, options: ClientOptions = {}) {
  const server = testServer(withGroupHeights(linkedDesign()))
  const clients = Array.from({ length: tabs }, () => joinClient(server, who(), { recompute, ...options }))
  return { server, clients }
}

function step(c: Client, ...changes: Change[]): Outgoing[] {
  const before = DesignState.fromRecords(c.working().toRecords())
  c.open()
  for (const ch of changes) c.write(ch)
  writeDerived(c, before, groupHeights)
  return c.end('edit')
}

function back(server: Server, c: Client): Outgoing[] {
  const joined = server.join(wire(c.reconnect('t')), who())
  if ('close' in joined) throw new Error(joined.reason)
  return joined.out.flatMap(({ message }) => c.receive(wire(message)))
}

const followUps = (messages: readonly Outgoing[]) =>
  messages.flatMap((m) => (m.type === 'changes' && m.kind === 'followUp' ? [m.changes] : []))

describe('touchedBy & followUp', () => {
  it('computes touched holders before/after move and emits only changed derived writes (or wait)', () => {
    const before = DesignState.fromRecords(wire(withGroupHeights(linkedDesign())) as never)
    const after = before.overlay()
    for (const c of into('title', 'sq', 'a9')) after.apply(c, 'lenient')
    expect([...touchedBy(before, after, ['layer/title'])].sort()).toEqual(['frame/sq', 'layer/grp', 'layer/title'])
    expect(followUp(after, new Set(['layer/grp']), groupHeights)).toEqual([height('grp', 20)])
    expect(followUp(before, new Set(['layer/grp']), groupHeights)).toEqual([])
    expect(followUp(before, new Set(['layer/grp']), () => 'wait')).toBe('wait')
  })
})

describe('openClient follow-ups', () => {
  it('sends a follow-up after crossing edits (accounting for queued edits), and drops oversized follow-ups cleanly', () => {
    const { server, clients } = session(2)
    const [a, b] = clients as [Client, Client]
    const outA = up(server, a, step(a, box('a1', 'grp', 'a5')))
    const outB = up(server, b, step(b, box('b1', 'grp', 'a6')))
    const second = step(b, box('b2', 'grp', 'a7'))
    expect(staleGroups(server.state())).toEqual(['grp'])
    down(a, outA)
    down(a, outB)
    down(b, outA)
    const sent = down(b, outB)
    expect(followUps(sent)).toEqual([[height('grp', 60)]])
    exchange(server, b, [...second, ...sent], [a, b])
    expect([staleGroups(server.state()), a.owes(), b.owes()]).toEqual([[], false, false])

    // Oversized follow-up is dropped and stops being owed.
    const long: Recompute = (st, touched) => {
      const w = groupHeights(st, touched)
      return w === 'wait' ? w : [...w, set({ part: 'layer', id: 'grp', key: 'name' }, 'x'.repeat(6000))]
    }
    const s2 = session(2, long, { limits: { messageBytes: 5000 } })
    const [c1, c2] = s2.clients as [Client, Client]
    const o1 = up(s2.server, c1, step(c1, box('a1', 'grp', 'a5')))
    const o2 = up(s2.server, c2, step(c2, box('b1', 'grp', 'a6')))
    down(c2, o1)
    expect([followUps(down(c2, o2)), c2.owes()]).toEqual([[], false])
  })

  it('recomputes after rejected change sets, preserves owed records across reload, and resolves open-step reloads', () => {
    const asked: RecordKey[][] = []
    const spy: Recompute = (st, touched) => (asked.push([...touched]), groupHeights(st, touched))
    const { server, clients } = session(2, spy)
    const [a, b] = clients as [Client, Client]
    const outA = up(server, a, step(a, { op: 'delete', part: 'layer', id: 'badge' }))
    const outB = up(server, b, step(b, ...into('badge', 'grp', 'a9')))
    down(b, outA)
    asked.length = 0
    down(b, outB)
    expect(asked.flat()).toEqual(expect.arrayContaining(['layer/badge', 'layer/grp', 'frame/sq']))

    // Waiting recompute preserves owed state across reload; open step under remote edit settles after reload.
    const s2 = session(2, () => 'wait')
    const [w1, w2] = s2.clients as [Client, Client]
    const wo1 = up(s2.server, w1, step(w1, box('a1', 'grp', 'a5')))
    const wo2 = up(s2.server, w2, step(w2, box('b1', 'grp', 'a6')))
    down(w2, wo1)
    down(w2, wo2)
    expect([w2.owes(), openClient(wire(w2.save()), { recompute: () => 'wait' }).owes()]).toEqual([true, true])

    const s3 = session(2)
    const [r1, r2] = s3.clients as [Client, Client]
    const before = DesignState.fromRecords(r1.working().toRecords())
    r1.open()
    r1.write(box('a1', 'grp', 'a5'))
    writeDerived(r1, before, groupHeights)
    exchange(s3.server, r2, step(r2, box('b1', 'grp', 'a6')), [r1, r2])
    const saved = wire(r1.save())
    s3.server.leave(r1.tabId())
    const reloaded = openClient(saved, { recompute: groupHeights })
    exchange(s3.server, reloaded, back(s3.server, reloaded), [reloaded])
    expect(staleGroups(s3.server.state())).toEqual([])
  })
})
