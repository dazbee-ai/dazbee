// Presence (server & client) and live previews (tuples, C41 precedence, lifecycle clearing).
import { describe, expect, it } from 'vitest'

import {
  type Change,
  type Member,
  PEOPLE_COLOURS,
  type Presence,
  type ServerMessage,
  type Target,
} from '@dazbee/schema'

import { testDesign } from '../test-design.ts'
import { type Client, openClient, type Outgoing } from './client.ts'
import { fromTuples, previews, toTuples } from './previews.ts'
import { openServer, type Who } from './server.ts'
import { DesignState } from './state.ts'
import { BOB, editor, fresh, joined, testOptions, to, viewer } from './test-server.ts'
import { comeBack, down, exchange, joinClient, testServer, up, who, wire } from './test-session.ts'

const CAT: Member = { userId: 'cat', workspaceId: 'w1' }
const HERE: Presence = { page: 'p1', pointer: [120.5, 40], selection: ['badge'], frame: null }
const agentTab = (agent = 'Claude (agent)', member?: Member): Who => ({ ...editor(member), agent })
const presenceMsg = (p: Presence = HERE) => ({ type: 'presence', ...p })
const heardPresence = (messages: ServerMessage[]) => messages.filter((m) => m.type === 'presence')

const prop = (id: string, key: string): Target => ({ part: 'layer', id, key: 'props', prop: key })
const name = (id: string): Target => ({ part: 'layer', id, key: 'name' })
const set = (value: Target, toVal: unknown): Change => ({ op: 'set', value, to: toVal })
const moveBox = (x: number) => [set(prop('box', 'x'), x)]
const boxX = (c: Client) =>
  [c.shown().get('layer', 'box')?.props, c.working().get('layer', 'box')?.props].map((p) => (p as { x: number }).x)

function previewing(c: Client, ...changes: Change[]): Outgoing {
  c.open()
  for (const ch of changes) c.write(ch)
  const msg = c.preview()
  if (!msg) throw new Error('no preview')
  return msg
}

describe('server presence', () => {
  it('relays presence to other members (not own tabs), assigns reusable member colours, and replays latest on join', () => {
    const server = openServer(fresh(), testOptions())
    const a = joined(server)
    const a2 = joined(server)
    const b = joined(server, editor(BOB))
    const v = joined(server, viewer(CAT))
    expect([a.welcome.presence, a.welcome.presenceNote]).toEqual([true, true])

    const out = server.receive(a.tabId, presenceMsg(), 60)
    expect([to(a.tabId, out), to(a2.tabId, out)]).toEqual([[], []])
    expect(to(b.tabId, out)).toEqual([{ type: 'presence', tabId: a.tabId, person: 1, colour: 0, presence: HERE }])
    expect(to(v.tabId, out)).toHaveLength(1)

    // New joiner receives latest presence; colour wraps after PEOPLE_COLOURS.length.
    const d = joined(server, editor({ userId: 'dan', workspaceId: 'w1' }))
    expect(heardPresence(to(d.tabId, d.out))).toMatchObject([{ tabId: a.tabId, presence: HERE }])
    for (let i = 0; i < PEOPLE_COLOURS.length; i++) joined(server, editor({ userId: `u${i}`, workspaceId: 'w1' }))
    server.leave(a.tabId)
    const afterLeave = joined(server, editor({ userId: 'z', workspaceId: 'w1' }))
    expect(
      heardPresence(to(afterLeave.tabId, afterLeave.out)).some((m) => m.type === 'presence' && m.tabId === a.tabId),
    ).toBe(false)
  })

  it('handles agent presence notes (sanitized, agent-only), byte cap, and invalid presence closes', () => {
    const server = openServer(fresh(), { ...testOptions(), limits: { presenceBytes: 120 } })
    const ann = joined(server)
    const bob = joined(server, editor(BOB))
    const claude = joined(server, agentTab())

    // Person's note is stripped; agent's note reaches its own member sanitized and marked agent: true.
    expect(to(bob.tabId, server.receive(ann.tabId, presenceMsg({ ...HERE, note: 'Secret' }), 60))).toEqual([
      { type: 'presence', tabId: ann.tabId, person: 1, colour: 0, presence: HERE },
    ])
    const agentOut = server.receive(claude.tabId, presenceMsg({ ...HERE, note: '\u202Ehi\ttab' }), 80)
    expect(to(ann.tabId, agentOut)).toEqual([
      {
        type: 'presence',
        tabId: claude.tabId,
        person: 3,
        colour: 2,
        agent: true,
        presence: { ...HERE, note: 'hi tab' },
      },
    ])
    expect(to(bob.tabId, server.receive(ann.tabId, presenceMsg(), 121))).toEqual([])
    expect(server.receive(claude.tabId, presenceMsg({ ...HERE, note: 'x'.repeat(101) }), 120)).toMatchObject({
      close: 4400,
    })
    expect(
      server.receive(ann.tabId, { type: 'presence', page: 'p1', pointer: [0], selection: [], frame: null }, 60),
    ).toMatchObject({ close: 4400 })
  })
})

