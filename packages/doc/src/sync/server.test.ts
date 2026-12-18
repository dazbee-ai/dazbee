// Sync server core: change-set validation, limits, C46 placedSince guards, access/versions, join/resume, and recovery.
import { describe, expect, it } from 'vitest'

import { type Change, type DesignRecords, PROTOCOL, type RestoreMark, SYNC_CLOSE } from '@dazbee/schema'

import { linkedDesign } from '../test-design.ts'
import { firstSaved } from './journal.ts'
import { openServer } from './server.ts'
import {
  ANN,
  BOB,
  changes,
  editor,
  fresh,
  hello,
  joined,
  nameOf,
  parentOf,
  restart,
  send,
  set,
  testOptions,
  to,
  viewer,
} from './test-server.ts'

const MARK: RestoreMark = { versionId: 'v1', kind: 'named', name: 'Sent', takenAt: '2026-11-16T14:30:00.000Z' }

describe('openServer: accepting & validation', () => {
  it('accepts valid change sets, deduplicates retries, rejects invalid/cycle/structure/__proto__ atomically, and relays restores', () => {
    const server = openServer(fresh(), testOptions())
    const a = joined(server)
    const b = joined(server, editor(BOB))

    const out = server.receive(a.tabId, changes(1, 0, [set(nameOf('badge'), 'One')]), 100)
    expect(to(a.tabId, out)).toMatchObject([{ type: 'accepted', seq: 1, author: a.tabId, changeSetId: 1 }])
    expect(to(b.tabId, out)).toMatchObject([{ type: 'accepted', seq: 1 }])
    expect(send(server, a.tabId, 1, [set(nameOf('badge'), 'Dup')])).toEqual([])
    expect(server.state().get('layer', 'badge')?.name).toBe('One')

    const badCases: [Change[], string][] = [
      [[set({ part: 'layer', id: 'badge', key: 'props', prop: 'x' }, 'left')], 'invalidRecord'],
      [[set(parentOf('grp'), 'title')], 'structure'],
      [
        [
          { op: 'delete', part: 'page', id: 'p1' },
          { op: 'delete', part: 'page', id: 'p2' },
        ],
        'structure',
      ],
      [[set({ part: 'layer', id: 'badge', key: 'link' }, 'bg')], 'structure'],
      [[set({ part: 'layer', id: 'badge', key: '__proto__' }, {})], 'cannotApply'],
    ]
    let nextId = 2
    for (const [list, reason] of badCases) {
      const before = JSON.stringify(server.state().toRecords())
      const res = server.receive(a.tabId, changes(nextId, 1, [set(nameOf('title'), 'T'), ...list]), 100)
      expect(to(a.tabId, res)).toEqual([{ type: 'reject', changeSetId: nextId, reason }])
      expect(JSON.stringify(server.state().toRecords())).toBe(before)
      nextId++
    }

    // Rejects future base; restore notifies others only when accepted.
    expect(to(a.tabId, server.receive(a.tabId, changes(nextId++, 99, []), 100))).toEqual([
      { type: 'reject', changeSetId: nextId - 1, reason: 'baseInFuture' },
    ])
    const restore = server.receive(
      a.tabId,
      { ...changes(nextId++, 1, [set(nameOf('badge'), 'Old')]), restore: MARK },
      100,
    )
    expect(to(b.tabId, restore)).toMatchObject([
      { type: 'accepted', seq: 2 },
      { type: 'restored', by: 'ann', mark: MARK },
    ])
  })

  it('enforces design part/section/connector limits with 80% warning, message/preview byte caps, and preview rate limit', () => {
    const clock = { now: 1000 }
    const server = openServer(fresh(), {
      ...testOptions(clock),
      limits: {
        designLayers: 18,
        designSections: 5,
        designConnectors: 5,
        messageBytes: 200,
        previewBytes: 50,
        previewsPerSecond: 2,
      },
    })
    const a = joined(server)
    const b = joined(server, editor(BOB))

    const mkGroup = (id: string): Change => ({
      op: 'create',
      part: 'layer',
      id,
      record: {
        type: 'group',
        parentId: 'other',
        link: id,
        index: 'a5',
        name: 'G',
        props: { x: 0, y: 0, width: 1, height: 1 },
      },
    })
    expect(send(server, a.tabId, 1, [mkGroup('n1')]).map((m) => m.type)).toEqual(['accepted', 'notice'])
    expect(send(server, a.tabId, 2, [mkGroup('n2'), mkGroup('n3'), mkGroup('n4'), mkGroup('n5')])).toEqual([
      { type: 'reject', changeSetId: 2, reason: 'designTooBig' },
    ])

    // Section limit warn + reject.
    const secs = (from: number, count: number): Change[] =>
      Array.from({ length: count }, (_, i) => ({
        op: 'create',
        part: 'section',
        id: `s${from + i}`,
        record: { pageId: 'p1', title: 'S', order: 'a0' },
      }))
    expect(send(server, a.tabId, 3, secs(0, 5)).map((m) => m.type)).toEqual(['accepted', 'notice'])
    expect(send(server, a.tabId, 4, secs(5, 1))).toEqual([{ type: 'reject', changeSetId: 4, reason: 'designTooBig' }])

    // Message/preview byte caps & preview rate limit.
    expect(to(a.tabId, server.receive(a.tabId, changes(5, 2, [set(nameOf('badge'), 'B')]), 201))).toEqual([
      { type: 'reject', changeSetId: 5, reason: 'tooManyChanges' },
    ])
    const preview = { type: 'preview', after: 2, changes: [] }
    expect(to(b.tabId, server.receive(a.tabId, preview, 51))).toEqual([])
    expect([1, 2, 3].filter(() => to(b.tabId, server.receive(a.tabId, preview, 10)).length)).toEqual([1, 2])
    clock.now += 1000
    expect(to(b.tabId, server.receive(a.tabId, preview, 10))).toHaveLength(1)
  })

  it('enforces viewer & live setAccess transitions and tracks changedSince, autosave, beforeRestore, and version reads', () => {
    const clock = { now: 1000 }
    const server = openServer(fresh(), testOptions(clock))
    const a = joined(server)
    const v = joined(server, viewer())

    expect(send(server, v.tabId, 1, [set(nameOf('badge'), 'B')])).toEqual([
      { type: 'reject', changeSetId: 1, reason: 'viewOnly' },
    ])
    expect(server.receive(v.tabId, { type: 'version', id: 'v1' }, 30)).toEqual([])
    expect(server.takeReads()).toEqual([{ tabId: v.tabId, id: 'v1' }])

    expect(to(a.tabId, server.setAccess(a.tabId, 'view'))).toEqual([{ type: 'access', access: 'view' }])
    expect(send(server, a.tabId, 1, [set(nameOf('badge'), 'B')])).toEqual([
      { type: 'reject', changeSetId: 1, reason: 'viewOnly' },
    ])
    expect(to(a.tabId, server.setAccess(a.tabId, 'edit'))).toEqual([{ type: 'access', access: 'edit' }])

    clock.now = 2000
    send(server, a.tabId, 2, [set(nameOf('badge'), 'One')])
    expect(server.changedSince()).toBe(2000)
    server.takeAutosave()
    expect(server.takeVersions()).toMatchObject([{ kind: 'auto', seq: 1 }])
    expect([server.changedSince(), server.save().versioned]).toEqual([undefined, 1])

    send(server, a.tabId, 3, [set(nameOf('badge'), 'Two')])
    server.receive(a.tabId, { ...changes(4, 2, [set(nameOf('badge'), 'Old')]), restore: MARK }, 100)
    expect(server.takeVersions()).toMatchObject([{ kind: 'beforeRestore', seq: 2, keep: 'v1' }])
  })
})

