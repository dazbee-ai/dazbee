// TabCopy incremental writes (D9), idle log folding, restoreEntries round-trip, and multi-reload deduplication.
import { describe, expect, it } from 'vitest'

import type { Accepted, Change, RestoreMark, Target } from '@dazbee/schema'

import { sameValue } from '../same-value.ts'
import { linkedDesign } from '../test-design.ts'
import { type Client, openClient } from './client.ts'
import type { Outgoing, Server } from './server.ts'
import { type Entries, FOLD_LOG, putEntries, restoreEntries, TabCopy } from './tab-copy.ts'
import { down, edit, exchange, joinClient, testServer, up, who, wire } from './test-session.ts'
import { groupHeights, withGroupHeights } from './test-sim-edits.ts'

const name = (part: 'page' | 'layer', id: string): Target => ({ part, id, key: 'name' })
const set = (value: Target, to: unknown): Change => ({ op: 'set', value, to })

const namesTaken = (server: Server) =>
  server
    .takeJournal()
    .flatMap((entry) =>
      entry.kind === 'accepted'
        ? entry.changeSet.changes.flatMap((c) =>
            c.op === 'set' && c.value.key === 'name' && c.value.id !== 'price' ? [c.to] : [],
          )
        : [],
    )

function copyOf(c: Client, entries: Entries = new Map()) {
  const copy = new TabCopy(entries)
  let heard: Accepted[] = []
  const write = () => {
    const written = copy.write(wire(c.save()), heard)
    putEntries(entries, written)
    heard = []
    return written
  }
  const take = (out: readonly Outgoing[]) => {
    for (const { to, except, message } of out) {
      if ((to !== 'all' && to !== c.tabId()) || except === c.tabId() || message.type !== 'accepted') continue
      const { seq, author, changeSetId, changes } = wire(message)
      heard.push({ seq, author, changeSetId, changes })
    }
    return down(c, out)
  }
  return { entries, write, take }
}

describe('TabCopy & restoreEntries', () => {
  it('writes small queue/log deltas after initial snapshot, preserves restore marks, and folds when idle', () => {
    const server = testServer(linkedDesign())
    const [a, b] = [joinClient(server), joinClient(server)]
    const copy = copyOf(a)
    const first = copy.write()
    expect([...first.put.keys()].sort()).toEqual(['head', 'tab'])

    const mark: RestoreMark = { versionId: 'v1', kind: 'auto', name: '', takenAt: '2026-11-16T14:30:00.000Z' }
    a.open()
    a.write(set(name('layer', 'title'), 'Mine'))
    const sent = a.end('restore', mark)
    const step = copy.write()
    expect([[...step.put.keys()].sort(), step.remove]).toEqual([['head', 'queue/1'], []])
    expect(step.bytes).toBeLessThan(first.bytes / 5)
    expect(restoreEntries(copy.entries)).toEqual(wire(a.save()))

    // Does not fold while queue is non-empty; folds once idle past FOLD_LOG.changeSets.
    for (let n = 0; n < FOLD_LOG.changeSets + 1; n++)
      copy.take(up(server, b, edit(b, 'rename', set(name('page', 'p1'), `P${n}`))))
    expect(copy.write().put.has('tab')).toBe(false)
    copy.take(up(server, a, sent))
    const folded = copy.write()
    expect([folded.put.has('tab'), [...copy.entries.keys()].sort()]).toEqual([true, ['head', 'tab']])
    expect(restoreEntries(copy.entries)).toEqual(wire(a.save()))
  })

  it('round-trips owed derived values, open steps, and whole-design rewrites identically to client.save()', () => {
    const server = testServer(withGroupHeights(linkedDesign()), { limits: { logChangeSets: 1 } })
    const [a, b] = [joinClient(server, undefined, { recompute: () => 'wait' }), joinClient(server)]
    const copy = copyOf(a)
    copy.write()
    const sent = edit(a, 'move', set({ part: 'layer', id: 'badge', key: 'parentId' }, 'grp'))
    copy.take(up(server, b, edit(b, 'rename', set(name('layer', 'price'), 'Theirs'))))
    copy.take(up(server, a, sent))
    a.open()
    a.write(set(name('layer', 'title'), 'Open'))
    copy.write()
    const saved = wire(a.save())
    expect([saved.owed.length > 0, restoreEntries(copy.entries)]).toEqual([true, saved])
    expect(openClient(restoreEntries(copy.entries), { recompute: groupHeights }).working().toRecords()).toEqual(
      openClient(saved, { recompute: groupHeights }).working().toRecords(),
    )
  })

  it('deduplicates edits across multiple reloads from stale copies (including -0 and reused ids)', () => {
    const server = testServer(linkedDesign(), { limits: { logChangeSets: 1 } })
    const [a, b] = [joinClient(server), joinClient(server)]
    const first = copyOf(a)
    const kept = edit(a, 'rename', set(name('layer', 'title'), 'Kept'))
    first.write()
    down(b, up(server, a, kept))
    down(b, up(server, a, edit(a, 'rename', set(name('layer', 'title'), 'Sent 1'))))
    server.leave(a.tabId())

    let tab = a
    for (let n = 1; n <= 2; n++) {
      tab = openClient(restoreEntries(first.entries))
      const copy = copyOf(tab, first.entries)
      edit(tab, 'rename', set(name('page', 'p1'), `Offline ${n}`))
      copy.write()
      exchange(server, b, edit(b, 'rename', set(name('layer', 'price'), `Theirs ${n}`)), [b])
    }
    const joined = server.join(wire(tab.reconnect('t')), who())
    if ('close' in joined) throw new Error(joined.reason)
    exchange(server, tab, down(tab, joined.out), [tab, b])
    expect(namesTaken(server)).toEqual(['Kept', 'Sent 1', 'Offline 1', 'Offline 2'])
    expect(sameValue(tab.working().toRecords(), server.state().toRecords())).toBe(true)

    // -0 normalization + stale copy replay sends once only.
    const s2 = testServer(linkedDesign(), { limits: { logChangeSets: 1 } })
    const [c, d] = [joinClient(s2), joinClient(s2)]
    s2.leave(c.tabId())
    const back = openClient(structuredClone(c.save()))
    edit(back, 'move', set({ part: 'layer', id: 'title', key: 'props', prop: 'x' }, -0))
    const stale = structuredClone(back.save())
    const j = s2.join(wire(back.reconnect('t')), who())
    if ('close' in j) throw new Error(j.reason)
    exchange(s2, back, down(back, j.out), [back, d])
    s2.leave(back.tabId())
    exchange(s2, d, edit(d, 'rename', set(name('layer', 'price'), 'D1')), [d])
    exchange(s2, d, edit(d, 'rename', set(name('layer', 'title'), 'D2')), [d])
    const again = openClient(stale)
    const j2 = s2.join(wire(again.reconnect('t')), who())
    if ('close' in j2) throw new Error(j2.reason)
    exchange(s2, again, down(again, j2.out), [again, d])
    expect([s2.seq(), again.queued(), again.takeNotices()]).toEqual([3, 0, []])
  })
})
