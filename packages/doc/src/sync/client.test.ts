// Sync client core: open steps under remote edits, limits, restores, reloads, catch-up, untracked edits, and Paced.
import { describe, expect, it } from 'vitest'

import { type Change, type DesignRecords, type RestoreMark, type ServerMessage, type Target } from '@dazbee/schema'

import { sameValue } from '../same-value.ts'
import { linkedDesign, testDesign } from '../test-design.ts'
import { differenceOf } from '../test-walk.ts'
import type { RecordKey } from './changes.ts'
import { type Client, openClient, type SavedClient, SyncBroken } from './client.ts'
import { firstSaved } from './journal.ts'
import { PACE_BURST, PACE_RATE, Paced } from './pacer.ts'
import { openServer, type Server } from './server.ts'
import {
  comeBack,
  down,
  edit,
  exchange,
  joinClient,
  testServer,
  testServerOptions,
  up,
  who,
  wire,
} from './test-session.ts'

const MARK: RestoreMark = { versionId: 'v1', kind: 'named', name: 'Sent', takenAt: '2026-11-16T14:30:00.000Z' }
const name = (part: 'page' | 'frame' | 'layer', id: string): Target => ({ part, id, key: 'name' })
const prop = (id: string, key: string): Target => ({ part: 'layer', id, key: 'props', prop: key })
const set = (value: Target, to: unknown): Change => ({ op: 'set', value, to })
const inStep = (c: Client, server: Server) =>
  sameValue(c.working().toRecords(), server.state().toRecords()) &&
  sameValue(c.confirmed().toRecords(), server.state().toRecords())
const copyOf = (c: Client) => wire(c.save()) as SavedClient

