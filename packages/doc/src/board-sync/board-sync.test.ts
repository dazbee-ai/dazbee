// Board sync core tests: multi-user concurrent edits, role enforcement, live presence & drag
// previews, catch-up deltas on reconnect, journal replay, and page structure guards.
import { createHash } from 'node:crypto'

import { describe, expect, it } from 'vitest'

import { blankBoardContent, type BoardEntry, type BoardServerMessage, type BoardTabMessage } from '@dazbee/schema'

import { firstBoardSaved, openBoardClient, openBoardServer, replayBoard } from './index.ts'

const hashSecret = (s: string) => createHash('sha256').update(s).digest('hex')

function harness(syncId: string) {
  const saved = firstBoardSaved(blankBoardContent(), syncId)
  const server = openBoardServer({ saved, journal: [], lastEntry: 0 }, { hashSecret })
  const clients = new Map<number, ReturnType<typeof openBoardClient>>()
  const deliver = (outgoing: ReturnType<typeof server.receive>) => {
    if ('close' in outgoing) throw new Error(`unexpected close: ${outgoing.reason}`)
    for (const item of outgoing) {
      if (item.to === 'all') {
        for (const [id, client] of clients) if (id !== item.except) client.receive(item.message)
      } else clients.get(item.to)?.receive(item.message)
    }
  }
  const join = (
    name: string,
    userId: string,
    access: 'edit' | 'view' = 'edit',
    hooks: {
      onPreview?: (_tabId: number, changes: unknown) => void
      onRejected?: (_id: number, reason: string) => void
    } = {},
  ) => {
    const out: BoardTabMessage[] = []
    const client = openBoardClient(blankBoardContent(), { send: (m) => out.push(m), ...hooks })
    const who = { member: { userId, workspaceId: 'w1' }, name, access }
    const joined = server.join(client.hello(`tok-${name}`), who)
    if ('close' in joined) throw new Error(joined.reason)
    clients.set(joined.tabId, client)
    deliver(joined.out)
    const flush = () => {
      for (const msg of out.splice(0)) deliver(server.receive(joined.tabId, msg, 200))
    }
    return { client, tabId: joined.tabId, who, out, flush }
  }
  return { saved, server, clients, deliver, join }
}

