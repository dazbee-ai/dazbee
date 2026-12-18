// Sync WriteQueue batching/fencing/bury/version ordering, memoryJournal, journal replay, and versionText.
import { describe, expect, it } from 'vitest'

import type { Change, DesignRecords, Entry, Member, NewVersion, Saved, ServerMessage } from '@dazbee/schema'

import { linkedDesign } from '../test-design.ts'
import { applyChangeSet, Fenced, firstSaved, noteChangeSet, replay, runWrite, WriteQueue } from './journal.ts'
import { memoryJournal, memoryRows } from './memory-journal.ts'
import { versionText } from './version-text.ts'

const ANN: Member = { userId: 'ann', workspaceId: 'w1' }
const design = () => linkedDesign() as unknown as DesignRecords
const saved = (): Saved => firstSaved(design(), 's0')
const rename = (id: string, to: string): Change => ({ op: 'set', value: { part: 'layer', id, key: 'name' }, to })
const issued = (entry: number, tabId = 1, at = 0, dropped: number[] = []): Entry => ({
  entry,
  kind: 'issued',
  tabId,
  member: ANN,
  secretHash: 'h',
  at,
  dropped,
})
const rejected = (entry: number, changeSetId: number, tabId = 1): Entry => ({
  entry,
  kind: 'rejected',
  tabId,
  changeSetId,
})
const accepted = (entry: number, seq: number, changes: Change[], changeSetId = seq): Entry => ({
  entry,
  kind: 'accepted',
  member: ANN,
  changeSet: { seq, author: 1, changeSetId, changes },
  bytes: 50,
})

describe('WriteQueue', () => {
  it('batches commits during in-flight writes (I2), orders folds/versions/buries, and halts on failure', async () => {
    const queue = new WriteQueue<string>(0)
    const sent: string[] = []
    const takeNext = () => queue.next((out) => sent.push(...out))

    queue.commit([], ['immediate'])
    expect([takeNext(), sent]).toEqual([undefined, ['immediate']])

    queue.commit([issued(1)], ['welcome'])
    expect(takeNext()).toEqual({ type: 'append', entries: [issued(1)], expected: 0 })
    queue.commit([accepted(2, 1, [])], ['one'])
    queue.commit([accepted(3, 2, [])], ['two'])
    expect(takeNext()).toBeUndefined()
    expect(queue.stored()).toEqual(['welcome'])
    const grouped = takeNext()
    expect(grouped?.type === 'append' && grouped.entries.map((e) => e.entry)).toEqual([2, 3])
    expect(queue.stored()).toEqual(['one', 'two'])

    // Fold and version interleave cleanly; failed write drains nothing.
    const fold = { ...saved(), entry: 3 }
    queue.fold(fold)
    const ver: NewVersion = {
      kind: 'beforeRestore',
      name: '',
      description: '',
      savedBy: null,
      syncId: 's0',
      seq: 2,
      schemaVersion: 1,
      records: design(),
      keep: 'v1',
    }
    queue.version(ver)
    expect(takeNext()).toEqual({ type: 'fold', saved: fold, expected: 3 })
    queue.stored()
    expect(takeNext()).toEqual({ type: 'version', version: ver, expected: 3 })
    queue.failed()
    expect([queue.busy(), queue.stored(), takeNext()]).toEqual([false, [], undefined])
  })
})

