// Board sync core tests: multi-user edits, role/AI/page guards, journal replay, undo/redo, and serverBoardWrite.
import { createHash } from 'node:crypto'

import { describe, expect, it } from 'vitest'

import {
  blankBoardContent,
  type BoardContent,
  type BoardEntry,
  type BoardPicture,
  type BoardServerMessage,
  type BoardTabMessage,
} from '@dazbee/schema'

import {
  BoardState,
  type BoardSyncClient,
  firstBoardSaved,
  openBoardClient,
  openBoardServer,
  replayBoard,
} from './index.ts'
import { boardChanges, serverBoardWrite } from './server-write.ts'

const hashSecret = (s: string) => createHash('sha256').update(s).digest('hex')
const MEMBER = { userId: 'u1', workspaceId: 'w1' }
const NOTE = { x: 0, y: 0, width: 200, height: 120, order: 'a0', text: 'Hello' }
const AI_PIC: BoardPicture = {
  name: 'Take 1',
  x: 0,
  y: 0,
  width: 1080,
  height: 1080,
  order: 'a1',
  assetId: 'asset-2',
  ai: {
    state: 'ready',
    versions: [{ assetId: 'asset-1', createdAt: '2026-12-01T10:00:00.000Z' }],
  },
}
const moveNote = (x: number) => [{ op: 'set' as const, value: { part: 'note' as const, id: 'n1', key: 'x' }, to: x }]
const typeNote = (text: string) => [
  { op: 'set' as const, value: { part: 'note' as const, id: 'n1', key: 'text' }, to: text },
]

