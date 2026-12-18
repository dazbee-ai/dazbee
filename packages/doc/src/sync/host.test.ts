// Sync DesignHost: I2 store-before-send, preview/presence fast-path, access ordering, write-failure & fencing,
// dead-tail bury, folding/unload, designDeleted, turns, and version snapshots (beforeRestore, beforeAgent, autosave).
import { describe, expect, it } from 'vitest'

import {
  type Change,
  type DesignRecords,
  type Member,
  PROTOCOL,
  type RestoreMark,
  SCHEMA_VERSION,
  type ServerMessage,
  SYNC_CLOSE,
} from '@dazbee/schema'

import { linkedDesign } from '../test-design.ts'
import { type Connection, DELETED, type HostOptions, openHost, UNSAVED } from './host.ts'
import { firstSaved } from './journal.ts'
import { memoryJournal, type MemoryRows, memoryRows } from './memory-journal.ts'
import type { Who } from './server.ts'
import { versionText } from './version-text.ts'

const ANN: Member = { userId: 'ann', workspaceId: 'w1' }
const BOB: Member = { userId: 'bob', workspaceId: 'w1' }
const editor = (member: Member = ANN): Who => ({ member, name: member.userId, access: 'edit' })
const viewer: Who = { member: { userId: 'vic', workspaceId: 'w1' }, name: 'vic', access: 'view' }
const agentTab = (agent = 'Claude (agent)'): Who => ({ ...editor(), agent })
const MARK: RestoreMark = { versionId: 'v9', kind: 'named', name: 'Sent', takenAt: '2026-11-16T14:30:00.000Z' }
const rename = (id: string, to: string): Change => ({ op: 'set', value: { part: 'layer', id, key: 'name' }, to })
const hello = (resume?: { syncId: string; tabId: number; seq: number; secret: string }) => ({
  type: 'hello',
  protocol: PROTOCOL,
  token: 't',
  waiting: 0,
  ...(resume ? { resume } : {}),
})
const changes = (id: number, base: number, list: Change[], restore?: RestoreMark) => ({
  type: 'changes',
  id,
  base,
  kind: 'edit',
  changes: list,
  ...(restore ? { restore } : {}),
})

interface TestConnection extends Connection {
  heard: ServerMessage[]
  closed?: { code: number; reason: string }
}

function connection(): TestConnection {
  const conn: TestConnection = {
    heard: [],
    send: (m) => conn.heard.push(m.type === 'storedVersion' ? (JSON.parse(versionText(m)) as ServerMessage) : m),
    close: (code, reason) => {
      conn.closed = { code, reason }
    },
  }
  return conn
}

function testOptions(more: Partial<HostOptions> = {}): HostOptions {
  let [secrets, syncIds] = [0, 0]
  return {
    hashSecret: (s) => `hash:${s}`,
    newSecret: () => `secret${++secrets}`,
    newSyncId: () => `sync${++syncIds}`,
    now: () => 1000,
    ...more,
  }
}

const rows = (): MemoryRows => memoryRows(firstSaved(linkedDesign() as unknown as DesignRecords, 's0'))
const welcomeOf = (conn: TestConnection) => {
  const w = conn.heard.find((m) => m.type === 'welcome')
  if (!w) throw new Error('no welcome')
  return w
}
const typesOf = (conn: TestConnection) => conn.heard.map((m) => m.type)

