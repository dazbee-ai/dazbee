// Board sync core tests: multi-user concurrent edits, role enforcement, live presence & drag
// previews, catch-up deltas on reconnect, and journal replay/fold.
import { createHash } from 'node:crypto'

import { describe, expect, it } from 'vitest'

import { blankBoardContent, type BoardServerMessage, type BoardTabMessage } from '@dazbee/schema'

import { firstBoardSaved, openBoardClient, openBoardServer, replayBoard } from './index.ts'

const hashSecret = (s: string) => createHash('sha256').update(s).digest('hex')

describe('board sync core', () => {
  it('merges concurrent edits from two editors, relays presence & previews, rejects viewers, and catches up on reconnect', () => {
    const saved = firstBoardSaved(blankBoardContent(), 'sync-b1')
    const server = openBoardServer({ saved, journal: [] }, { hashSecret })

    const outA: BoardTabMessage[] = []
    const outB: BoardTabMessage[] = []
    const outR: BoardTabMessage[] = []
    const previewsForB: unknown[] = []
    const rejectedForR: string[] = []

    const clientA = openBoardClient(blankBoardContent(), { send: (m) => outA.push(m) })
    const clientB = openBoardClient(blankBoardContent(), {
      send: (m) => outB.push(m),
      onPreview: (_tabId, changes) => previewsForB.push(changes),
    })
    const clientR = openBoardClient(blankBoardContent(), {
      send: (m) => outR.push(m),
      onRejected: (_id, reason) => rejectedForR.push(reason),
    })

    const whoA = { member: { userId: 'u1', workspaceId: 'w1' }, name: 'Ann', access: 'edit' as const }
    const whoB = { member: { userId: 'u2', workspaceId: 'w1' }, name: 'Bob', access: 'edit' as const }
    const whoR = { member: { userId: 'u3', workspaceId: 'w1' }, name: 'Rev', access: 'view' as const }

    const clients = new Map<number, ReturnType<typeof openBoardClient>>()
    const deliver = (outgoing: ReturnType<typeof server.receive>) => {
      if ('close' in outgoing) throw new Error(`unexpected close: ${outgoing.reason}`)
      for (const item of outgoing) {
        if (item.to === 'all') {
          for (const [id, client] of clients) {
            if (id !== item.except) client.receive(item.message)
          }
        } else {
          clients.get(item.to)?.receive(item.message)
        }
      }
    }

    // Join A, B, and Reviewer R.
    const joinA = server.join(clientA.hello('tok-a'), whoA)
    if ('close' in joinA) throw new Error(joinA.reason)
    clients.set(joinA.tabId, clientA)
    deliver(joinA.out)

    const joinB = server.join(clientB.hello('tok-b'), whoB)
    if ('close' in joinB) throw new Error(joinB.reason)
    clients.set(joinB.tabId, clientB)
    deliver(joinB.out)

    const joinR = server.join(clientR.hello('tok-r'), whoR)
    if ('close' in joinR) throw new Error(joinR.reason)
    clients.set(joinR.tabId, clientR)
    deliver(joinR.out)

    expect(clientA.tabs()[joinB.tabId]).toBe('Bob')
    expect(clientR.access()).toBe('view')

    // A creates a Take and B concurrently creates a Sticky Note at the same base seq (0).
    clientA.edit([
      {
        op: 'create',
        part: 'take',
        id: 't1',
        record: {
          name: 'Hero 4:5',
          x: 0,
          y: 0,
          width: 1080,
          height: 1350,
          order: 'a0',
          state: 'ready',
          assetId: 'asset_1',
          versions: [],
        },
      },
    ])
    clientB.edit([
      {
        op: 'create',
        part: 'note',
        id: 'n1',
        record: { x: 1200, y: 100, width: 240, height: 180, order: 'a0', text: 'Use warmer lighting' },
      },
    ])

    for (const msg of outA.splice(0)) deliver(server.receive(joinA.tabId, msg, 200))
    for (const msg of outB.splice(0)) deliver(server.receive(joinB.tabId, msg, 200))

    expect(clientA.content().takes.t1?.name).toBe('Hero 4:5')
    expect(clientA.content().notes.n1?.text).toBe('Use warmer lighting')
    expect(clientB.content().takes.t1?.name).toBe('Hero 4:5')
    expect(clientB.content().notes.n1?.text).toBe('Use warmer lighting')
    expect(clientR.content().takes.t1?.name).toBe('Hero 4:5')

    // Reviewer sending raw changes is rejected with viewOnly.
    const viewReject = server.receive(
      joinR.tabId,
      { type: 'changes', id: 1, base: 2, kind: 'edit', changes: [{ op: 'delete', part: 'take', id: 't1' }] },
      100,
    )
    deliver(viewReject)
    expect(rejectedForR).toEqual(['viewOnly'])
    expect(server.state().get('take', 't1')).toBeTruthy()

    // Live presence (including active Board pageId) & drag preview from A reach B with distinct colour.
    clientA.setPresence({ pointer: [420, 310], selection: ['t1'], pageId: 'p1' })
    clientA.preview([['s', 'take', 't1', 'x', 240]])
    for (const msg of outA.splice(0)) deliver(server.receive(joinA.tabId, msg, 120))

    expect(clientB.presences()).toHaveLength(1)
    expect(clientB.presences()[0]?.presence.pointer).toEqual([420, 310])
    expect(clientB.presences()[0]?.presence.pageId).toBe('p1')
    expect(clientB.presences()[0]?.name).toBe('Ann')
    expect(previewsForB).toEqual([[['s', 'take', 't1', 'x', 240]]])

    // B disconnects, A edits while B is offline, then B reconnects with resume and receives delta changeSets.
    deliver(server.leave(joinB.tabId))
    clients.delete(joinB.tabId)

    clientA.edit([{ op: 'set', value: { part: 'take', id: 't1', key: 'x' }, to: 500 }])
    for (const msg of outA.splice(0)) deliver(server.receive(joinA.tabId, msg, 120))

    const resumeB = server.join(clientB.hello('tok-b2'), whoB)
    if ('close' in resumeB) throw new Error(resumeB.reason)
    expect(resumeB.tabId).toBe(joinB.tabId)
    const welcomeB = resumeB.out.find((o) => o.message.type === 'welcome')?.message as Extract<
      BoardServerMessage,
      { type: 'welcome' }
    >
    expect('changeSets' in welcomeB.catchUp && welcomeB.catchUp.changeSets).toHaveLength(1)
    clients.set(resumeB.tabId, clientB)
    deliver(resumeB.out)
    expect(clientB.content().takes.t1?.x).toBe(500)

    // Replaying the emitted journal reconstructs the exact same state.
    const entries = server.takeJournal()
    const replayed = replayBoard({ saved, journal: entries })
    expect(replayed.seq).toBe(3)
    expect(replayed.state.toContent().takes.t1?.x).toBe(500)
    expect(replayed.state.toContent().notes.n1?.text).toBe('Use warmer lighting')
  })

  it('syncs board pages and refuses deleting the last remaining page', () => {
    const saved = firstBoardSaved(blankBoardContent(), 'sync-pages')
    const server = openBoardServer({ saved, journal: [] }, { hashSecret })
    const out: BoardTabMessage[] = []
    const rejected: string[] = []
    const client = openBoardClient(blankBoardContent(), {
      send: (m) => out.push(m),
      onRejected: (_id, reason) => rejected.push(reason),
    })
    const who = { member: { userId: 'u1', workspaceId: 'w1' }, name: 'Ann', access: 'edit' as const }
    const joined = server.join(client.hello('tok'), who)
    if ('close' in joined) throw new Error(joined.reason)
    for (const item of joined.out) if (item.to === joined.tabId) client.receive(item.message)

    // Deleting the sole page p1 is refused with 'structure'.
    client.edit([{ op: 'delete', part: 'page', id: 'p1' }])
    for (const msg of out.splice(0)) {
      const res = server.receive(joined.tabId, msg, 120)
      if ('close' in res) throw new Error(res.reason)
      for (const item of res) client.receive(item.message)
    }
    expect(rejected).toEqual(['structure'])
    expect(client.content().pages.p1?.name).toBe('Page 1')

    // Adding p2 and a note on p1, then trying to delete p1 while it still holds that note is refused with 'structure'.
    client.edit([{ op: 'create', part: 'page', id: 'p2', record: { name: 'Exploration', order: 'a1' } }])
    client.edit([
      {
        op: 'create',
        part: 'note',
        id: 'n_p1',
        record: { x: 0, y: 0, width: 200, height: 120, order: 'a0', pageId: 'p1', text: 'On page 1' },
      },
    ])
    client.edit([{ op: 'delete', part: 'page', id: 'p1' }])
    for (const msg of out.splice(0)) {
      const res = server.receive(joined.tabId, msg, 120)
      if ('close' in res) throw new Error(res.reason)
      for (const item of res) client.receive(item.message)
    }
    expect(rejected).toEqual(['structure', 'structure'])
    expect(client.content().pages.p1?.name).toBe('Page 1')

    // Deleting the note and p1 together in one change set succeeds cleanly.
    client.edit([
      { op: 'delete', part: 'note', id: 'n_p1' },
      { op: 'delete', part: 'page', id: 'p1' },
    ])
    for (const msg of out.splice(0)) {
      const res = server.receive(joined.tabId, msg, 120)
      if ('close' in res) throw new Error(res.reason)
      for (const item of res) client.receive(item.message)
    }
    expect(Object.keys(client.content().pages)).toEqual(['p2'])
    expect(server.size().pages).toBe(1)
  })
})