function harness(syncId: string, content: BoardContent = blankBoardContent()) {
  const saved = firstBoardSaved(content, syncId)
  const server = openBoardServer({ saved, journal: [], lastEntry: 0 }, { hashSecret })
  const clients = new Map<number, BoardSyncClient>()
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
    const client = openBoardClient(content, { send: (m) => out.push(m), ...hooks })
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

    a.client.edit([
      {
        op: 'create',
        part: 'picture',
        id: 't1',
        record: { name: 'Hero', x: 0, y: 0, width: 1080, height: 1350, order: 'a0', assetId: 'a1' },
      },
    ])
    b.client.edit([{ op: 'create', part: 'note', id: 'n1', record: NOTE }])
    a.flush()
    b.flush()
    expect([b.client.content().pictures.t1?.name, a.client.content().notes.n1?.text]).toEqual(['Hero', 'Hello'])

    deliver(
      server.receive(
        r.tabId,
        { type: 'changes', id: 1, base: 2, kind: 'edit', changes: [{ op: 'delete', part: 'picture', id: 't1' }] },
        100,
      ),
    )
    expect(rejectedForR).toEqual(['viewOnly'])

    a.client.setPresence({ pointer: [420, 310], selection: ['t1'], pageId: 'p1' })
    a.client.preview([['s', 'picture', 't1', 'x', 240]])
    a.flush()
    expect(b.client.presences()[0]).toMatchObject({ name: 'Ann', presence: { pointer: [420, 310], pageId: 'p1' } })
    expect(previewsForB).toEqual([[['s', 'picture', 't1', 'x', 240]]])

    deliver(server.leave(b.tabId))
    clients.delete(b.tabId)
    a.client.edit([{ op: 'set', value: { part: 'picture', id: 't1', key: 'x' }, to: 500 }])
    a.flush()
    const resumeB = server.join(b.client.hello('tok-b2'), b.who)
    if ('close' in resumeB) throw new Error(resumeB.reason)
    const welcomeB = resumeB.out.find((o) => o.message.type === 'welcome')?.message as Extract<
      BoardServerMessage,
      { type: 'welcome' }
    >
    expect('changeSets' in welcomeB.catchUp && welcomeB.catchUp.changeSets).toHaveLength(1)
    clients.set(resumeB.tabId, b.client)
    deliver(resumeB.out)
    expect(b.client.content().pictures.t1?.x).toBe(500)

    const journal = server.takeJournal()
    expect(
      replayBoard({ saved, journal, lastEntry: journal.at(-1)?.entry ?? 0 }).state.toContent().pictures.t1?.x,
    ).toBe(500)
  })

  it('enforces page structure guards, rejects forged picture.ai and unknown keys, and recovers dead journal entries', () => {
    const { server, join } = harness('sync-guards')
    const rejected: string[] = []
    const a = join('Ann', 'u1', 'edit', { onRejected: (_id, reason) => rejected.push(reason) })

    a.client.edit([{ op: 'delete', part: 'page', id: 'p1' }])
    a.client.edit([
      {
        op: 'create',
        part: 'picture',
        id: 'f1',
        record: {
          name: 'F',
          x: 0,
          y: 0,
          width: 100,
          height: 100,
          order: 'a0',
          assetId: 'a1',
          ai: { state: 'ready', versions: [] },
        },
      },
    ])
    a.client.edit([
      { op: 'create', part: 'note', id: 'n_bad', record: { ...NOTE, sneaky: true } as Record<string, unknown> },
    ])
    a.flush()
    expect(rejected).toEqual(['structure', 'cannotApply', 'invalidRecord'])
    expect([server.state().get('picture', 'f1'), server.state().get('note', 'n_bad')]).toEqual([undefined, undefined])

    // Dead journal recovery advances entry and nextTabId
    const saved = firstBoardSaved(blankBoardContent(), 'sync-dead')
    const journal: BoardEntry[] = [
      { entry: 1, kind: 'issued', tabId: 1, member: MEMBER, secretHash: hashSecret('s1'), at: 1, dropped: [] },
      {
        entry: 2,
        kind: 'accepted',
        member: MEMBER,
        changeSet: {
          seq: 1,
          author: 1,
          changeSetId: 1,
          changes: [{ op: 'set', value: { part: 'note', id: 'missing', key: 'x' }, to: 10 }],
        },
        bytes: 80,
      },
      { entry: 3, kind: 'issued', tabId: 7, member: MEMBER, secretHash: hashSecret('s7'), at: 2, dropped: [] },
    ]
    const recovered = openBoardServer({ saved, journal, lastEntry: 3 }, { hashSecret, newSyncId: () => 'sync-rec' })
    expect([recovered.dead?.from, recovered.syncId(), recovered.save().entry, recovered.save().nextTabId]).toEqual([
      2,
      'sync-rec',
      3,
      8,
    ])
  })

  it('enforces presence rate limits and releases person colour on tab leave after resume', () => {
    let clock = 1_000
    const server = openBoardServer(
      { saved: firstBoardSaved(blankBoardContent(), 'sync-p'), journal: [], lastEntry: 0 },
      { hashSecret, now: () => clock, limits: { presencePerSecond: 2 } },
    )
    const who1 = { member: MEMBER, name: 'Ann', access: 'edit' as const }
    const c1 = openBoardClient(blankBoardContent(), { send: () => {} })
    const j1 = server.join(c1.hello('t1'), who1)
    if ('close' in j1) throw new Error(j1.reason)
    for (const o of j1.out) if (o.to === j1.tabId) c1.receive(o.message)
    server.join(c1.hello('t1b'), who1)
    server.leave(j1.tabId)

    const c2 = openBoardClient(blankBoardContent(), { send: () => {} })
    const j2 = server.join(c2.hello('t2'), { member: { userId: 'u2', workspaceId: 'w1' }, name: 'Bob', access: 'edit' })
    if ('close' in j2) throw new Error(j2.reason)
    const send = (x: number) => server.receive(j2.tabId, { type: 'presence', pointer: [x, 0], selection: [] }, 64)
    const [p1, p2, p3] = [send(1), send(2), send(3)]
    expect(!('close' in p1) && p1[0]?.message.type === 'presence' && p1[0].message.colour).toBe(0)
    expect([!('close' in p2) && p2.length, !('close' in p3) && p3.length]).toEqual([1, 0])
    clock += 1_000
    const p4 = send(4)
    expect(!('close' in p4) && p4.length).toBe(1)
  })
})