describe('openServer: C46 placedSince, joining, resume & recovery', () => {
  it('rejects undos that would delete records another tab placed after base (surviving fold & replay), while allowing edits or newer base', () => {
    const clock = { now: 1000 }
    const server = openServer(fresh(), testOptions(clock))
    const a = joined(server)
    const b = joined(server, editor(BOB))
    const g2 = {
      type: 'group',
      parentId: 'sq',
      link: 'g2',
      index: 'a5',
      name: 'G',
      props: { x: 0, y: 0, width: 1, height: 1 },
    }
    send(server, a.tabId, 1, [{ op: 'create', part: 'layer', id: 'g2', record: g2 }, set(parentOf('badge'), 'g2')])
    send(server, b.tabId, 1, [set(parentOf('price'), 'g2')])
    const undoMake: Change[] = [set(parentOf('badge'), 'sq'), { op: 'delete', part: 'layer', id: 'g2' }]

    expect(to(a.tabId, server.receive(a.tabId, changes(2, 1, undoMake, 'undo'), 100))).toEqual([
      { type: 'reject', changeSetId: 2, reason: 'placedSince' },
    ])
    // Survives fold + reopen.
    const saved = server.save()
    const reopened = openServer({ saved, journal: [], lastEntry: saved.entry }, testOptions(clock))
    joined(reopened, editor(ANN), { syncId: saved.syncId, tabId: a.tabId, seq: 2, secret: a.welcome.secret })
    expect(to(a.tabId, reopened.receive(a.tabId, changes(3, 1, undoMake, 'undo'), 100))).toEqual([
      { type: 'reject', changeSetId: 3, reason: 'placedSince' },
    ])
    // Same delete accepted as edit or on base 2.
    expect(to(a.tabId, reopened.receive(a.tabId, changes(4, 2, undoMake, 'undo'), 100))).toMatchObject([
      { type: 'accepted' },
    ])
  })

  it('handles join, authenticated resume, catch-up thresholds, tab-id eviction, protocol closes, and dead-tail recovery (C43)', () => {
    const clock = { now: 1000 }
    const server = openServer(fresh(), {
      ...testOptions(clock),
      limits: { catchUpWork: 10, logChangeSets: 3, tabIds: 5, tabIdleMs: 1000 },
    })
    const a = joined(server)
    const b = joined(server, editor(BOB))
    send(server, a.tabId, 1, [set(nameOf('badge'), 'One')])
    server.leave(a.tabId)
    send(server, b.tabId, 1, [set(nameOf('badge'), 'Two')])

    const resume = { syncId: 's0', tabId: a.tabId, seq: 1, secret: a.welcome.secret }
    expect(joined(server, editor(BOB), resume).tabId).not.toBe(a.tabId)
    expect(joined(server, editor(ANN), { ...resume, secret: 'wrong' }).tabId).not.toBe(a.tabId)
    const back = joined(server, editor(ANN), resume, 1)
    expect([back.tabId, back.welcome.processed]).toEqual([a.tabId, { lastChangeSet: 1, rejected: [] }])
    expect(back.welcome.catchUp).toMatchObject({ changeSets: [{ seq: 2 }] })
    expect('design' in joined(server, editor(ANN), { ...resume, seq: 99 }).welcome.catchUp).toBe(true)

    // Protocol errors close with SYNC_CLOSE.protocol; ping returns pong.
    expect(server.join({ type: 'ping' }, editor())).toMatchObject({ close: SYNC_CLOSE.protocol })
    expect(server.join({ ...hello(), protocol: PROTOCOL + 1 }, editor())).toMatchObject({ close: SYNC_CLOSE.protocol })
    expect(server.receive(a.tabId, { type: 'ping' }, 10)).toEqual([{ to: a.tabId, message: { type: 'pong' } }])

    // Dead-tail recovery advances syncId and nextTabId.
    const s2 = openServer(fresh(), testOptions())
    const t = joined(s2)
    send(s2, t.tabId, 1, [set(nameOf('badge'), 'One')])
    send(s2, t.tabId, 2, [set(nameOf('title'), 'Two')])
    const journal = s2.takeJournal()
    const stored = firstSaved(linkedDesign() as unknown as DesignRecords, 's0')
    delete (stored.state.nodes as Record<string, unknown>).title
    const rec = openServer({ saved: stored, journal, lastEntry: 3 }, testOptions())
    expect([rec.syncId(), rec.seq(), rec.dead?.entries.map((e) => e.entry)]).toEqual(['sync1', 1, [3]])
    expect(
      restart(server, testOptions(clock), firstSaved(linkedDesign() as unknown as DesignRecords, 's0')).seq(),
    ).toBe(2)
  })
})