describe('board sync core', () => {
  it('merges concurrent edits, relays presence & previews, rejects viewers, catches up on reconnect, and replays journal', () => {
    const { saved, server, clients, deliver, join } = harness('sync-b1')
    const previewsForB: unknown[] = []
    const rejectedForR: string[] = []
    const a = join('Ann', 'u1')
    const b = join('Bob', 'u2', 'edit', { onPreview: (_id, changes) => previewsForB.push(changes) })
    const r = join('Rev', 'u3', 'view', { onRejected: (_id, reason) => rejectedForR.push(reason) })

    expect(a.client.tabs()[b.tabId]).toBe('Bob')
    expect(r.client.access()).toBe('view')

    // Concurrent creates at base seq 0
    a.client.edit([
      {
        op: 'create',
        part: 'picture',
        id: 't1',
        record: { name: 'Hero 4:5', x: 0, y: 0, width: 1080, height: 1350, order: 'a0', assetId: 'asset_1' },
      },
    ])
    b.client.edit([
      {
        op: 'create',
        part: 'note',
        id: 'n1',
        record: { x: 1200, y: 100, width: 240, height: 180, order: 'a0', text: 'Use warmer lighting' },
      },
    ])
    a.flush()
    b.flush()

    for (const c of [a.client, b.client, r.client]) {
      expect(c.content().pictures.t1?.name).toBe('Hero 4:5')
      expect(c.content().notes.n1?.text).toBe('Use warmer lighting')
    }

    // Reviewer mutation is rejected with viewOnly
    deliver(
      server.receive(
        r.tabId,
        { type: 'changes', id: 1, base: 2, kind: 'edit', changes: [{ op: 'delete', part: 'picture', id: 't1' }] },
        100,
      ),
    )
    expect(rejectedForR).toEqual(['viewOnly'])
    expect(server.state().get('picture', 't1')).toBeTruthy()

    // Presence (including active pageId) & drag preview relay
    a.client.setPresence({ pointer: [420, 310], selection: ['t1'], pageId: 'p1' })
    a.client.preview([['s', 'picture', 't1', 'x', 240]])
    a.flush()
    expect(b.client.presences()[0]).toMatchObject({
      name: 'Ann',
      presence: { pointer: [420, 310], pageId: 'p1' },
    })
    expect(previewsForB).toEqual([[['s', 'picture', 't1', 'x', 240]]])

    // Disconnect B, edit on A, resume B with delta catch-up
    deliver(server.leave(b.tabId))
    clients.delete(b.tabId)
    a.client.edit([{ op: 'set', value: { part: 'picture', id: 't1', key: 'x' }, to: 500 }])
    a.flush()

    const resumeB = server.join(b.client.hello('tok-b2'), b.who)
    if ('close' in resumeB) throw new Error(resumeB.reason)
    expect(resumeB.tabId).toBe(b.tabId)
    const welcomeB = resumeB.out.find((o) => o.message.type === 'welcome')?.message as Extract<
      BoardServerMessage,
      { type: 'welcome' }
    >
    expect('changeSets' in welcomeB.catchUp && welcomeB.catchUp.changeSets).toHaveLength(1)
    clients.set(resumeB.tabId, b.client)
    deliver(resumeB.out)
    expect(b.client.content().pictures.t1?.x).toBe(500)

    // Journal replay reconstructs exact state
    const journal = server.takeJournal()
    const replayed = replayBoard({ saved, journal, lastEntry: journal.at(-1)?.entry ?? 0 })
    expect(replayed.seq).toBe(3)
    expect(replayed.state.toContent().pictures.t1?.x).toBe(500)
    expect(replayed.state.toContent().notes.n1?.text).toBe('Use warmer lighting')
  })

  it('refuses deleting the last page or a non-empty page, and allows atomic page+item deletion', () => {
    const { server, join } = harness('sync-pages')
    const rejected: string[] = []
    const a = join('Ann', 'u1', 'edit', { onRejected: (_id, reason) => rejected.push(reason) })

    a.client.edit([{ op: 'delete', part: 'page', id: 'p1' }])
    a.flush()
    expect(rejected).toEqual(['structure'])

    a.client.edit([{ op: 'create', part: 'page', id: 'p2', record: { name: 'Exploration', order: 'a1' } }])
    a.client.edit([
      {
        op: 'create',
        part: 'note',
        id: 'n_p1',
        record: { x: 0, y: 0, width: 200, height: 120, order: 'a0', pageId: 'p1', text: 'On page 1' },
      },
    ])
    a.client.edit([{ op: 'delete', part: 'page', id: 'p1' }])
    a.flush()
    expect(rejected).toEqual(['structure', 'structure'])
    expect(a.client.content().pages.p1?.name).toBe('Page 1')

    a.client.edit([
      { op: 'delete', part: 'note', id: 'n_p1' },
      { op: 'delete', part: 'page', id: 'p1' },
    ])
    a.flush()
    expect(Object.keys(a.client.content().pages)).toEqual(['p2'])
    expect(server.size().pages).toBe(1)
  })

  it('rejects client-forged picture.ai on create or set, and rejects unknown record keys', () => {
    const { server, join } = harness('sync-ai-guard')
    const rejected: string[] = []
    const a = join('Ann', 'u1', 'edit', { onRejected: (_id, reason) => rejected.push(reason) })

    // Client create with forged picture.ai is rejected
    a.client.edit([
      {
        op: 'create',
        part: 'picture',
        id: 'forged_1',
        record: {
          name: 'Forged',
          x: 0,
          y: 0,
          width: 400,
          height: 400,
          order: 'a0',
          assetId: 'asset_1',
          ai: { state: 'ready', versions: [], designId: 'victim_design' },
        },
      },
    ])
    a.flush()
    expect(rejected).toEqual(['cannotApply'])
    expect(server.state().get('picture', 'forged_1')).toBeUndefined()

    // Client create without ai succeeds, then set picture.ai is rejected
    a.client.edit([
      {
        op: 'create',
        part: 'picture',
        id: 'p1',
        record: { name: 'Plain', x: 0, y: 0, width: 400, height: 400, order: 'a0', assetId: 'asset_1' },
      },
    ])
    a.flush()
    a.client.edit([
      { op: 'set', value: { part: 'picture', id: 'p1', key: 'ai' }, to: { state: 'ready', versions: [] } },
    ])
    a.flush()
    expect(rejected).toEqual(['cannotApply', 'cannotApply'])
    expect(server.state().get('picture', 'p1')?.ai).toBeUndefined()

    // Strict record schemas reject unknown fields on create
    a.client.edit([
      {
        op: 'create',
        part: 'note',
        id: 'n_bad',
        record: { x: 0, y: 0, width: 200, height: 120, order: 'a1', text: 'Hi', sneaky: true } as Record<
          string,
          unknown
        >,
      },
    ])
    a.flush()
    expect(rejected).toEqual(['cannotApply', 'cannotApply', 'invalidRecord'])
    expect(server.state().get('note', 'n_bad')).toBeUndefined()
  })

  it('advances entry and nextTabId past dead journal entries so bury matches lastEntry', () => {
    const saved = firstBoardSaved(blankBoardContent(), 'sync-dead')
    const member = { userId: 'u1', workspaceId: 'w1' }
    const journal: BoardEntry[] = [
      { entry: 1, kind: 'issued', tabId: 1, member, secretHash: hashSecret('s1'), at: 1, dropped: [] },
      {
        entry: 2,
        kind: 'accepted',
        member,
        changeSet: {
          seq: 1,
          author: 1,
          changeSetId: 1,
          // Cannot apply: setting a nonexistent note triggers dead-lettering
          changes: [{ op: 'set', value: { part: 'note', id: 'missing', key: 'x' }, to: 10 }],
        },
        bytes: 80,
      },
      { entry: 3, kind: 'issued', tabId: 7, member, secretHash: hashSecret('s7'), at: 2, dropped: [] },
    ]
    const server = openBoardServer({ saved, journal, lastEntry: 3 }, { hashSecret, newSyncId: () => 'sync-recovered' })
    expect(server.dead?.from).toBe(2)
    expect(server.syncId()).toBe('sync-recovered')
    const buried = server.save()
    expect(buried.entry).toBe(3)
    expect(buried.nextTabId).toBe(8)
  })

  it('releases person refcount on tab resume and enforces presencePerSecond', () => {
    let clock = 1_000
    const saved = firstBoardSaved(blankBoardContent(), 'sync-presence')
    const server = openBoardServer(
      { saved, journal: [], lastEntry: 0 },
      { hashSecret, now: () => clock, limits: { presencePerSecond: 2 } },
    )
    const who1 = { member: { userId: 'u1', workspaceId: 'w1' }, name: 'Ann', access: 'edit' as const }
    const who2 = { member: { userId: 'u2', workspaceId: 'w1' }, name: 'Bob', access: 'edit' as const }
    const c1 = openBoardClient(blankBoardContent(), { send: () => {} })
    const j1 = server.join(c1.hello('t1'), who1)
    if ('close' in j1) throw new Error(j1.reason)
    for (const o of j1.out) if (o.to === j1.tabId) c1.receive(o.message)

    // Resume the same tab while still connected (before leave), then leave: person colour 0 must be released
    const j1Again = server.join(c1.hello('t1-again'), who1)
    if ('close' in j1Again) throw new Error(j1Again.reason)
    expect(j1Again.tabId).toBe(j1.tabId)
    server.leave(j1.tabId)

    const c2 = openBoardClient(blankBoardContent(), { send: () => {} })
    const j2 = server.join(c2.hello('t2'), who2)
    if ('close' in j2) throw new Error(j2.reason)

    // First 2 presences within the second are relayed; 3rd is dropped; after 1s, relayed again
    const sendPresence = (x: number) =>
      server.receive(j2.tabId, { type: 'presence', pointer: [x, 0], selection: [] }, 64)
    const p1 = sendPresence(1)
    const p2 = sendPresence(2)
    const p3 = sendPresence(3)
    expect(!('close' in p1) && p1).toHaveLength(1)
    expect(!('close' in p1) && p1[0]?.message.type === 'presence' && p1[0].message.colour).toBe(0)
    expect(!('close' in p2) && p2).toHaveLength(1)
    expect(!('close' in p3) && p3).toHaveLength(0)

    clock += 1_000
    const p4 = sendPresence(4)
    expect(!('close' in p4) && p4).toHaveLength(1)
  })
})