describe('memoryJournal', () => {
  it('enforces fencing across appends/folds/buries, moves dead tails, and supports fault/hold hooks', async () => {
    const rows = memoryRows(saved())
    const first = memoryJournal(rows)
    const second = memoryJournal(rows)

    await runWrite(first, { type: 'append', entries: [issued(1), accepted(2, 1, [])], expected: 0 })
    await expect(second.append([issued(1, 2)], 0)).rejects.toBeInstanceOf(Fenced)
    await first.fold({ ...saved(), entry: 2 }, 2)
    await expect(second.append([issued(1, 2)], 0)).rejects.toBeInstanceOf(Fenced)

    await first.append([accepted(3, 2, []), accepted(4, 3, [])], 2)
    await first.bury({ ...saved(), syncId: 's1', entry: 4 }, 4, 3, 'dead')
    expect(rows.dead.map((d) => [d.entry.entry, d.reason])).toEqual([
      [3, 'dead'],
      [4, 'dead'],
    ])
    expect([rows.lastEntry, rows.saved.syncId]).toEqual([4, 's1'])

    first.failNext()
    await expect(first.append([issued(5, 2)], 4)).rejects.toThrow('planted')
    const release = first.holdNext()
    let done = false
    const held = first.append([issued(5, 2)], 4).then(() => (done = true))
    await Promise.resolve()
    expect(done).toBe(false)
    release()
    await held
    expect(rows.lastEntry).toBe(5)
  })
})

describe('replay, applyChangeSet, noteChangeSet & versionText', () => {
  it('replays journal entries including bindings, stops at dead entries/gaps/cycles (C43), and bounds rejected ids', () => {
    const journal = [
      issued(1, 1, 100),
      accepted(2, 1, [rename('badge', 'One')]),
      rejected(3, 2),
      issued(4, 2, 200, [1]),
    ]
    const replayed = replay({ saved: saved(), journal, lastEntry: 4 })
    expect([replayed.entry, replayed.seq, replayed.nextTabId, replayed.dead]).toEqual([4, 1, 3, undefined])
    expect([...replayed.tabs.keys()]).toEqual([2])
    expect(replayed.state.get('layer', 'badge')?.name).toBe('One')

    const dead = replay({
      saved: saved(),
      journal: [issued(1), accepted(2, 1, [rename('gone', 'X')]), issued(3, 7)],
      lastEntry: 3,
    })
    expect([dead.entry, dead.nextTabId, dead.dead?.entries.map((e) => e.entry)]).toEqual([1, 8, [2, 3]])
    expect(replay({ saved: saved(), journal: [issued(1), issued(3)], lastEntry: 3 }).dead?.reason).toMatch(
      /follows entry 1/,
    )
    expect(replay({ saved: saved(), journal: [accepted(1, 2, [])], lastEntry: 1 }).dead?.reason).toMatch(
      /does not follow 0/,
    )
    const cycle: Change = { op: 'set', value: { part: 'layer', id: 'grp', key: 'parentId' }, to: 'title' }
    expect(replay({ saved: saved(), journal: [accepted(1, 1, [cycle])], lastEntry: 1 }).dead?.entries).toHaveLength(1)

    expect(applyChangeSet(replayed.state, [rename('nope', 'B')])).toMatchObject({ reason: 'cannotApply' })
    const tab = { member: ANN, secretHash: 'h', lastChangeSet: 0, rejected: [], lastSeen: 0 }
    for (let id = 1; id <= 1030; id++) noteChangeSet(tab, id, true)
    expect([tab.lastChangeSet, tab.rejected.length, tab.rejected[0]]).toEqual([1030, 1024, 7])
  })

  it('embeds raw stored JSON in versionText and emits nulls for missing versions', () => {
    const json = '{"meta":{"designId":"d","name":"D"},"pages":{},"frames":{},"nodes":{"a":{"name":"Ä \\"b\\""}}}'
    const text = versionText({ type: 'storedVersion', id: 'v1', stored: { json, schemaVersion: 6 } })
    expect(text).toContain(`"design":${json}}`)
    expect(JSON.parse(text) as ServerMessage).toEqual({
      type: 'version',
      id: 'v1',
      schemaVersion: 6,
      design: JSON.parse(json),
    })
    expect(JSON.parse(versionText({ type: 'storedVersion', id: 'gone', stored: null }))).toEqual({
      type: 'version',
      id: 'gone',
      schemaVersion: null,
      design: null,
    })
  })
})