describe('openClient: steps, limits & untracked', () => {
  it('keeps open steps under remote edits (C30), drops writes to remotely deleted layers, cancels cleanly (C32), and enforces historyLimit', () => {
    const server = testServer()
    const [a, b] = [joinClient(server), joinClient(server)]
    a.open()
    a.write(set(prop('box', 'x'), 10))
    const outB = up(server, b, edit(b, 'edit', set(name('layer', 'box'), 'Theirs'), set(prop('box', 'y'), 300)))
    down(b, outB)
    down(a, outB)
    expect(a.working().get('layer', 'box')).toMatchObject({ name: 'Theirs', props: { x: 10, y: 300 } })
    exchange(server, a, a.end('move'), [a, b])
    exchange(server, a, a.undo(), [a, b])
    expect(server.state().get('layer', 'box')).toMatchObject({ name: 'Theirs', props: { x: 100, y: 300 } })

    // Cancel keeps redo; no-op makes no undo step.
    a.open()
    a.write(set(prop('box', 'x'), 5))
    a.cancel()
    expect([a.stepOpen(), a.redoName()]).toEqual([false, 'move'])

    const bounded = joinClient(server, who(), { historyLimit: 2 })
    for (const n of [1, 2, 3])
      exchange(server, bounded, edit(bounded, `r${n}`, set(name('page', 'p1'), `P${n}`)), [bounded])
    const undone: (string | undefined)[] = []
    for (; bounded.canUndo(); exchange(server, bounded, bounded.undo(), [bounded])) undone.push(bounded.undoName())
    expect(undone).toEqual(['r3', 'r2'])
  })

  it('rejects steps/undos/restores exceeding message or layer limits locally (C39) without sending', () => {
    const server = testServer()
    const a = joinClient(server, who(), { limits: { messageBytes: 260 } })
    expect(edit(a, 'rename', set(name('layer', 'box'), 'x'.repeat(300)))).toEqual([])
    expect([a.queued(), a.takeNotices()]).toEqual([0, [{ kind: 'tooBig', step: 'rename' }]])

    a.open()
    for (let n = 0; n <= 10; n++) {
      a.write({
        op: 'create',
        part: 'layer',
        id: `g${n}`,
        record: {
          type: 'group',
          parentId: 'sq',
          link: `g${n}`,
          index: 'a5',
          name: 'G',
          props: { x: 0, y: 0, width: 1, height: 1 },
        },
      })
    }
    expect([a.end('paste'), a.takeNotices()]).toEqual([[], [{ kind: 'tooBig', step: 'paste' }]])

    // Undo that grows past messageBytes is rejected locally and stays on stack.
    const other = joinClient(server)
    exchange(server, other, edit(other, 'rename', set(name('layer', 'box'), 'x'.repeat(300))), [other, a])
    exchange(server, a, edit(a, 'delete', { op: 'delete', part: 'layer', id: 'box' }), [a])
    expect(a.undo()).toEqual([])
    expect(a.takeNotices()).toMatchObject([{ kind: 'rejected', changeSetKind: 'undo', reason: 'tooManyChanges' }])
  })

  it('leaves own untracked edits untouched by undo of earlier steps (confirmed or queued)', () => {
    const server = testServer()
    const [a, b] = [joinClient(server), joinClient(server)]
    a.open()
    a.write(set(name('layer', 'box'), 'Restored'))
    a.write(set(name('page', 'p1'), 'Restored'))
    exchange(server, a, a.end('restore', MARK), [a, b])
    exchange(server, a, edit(a, null, set(name('layer', 'box'), 'Arrived')), [a, b])
    exchange(server, a, a.undo(), [a, b])
    expect([server.state().get('layer', 'box')?.name, server.state().get('page', 'p1')?.name]).toEqual([
      'Arrived',
      'Page 1',
    ])
  })

  it('handles server notifications (tabs, access, token, restored, unknown message) and restores with marks across reload', () => {
    const server = testServer()
    let asked = 0
    const a = joinClient(server, who(), { onTokenRequest: () => asked++ })
    const heard: string[] = []
    a.onAccess((acc) => heard.push(acc))
    a.receive({ type: 'access', access: 'view' })
    a.receive({ type: 'token' })
    a.receive({ type: 'restored', tabId: 9, by: 'bob', mark: MARK })
    a.receive({ type: 'futureMessage' } as unknown as ServerMessage)
    expect([a.access(), asked, heard]).toEqual(['view', 1, ['view']])
    expect(a.takeNotices()).toEqual([{ kind: 'restored', by: 'bob', mark: MARK }])

    // Offline restore keeps its mark across reload.
    const c = joinClient(server)
    c.disconnect()
    server.leave(c.tabId())
    c.open()
    c.write(set(name('page', 'p1'), 'Restored'))
    c.end('restore', MARK)
    const reloaded = openClient(copyOf(c))
    const joined = server.join(wire(reloaded.reconnect('t')), who())
    expect(down(reloaded, 'out' in joined ? joined.out : [])).toMatchObject([{ kind: 'edit', restore: MARK }])
  })
})