describe('openHost: durability, fast-paths & lifecycle', () => {
  it('stores before answering (I2), relays previews/presence/pongs immediately, and orders access changes', async () => {
    const journal = memoryJournal(rows())
    const host = openHost(journal, testOptions())
    const [a, b] = [connection(), connection()]
    const releaseJoin = journal.holdNext()
    host.connect(a, hello(), editor())
    await new Promise((r) => setTimeout(r, 0))
    expect(a.heard).toEqual([])
    releaseJoin()
    host.connect(b, hello(), editor(BOB))
    await host.settled()

    const releaseWrite = journal.holdNext()
    host.message(a, changes(1, 0, [rename('badge', 'One')]), 100)
    host.message(a, { type: 'preview', after: 1, changes: [] }, 10)
    host.message(a, { type: 'presence', page: 'p1', pointer: [10, 20], selection: [], frame: null }, 60)
    host.message(b, { type: 'ping' }, 10)
    await Promise.resolve()
    expect(typesOf(b).slice(1)).toEqual(['preview', 'presence', 'pong'])
    releaseWrite()
    await host.settled()

    host.access(a, 'view')
    host.message(a, changes(2, 1, [rename('badge', 'Two')]), 100)
    host.access(a, 'edit')
    host.message(a, changes(3, 1, [rename('badge', 'Three')]), 100)
    await host.settled()
    expect(a.heard.slice(-4)).toMatchObject([
      { type: 'access', access: 'view' },
      { type: 'reject', changeSetId: 2, reason: 'viewOnly' },
      { type: 'access', access: 'edit' },
      { type: 'accepted', changeSetId: 3 },
    ])
  })

  it('closes connections on write failure, fencing, designDeleted, and protocol/replacement events, and buries dead tails (C43)', async () => {
    const shared = rows()
    const first = openHost(memoryJournal(shared), testOptions())
    const second = openHost(memoryJournal(shared), testOptions())
    const [a, b] = [connection(), connection()]
    first.connect(a, hello(), editor())
    second.connect(b, hello(), editor(BOB))
    await Promise.all([first.settled(), second.settled()])
    expect([typesOf(a), b.closed?.code]).toEqual([['welcome'], SYNC_CLOSE.storeFailed])

    // Replaced connection closes old socket.
    const { syncId, tabId, secret } = welcomeOf(a)
    const again = connection()
    first.connect(again, hello({ syncId, tabId, seq: 0, secret }), editor())
    await first.settled()
    expect(a.closed?.code).toBe(SYNC_CLOSE.replaced)

    // Write failure closes with storeFailed and drops unstored state.
    const j2 = memoryJournal(rows())
    const h2 = openHost(j2, testOptions())
    const c = connection()
    h2.connect(c, hello(), editor())
    await h2.settled()
    j2.failNext()
    h2.message(c, changes(1, 0, [rename('badge', 'Lost')]), 100)
    await h2.settled()
    expect([c.closed, h2.server()]).toEqual([{ code: SYNC_CLOSE.storeFailed, reason: UNSAVED }, undefined])

    // Design deleted closes with designDeleted; dead tail buried under new sync id.
    j2.remove()
    const cDel = connection()
    h2.connect(cDel, hello(), editor())
    await h2.settled()
    expect(cDel.closed).toEqual({ code: SYNC_CLOSE.designDeleted, reason: DELETED })

    const deadRows = rows()
    const h3 = openHost(memoryJournal(deadRows), testOptions())
    const d1 = connection()
    h3.connect(d1, hello(), editor())
    await h3.settled()
    h3.message(d1, changes(1, 0, [rename('title', 'T')]), 100)
    await h3.settled()
    delete (deadRows.saved.state.nodes as Record<string, unknown>).title
    const h4 = openHost(memoryJournal(deadRows), testOptions())
    const d2 = connection()
    h4.connect(d2, hello(), editor())
    await h4.settled()
    expect([deadRows.dead.map((d) => d.entry.entry), welcomeOf(d2).syncId]).toEqual([[2], 'sync1'])
  })

  it('folds by entry/byte limits and unloads cleanly only when empty', async () => {
    const journal = memoryJournal(rows())
    const host = openHost(journal, testOptions({ foldEntries: 2 }))
    const a = connection()
    host.connect(a, hello(), editor())
    host.message(a, changes(1, 0, [rename('badge', 'One')]), 100)
    host.message(a, changes(2, 1, [rename('badge', 'Two')]), 100)
    await host.settled()
    expect(journal.rows.saved).toMatchObject({ entry: 3, seq: 2 })
    expect(await host.unload()).toBe(false)
    host.close(a)
    expect(await host.unload()).toBe(true)
    expect([journal.rows.journal, host.server(), host.bytes()]).toEqual([[], undefined, 0])
  })
})

describe('openHost: versions', () => {
  it('stores beforeRestore ahead of restore (rolling back if version write fails), autosaves on unload, and serves version reads', async () => {
    const clock = { now: 1000 }
    const journal = memoryJournal(rows())
    const host = openHost(journal, testOptions({ now: () => clock.now }))
    const ann = connection()
    host.connect(ann, hello(), editor())
    await host.settled()

    clock.now = 2000
    host.message(ann, changes(1, 0, [rename('badge', 'Changed')]), 100)
    await host.settled()
    expect(host.changedSince()).toBe(2000)

    const release = journal.holdNext()
    host.message(ann, changes(2, 1, [rename('badge', 'Restored')], MARK), 100)
    await new Promise((r) => setTimeout(r, 0))
    expect(journal.rows.journal.filter((e) => e.kind === 'accepted')).toHaveLength(1)
    release()
    await host.settled()
    expect(journal.rows.versions).toMatchObject([
      { kind: 'beforeRestore', seq: 1, keep: 'v9', schemaVersion: SCHEMA_VERSION },
    ])
    expect(host.changedSince()).toBeUndefined()

    // Viewer can request stored version records; unknown returns null.
    const vic = connection()
    host.connect(vic, hello(), viewer)
    await host.settled()
    host.message(vic, { type: 'version', id: 'v1' }, 30)
    host.message(vic, { type: 'version', id: 'missing' }, 30)
    await host.settled()
    expect(vic.heard.filter((m) => m.type === 'version')).toEqual([
      { type: 'version', id: 'v1', schemaVersion: SCHEMA_VERSION, design: journal.rows.versions[0]?.records },
      { type: 'version', id: 'missing', schemaVersion: null, design: null },
    ])

    // Unloading a changed design takes an auto version; unchanged does not.
    host.message(ann, changes(3, 2, [rename('badge', 'Later')]), 100)
    await host.settled()
    host.close(ann)
    host.close(vic)
    expect(await host.unload()).toBe(true)
    expect(journal.rows.versions.map((v) => v.kind)).toEqual(['beforeRestore', 'auto'])
  })

  it('records a beforeAgent version once per contiguous run of agent edits, resetting after a human edit', async () => {
    const journal = memoryJournal(rows())
    const host = openHost(journal, testOptions())
    const [ann, claude] = [connection(), connection()]
    host.connect(ann, hello(), editor())
    host.connect(claude, hello(), agentTab())
    await host.settled()

    host.message(claude, changes(1, 0, [rename('badge', 'A1')]), 100)
    host.message(claude, changes(2, 1, [rename('badge', 'A2')]), 100)
    await host.settled()
    expect(journal.rows.versions).toMatchObject([{ kind: 'beforeAgent', name: 'Claude (agent)', seq: 0 }])

    host.message(ann, changes(1, 2, [rename('badge', 'Human')]), 100)
    host.message(claude, changes(3, 3, [rename('badge', 'A3')]), 100)
    await host.settled()
    expect(journal.rows.versions.map((v) => [v.kind, v.seq])).toEqual([
      ['beforeAgent', 0],
      ['beforeAgent', 3],
    ])
  })
})