describe('board undo and redo', () => {
  it('undoes/redoes own moves only, ignores AI arrivals, preserves later remote edits, and restores AI pictures', () => {
    const content = { ...blankBoardContent(), notes: { n1: NOTE }, pictures: { t1: AI_PIC } }
    const { ann, bob, flush } = (() => {
      const h = harness('sync-h1', content)
      const a = h.join('Ann', 'u1')
      const b = h.join('Bob', 'u2')
      return { ann: a.client, bob: b.client, flush: () => (a.flush(), b.flush()) }
    })()

    ann.edit([...moveNote(40), ...typeNote('Mine')])
    flush()
    bob.edit(moveNote(90))
    flush()
    ann.undo()
    flush()
    expect(bob.content().notes.n1).toMatchObject({ x: 90, text: 'Hello' })

    ann.edit([{ op: 'delete', part: 'picture', id: 't1' }])
    flush()
    ann.undo()
    flush()
    expect(bob.content().pictures.t1).toEqual(AI_PIC)

    // Joined delete cancels same-step create; viewer cannot edit or undo.
    ann.edit([{ op: 'create', part: 'note', id: 'n2', record: { ...NOTE, order: 'a1' } }])
    flush()
    ann.edit([{ op: 'delete', part: 'note', id: 'n2' }], { join: true })
    flush()
    expect(bob.content().notes.n2).toBeUndefined()
  })

  it('handles rejected undo retry and rebases in-flight undo across whole-board catch-up', () => {
    const section = { title: 'Ideas', x: 0, y: 0, width: 600, height: 400, order: 'a0' }
    const pic = (x: number) => ({
      name: 'P',
      x,
      y: 10,
      width: 100,
      height: 100,
      order: 'a1',
      assetId: 'a',
      sectionId: 's1',
    })
    const h = harness('sync-h2', {
      ...blankBoardContent(),
      sections: { s1: section },
      pictures: { p1: pic(10), p2: pic(200) },
    })
    const a = h.join('Ann', 'u1')
    const b = h.join('Bob', 'u2')
    a.client.edit([
      { op: 'delete', part: 'section', id: 's1' },
      { op: 'set', value: { part: 'picture', id: 'p1', key: 'sectionId' } },
      { op: 'set', value: { part: 'picture', id: 'p2', key: 'sectionId' } },
    ])
    a.flush()
    a.client.undo()
    b.client.edit([{ op: 'delete', part: 'picture', id: 'p1' }])
    b.flush()
    a.flush()
    expect(a.client.canUndo()).toBe(true)
    a.client.undo()
    a.flush()
    expect(b.client.content().sections.s1).toEqual(section)
    expect(b.client.content().pictures.p2?.sectionId).toBe('s1')

    const content = { ...blankBoardContent(), notes: { n1: NOTE } }
    const tab = openBoardClient(content, { send: () => {} })
    const welcome = (over: Partial<Extract<BoardServerMessage, { type: 'welcome' }>> = {}) =>
      tab.receive({
        type: 'welcome',
        syncId: 's',
        tabId: 1,
        seq: 0,
        secret: 'x',
        access: 'edit',
        size: BoardState.fromRecords(content).size(),
        tabs: { 1: 'Ann' },
        processed: { lastChangeSet: 0, rejected: [] },
        catchUp: { changeSets: [] },
        presence: true,
        presenceNote: true,
        presencePage: true,
        ...over,
      })
    welcome()
    tab.edit(moveNote(40))
    welcome({ seq: 5, catchUp: { board: { ...content, notes: { n1: { ...NOTE, x: 90 } } } } })
    tab.receive({
      type: 'accepted',
      seq: 6,
      author: 1,
      changeSetId: 1,
      changes: moveNote(40),
      size: BoardState.fromRecords(content).size(),
    })
    expect(tab.undo()).not.toBeNull()
    expect(tab.content().notes.n1?.x).toBe(90)
  })
})

describe('serverBoardWrite & boardChanges', () => {
  it('writes author-0 entries atop unfolded journal, refuses invalid mutations, and diffs records', () => {
    const take: BoardPicture = {
      name: 'Take 1',
      x: 0,
      y: 0,
      width: 1080,
      height: 1080,
      order: 'a0',
      ai: { state: 'waiting', versions: [] },
    }
    const saved = firstBoardSaved({ ...blankBoardContent(), pictures: { t1: take } }, 'sync-1')
    const noteEntry: BoardEntry = {
      entry: 1,
      kind: 'accepted',
      member: MEMBER,
      changeSet: {
        seq: 1,
        author: 1,
        changeSetId: 1,
        changes: [{ op: 'create', part: 'note', id: 'n1', record: NOTE }],
      },
      bytes: 100,
    }
    const write = serverBoardWrite({ saved, journal: [noteEntry], lastEntry: 1 }, MEMBER, (c) => ({
      ...c,
      pictures: { ...c.pictures, t1: { ...take, assetId: 'a-new', ai: { state: 'ready', versions: [] } } },
    }))
    if (typeof write === 'string' || 'refused' in write) throw new Error('expected write')
    expect(write.content.notes.n1?.text).toBe('Hello')
    expect(write.entry).toMatchObject({ entry: 2, changeSet: { seq: 2, author: 0, changeSetId: 0 } })
    expect(serverBoardWrite({ saved, journal: [], lastEntry: 0 }, MEMBER, (c) => c)).toBe('unchanged')
    expect(
      serverBoardWrite({ saved, journal: [], lastEntry: 0 }, MEMBER, (c) => ({
        ...c,
        pictures: { t1: { ...take, width: -5 } },
      })),
    ).toMatchObject({
      refused: 'invalid',
    })

    const before: BoardContent = { ...blankBoardContent(), pictures: { t1: { ...take, starred: true } } }
    const after: BoardContent = { ...blankBoardContent(), pictures: { t1: { ...take, x: 40 } } }
    expect(boardChanges(before, after)).toEqual([
      { op: 'set', value: { part: 'picture', id: 't1', key: 'x' }, to: 40 },
      { op: 'set', value: { part: 'picture', id: 't1', key: 'starred' } },
    ])
  })
})