describe('client presence', () => {
  it('tracks latest presence per tab, clears on leave/disconnect/welcome, and gates on server capability flags', () => {
    const server = testServer()
    const a = joinClient(server)
    const b = joinClient(server, who(BOB))
    const claude = joinClient(server, { ...who(), agent: 'Claude (agent)' })
    const here = { page: 'p1', pointer: [1, 2] as [number, number], selection: ['box'], frame: null, note: 'Work' }

    const bMsg = b.presenceMessage(here)
    const cMsg = claude.presenceMessage(here)
    if (!bMsg || !cMsg) throw new Error('missing presence message')
    down(a, up(server, b, [bMsg]))
    down(a, up(server, claude, [cMsg]))
    expect(a.presence().get(claude.tabId())).toMatchObject({ agent: true, presence: here })
    a.receive({ type: 'left', tabId: b.tabId() })
    expect([...a.presence().keys()]).toEqual([claude.tabId()])

    a.disconnect()
    expect([a.presence().size, a.presenceMessage(here)]).toEqual([0, undefined])

    // Capability gating for older servers without presence or presenceNote.
    const j = server.join(wire({ type: 'hello', protocol: 1, token: 't', waiting: 0 }), who())
    if ('close' in j) throw new Error(j.reason)
    const firstOut = j.out[0]
    if (!firstOut) throw new Error('missing welcome message')
    const oldWelcome = wire(firstOut.message as Extract<ServerMessage, { type: 'welcome' }>) as Partial<
      Extract<ServerMessage, { type: 'welcome' }>
    >
    delete oldWelcome.presenceNote
    expect(openClient(oldWelcome as ServerMessage).presenceMessage(here)).not.toHaveProperty('note')
    expect(openClient(oldWelcome as ServerMessage, { presenceNeedsNote: true }).presenceMessage(here)).toBeUndefined()
    delete oldWelcome.presence
    expect(openClient(oldWelcome as ServerMessage).presenceMessage(here)).toBeUndefined()
  })
})

describe('previews & tuples', () => {
  it('round-trips compact tuples, isolates previews from confirmed state (I4), and puts own open step on top (C41)', () => {
    const changes: Change[] = [
      set(prop('box', 'x'), 10),
      { op: 'set', value: prop('box', 'rotation') },
      set(name('box'), 'Box'),
      { op: 'create', part: 'page', id: 'p2', record: { name: 'P2', order: 'a1' } },
      { op: 'delete', part: 'frame', id: 'sq' },
    ]
    expect(fromTuples(wire(toTuples(changes)))).toEqual(changes)

    const shown = previews()
    shown.take(2, 3, moveBox(10))
    expect(shown.accepted(2, 3).size).toBe(0)
    expect([...shown.accepted(2, 4)]).toEqual(['layer/box'])
    expect(shown.take(2, 3, moveBox(30)).size).toBe(0)

    const under = DesignState.fromRecords(wire(testDesign()) as never)
    shown.take(3, 0, moveBox(30))
    shown.take(4, 0, [set(prop('banner-box', 'opacity'), 'bad')])
    const drawn = shown.shown(under, moveBox(99))
    expect(drawn.get('layer', 'box')?.props).toMatchObject({ x: 99 })
    expect(drawn.get('layer', 'banner-box')).toBe(under.get('layer', 'banner-box'))
    expect(under.get('layer', 'box')?.props).toMatchObject({ x: 100 })
  })

  it('sends net previews, enforces size/offline/viewer limits, and clears on accept, cancel, reject, disconnect, and reconnect', () => {
    const server = testServer(undefined, { limits: { logChangeSets: 1 } })
    const [a, b] = [joinClient(server, who(), { limits: { previewBytes: 200 } }), joinClient(server)]

    const late = up(server, a, [previewing(a, ...moveBox(10))])
    down(b, late)
    expect(boxX(b)).toEqual([10, 100])
    exchange(server, a, a.end('move'), [a, b])
    expect(b.previews().size).toBe(0)
    down(b, late)
    expect(b.previews().size).toBe(0)

    // Oversized preview clears previously sent preview; cancel clears too; disconnect drops all.
    previewing(a, ...moveBox(20))
    a.write(set(name('box'), 'x'.repeat(300)))
    expect([a.preview(), a.preview()]).toEqual([{ type: 'preview', after: 1, changes: [] }, undefined])
    a.cancel()

    down(b, up(server, a, [previewing(a, ...moveBox(30))]))
    expect(b.previews().size).toBe(1)
    b.disconnect()
    expect(b.previews().size).toBe(0)
    a.cancel()
    expect(comeBack(server, b)).toEqual([])
    expect(joinClient(server, who(undefined, 'view')).preview()).toBeUndefined()
  })
})