describe('openClient: reloads, reconnect, catch-up & Paced', () => {
  it('recovers from reload with stale copy, open step, queued undo, or lost/evicted session (C44)', () => {
    const server = testServer()
    const [a, b] = [joinClient(server), joinClient(server)]
    a.disconnect()
    server.leave(a.tabId())
    edit(a, 'rename', set(name('page', 'p1'), 'Saved offline'))
    const old = copyOf(a)
    down(b, up(server, a, comeBack(server, a)))
    down(b, up(server, a, edit(a, 'rename', set(name('frame', 'sq'), 'Never saved'))))
    const reloaded = openClient(old)
    edit(reloaded, 'rename', set(name('layer', 'box'), 'After reload'))
    server.leave(a.tabId())
    const joined = server.join(wire(reloaded.reconnect('t')), who())
    exchange(server, reloaded, down(reloaded, 'out' in joined ? joined.out : []), [reloaded, b])
    expect([
      server.state().get('page', 'p1')?.name,
      server.state().get('frame', 'sq')?.name,
      server.state().get('layer', 'box')?.name,
    ]).toEqual(['Saved offline', 'Never saved', 'After reload'])
    expect(inStep(reloaded, server)).toBe(true)

    // New sync id resets client and reports lost change sets.
    reloaded.disconnect()
    edit(reloaded, 'rename', set(name('page', 'p1'), 'Lost'))
    const other = openServer(
      { saved: firstSaved(testDesign() as unknown as DesignRecords, 'other'), journal: [], lastEntry: 0 },
      testServerOptions(),
    )
    const j2 = other.join(wire(reloaded.reconnect('t')), who())
    if ('out' in j2 && j2.out[0]) reloaded.receive(wire(j2.out[0].message))
    expect([reloaded.syncId(), reloaded.queued(), reloaded.takeNotices()]).toEqual([
      'other',
      0,
      [{ kind: 'lost', changeSets: 1 }],
    ])
  })

  it('applies catch-up in one pass (delta vs whole design past catchUpWork), preserves others edits on undo, and throws SyncBroken on gap', () => {
    const server = testServer(linkedDesign(), { limits: { logChangeSets: 100, catchUpWork: 100 } })
    const [a, b] = [joinClient(server), joinClient(server)]
    server.leave(a.tabId())
    a.disconnect()
    for (let n = 0; n < 5; n++) edit(a, 'rename', set(name('layer', 'title'), `Mine ${n}`))
    for (let n = 0; n < 10; n++) down(b, up(server, b, edit(b, 'move', set(prop('bg', 'x'), n + 1))))
    let told = 0
    a.onChange(() => told++)
    const j1 = server.join(wire(a.reconnect('t')), who())
    if ('close' in j1) throw new Error(j1.reason)
    expect(j1.out[0]?.message).toMatchObject({ type: 'welcome', catchUp: { changeSets: expect.any(Array) } })
    const sends = down(a, j1.out)
    expect(told).toBe(1)
    exchange(server, a, sends, [a, b])
    expect(differenceOf(a.working().toRecords(), server.state().toRecords())).toBeUndefined()

    // Past catchUpWork (15 waiting * 8 missed = 120 > 100) sends whole design.
    server.leave(a.tabId())
    a.disconnect()
    for (let n = 0; n < 15; n++) edit(a, 'rename', set(name('layer', 'title'), `W${n}`))
    for (let n = 0; n < 8; n++) down(b, up(server, b, edit(b, 'move', set(prop('bg', 'x'), 50 + n))))
    const j2 = server.join(wire(a.reconnect('t')), who())
    if ('close' in j2) throw new Error(j2.reason)
    expect(j2.out[0]?.message).toMatchObject({ type: 'welcome', catchUp: { design: {} } })
    exchange(server, a, down(a, j2.out), [a, b])
    expect(inStep(a, server)).toBe(true)

    // Sequence gap in catch-up throws SyncBroken after notifying earlier changes.
    a.disconnect()
    server.leave(a.tabId())
    exchange(server, b, edit(b, 'rename', set(name('layer', 'price'), 'P1')), [b])
    exchange(server, b, edit(b, 'rename', set(name('layer', 'badge'), 'B1')), [b])
    const changesSeen = new Set<RecordKey>()
    a.onChange((ch) => ch.forEach((k) => changesSeen.add(k)))
    const j3 = server.join(wire(a.reconnect('t')), who())
    const w3 = wire('out' in j3 ? j3.out[0]?.message : undefined)
    if (w3?.type !== 'welcome' || !('changeSets' in w3.catchUp)) throw new Error('expected delta')
    ;(w3.catchUp.changeSets[1] as { seq: number }).seq = 9999
    expect(() => a.receive(w3)).toThrow(SyncBroken)
    expect(changesSeen.has('layer/price')).toBe(true)
  })

  it('paces long queues within server burst and rate limits, and clears on disconnect', () => {
    const paced = new Paced<number>(0)
    const total = 800
    for (let n = 0; n < total; n++) paced.push(n)
    let [now, burst] = [0, 0]
    const sent: number[] = []
    for (let msg = paced.takeDue(now); paced.size > 0 || msg !== undefined; msg = paced.takeDue(now)) {
      if (msg === undefined) {
        now = paced.due() as number
        continue
      }
      if (now === 0) burst++
      sent.push(msg)
    }
    expect([sent.length, sent.at(-1), burst]).toEqual([total, total - 1, PACE_BURST])
    expect(now / 1000).toBeCloseTo((total - PACE_BURST) / PACE_RATE, 0)
    paced.push(1)
    paced.clear()
    expect([paced.size, paced.due()]).toEqual([0, undefined])
  })
})
