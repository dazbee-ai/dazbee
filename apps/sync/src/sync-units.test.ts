// Unit tests for pure sync primitives: message depth guard (D10), limits/rate budget, idle eviction,
// socket outbox coalescing/backpressure (D7/D10), and outgoing encode/ordering (D8/D10).
import { gunzipSync } from 'node:zlib'

import { describe, expect, it, vi } from 'vitest'

import { type DesignRecords, type ServerMessage, SYNC_LIMITS } from '@dazbee/schema'

import { idleDesigns } from './idle.ts'
import { LIMITS, limitSettings, messageRate } from './limits.ts'
import { outbox, type Wire } from './outbox.ts'
import { type Data, encode, GZIP_BYTES, inOrder, type WelcomeCache } from './outgoing.ts'
import { MESSAGE_DEPTH, readMessage } from './read-message.ts'
import { turns } from './turns.ts'

describe('readMessage', () => {
  const nested = (depth: number): unknown => (depth === 0 ? 1 : [nested(depth - 1)])
  const changeSet = (depth: number) =>
    JSON.stringify({
      type: 'changes',
      id: 1,
      base: 0,
      kind: 'edit',
      changes: [{ op: 'set', value: { part: 'layer', id: 'l', key: 'k' }, to: nested(depth) }],
    })

  it('enforces max JSON nesting depth and rejects malformed or overly deep frames without parsing', () => {
    expect(MESSAGE_DEPTH).toBe(SYNC_LIMITS.valueDepth + 3)
    expect(readMessage(changeSet(SYNC_LIMITS.valueDepth))).toMatchObject({ type: 'changes' })
    expect(readMessage(changeSet(SYNC_LIMITS.valueDepth + 1))).toBeUndefined()
    expect(readMessage('{"type":')).toBeUndefined()
    expect(readMessage('')).toBeUndefined()
    expect(readMessage(`${'['.repeat(100_000)}${']'.repeat(100_000)}`)).toBeUndefined()
  })

  it('ignores brackets inside strings and escaped quotes', () => {
    const text = JSON.stringify({ type: 'preview', after: 0, changes: [], note: `[[[{{{"\\\\"${'['.repeat(50)}` })
    expect(readMessage(text)).toMatchObject({ type: 'preview' })
  })
})

describe('limits and idleDesigns', () => {
  it('parses environment limits, defaults blanks to LIMITS, and rejects invalid values', () => {
    expect(limitSettings({})).toEqual(LIMITS)
    expect(limitSettings({ SYNC_LOADED_MB: '', SYNC_IDLE_DESIGNS: ' ' })).toEqual(LIMITS)
    expect(limitSettings({ SYNC_LOADED_MB: '300', SYNC_IDLE_DESIGNS: '0', SYNC_IDLE_SECONDS: '120' })).toEqual({
      ...LIMITS,
      loadedBytes: 300 * 1024 * 1024,
      idleDesigns: 0,
      idleMs: 120_000,
    })
    expect(() => limitSettings({ SYNC_LOADED_MB: '0' })).toThrow('SYNC_LOADED_MB')
    expect(() => limitSettings({ SYNC_IDLE_DESIGNS: '-1' })).toThrow('SYNC_IDLE_DESIGNS')
    expect(() => limitSettings({ SYNC_IDLE_SECONDS: '1.5' })).toThrow('SYNC_IDLE_SECONDS')
  })

  it('enforces messageRate burst then sustained rate', () => {
    let now = 0
    const take = messageRate({ ...LIMITS, messagesPerSecond: 60, messageBurst: 200 }, () => now)
    expect(Array.from({ length: 201 }, take).filter(Boolean)).toHaveLength(200)
    now += 1000
    expect(Array.from({ length: 61 }, take).filter(Boolean)).toHaveLength(60)
    now += 100_000
    expect(Array.from({ length: 300 }, take).filter(Boolean)).toHaveLength(200)
  })

  it('releases the longest idle design past capacity and tracks forget/wake state', () => {
    const idle = idleDesigns<string>({ idleMs: 60_000, idleDesigns: 1 })
    let unloads = 0
    expect(idle.mayUnload('one', () => unloads++)).toBe(false)
    expect(idle.mayUnload('two', () => unloads++)).toBe(false)
    expect(idle.mayUnload('one', () => {})).toBe(true)
    expect(unloads).toBe(1)
    idle.wake('one')
    expect(idle.mayUnload('one', () => {})).toBe(false)
    expect(idle.releaseLongest()).toBe(true)
    idle.forget('one')
    expect(idle.mayUnload('one', () => {})).toBe(false)
    expect(idle.releaseLongest()).toBe(true)
    expect(idle.releaseLongest()).toBe(false)
  })
})

describe('outbox', () => {
  function slowWire() {
    const sent: string[] = []
    const done: (() => void)[] = []
    const wire: Omit<Wire, 'bufferedAmount'> & {
      bufferedAmount: number
      sent: string[]
      drain(): void
      terminated: boolean
    } = {
      sent,
      bufferedAmount: 0,
      terminated: false,
      send(data, written) {
        sent.push(String(data))
        wire.bufferedAmount += String(data).length
        done.push(written)
      },
      terminate() {
        wire.terminated = true
      },
      drain() {
        wire.bufferedAmount = 0
        for (const written of done.splice(0)) written()
      },
    }
    return wire
  }

  const preview = (tabId: number, after: number): ServerMessage => ({ type: 'preview', tabId, after, changes: [] })
  const presence = (tabId: number, x: number): ServerMessage => ({
    type: 'presence',
    tabId,
    person: tabId,
    colour: 0,
    presence: { page: 'p1', pointer: [x, 0], selection: [], frame: null },
  })
  const out = (box: ReturnType<typeof outbox>, message: ServerMessage) => box.send(JSON.stringify(message), message)
  const kinds = (wire: { sent: string[] }) =>
    wire.sent.map((s) => {
      const m = JSON.parse(s) as ServerMessage
      if (m.type === 'presence') return `presence ${m.tabId}@${m.presence.pointer?.[0]}`
      return m.type === 'preview' ? `preview ${m.tabId}@${m.after}` : m.type
    })

  it('coalesces latest preview and presence per sender while behind, drops them on left, and flushes on drain', () => {
    const wire = slowWire()
    const box = outbox(wire, { unsentBytes: 1e6, ended: () => {} })
    out(box, { type: 'pong' })
    for (let n = 1; n <= 3; n++) {
      out(box, presence(2, n))
      out(box, preview(2, n))
      out(box, presence(3, n))
    }
    out(box, presence(4, 1))
    out(box, preview(4, 1))
    out(box, { type: 'left', tabId: 4 })
    expect(kinds(wire)).toEqual(['pong', 'left'])
    wire.drain()
    expect(kinds(wire)).toEqual(['pong', 'left', 'presence 2@3', 'preview 2@3', 'presence 3@3'])
  })

  it('rate-limits presence per sender without dropping the latest update', () => {
    vi.useFakeTimers()
    try {
      const wire = slowWire()
      const clock = { now: 1000 }
      const box = outbox(wire, { unsentBytes: 1e6, ended: () => {}, presencePerSecond: 10, now: () => clock.now })
      const sent = () => {
        wire.drain()
        return kinds(wire)
      }
      out(box, presence(2, 1))
      expect(sent()).toEqual(['presence 2@1'])
      out(box, presence(2, 2))
      out(box, presence(3, 1))
      out(box, presence(2, 3))
      expect(sent()).toEqual(['presence 2@1', 'presence 3@1'])
      clock.now = 1100
      vi.advanceTimersByTime(150)
      expect(sent()).toEqual(['presence 2@1', 'presence 3@1', 'presence 2@3'])
    } finally {
      vi.useRealTimers()
    }
  })

  it('terminates a stalled socket once buffered bytes exceed unsentBytes', () => {
    const wire = slowWire()
    let ended = 0
    const box = outbox(wire, { unsentBytes: 10, ended: () => ended++ })
    out(box, { type: 'pong' })
    expect(wire.terminated).toBe(false)
    out(box, { type: 'pong' })
    expect([wire.terminated, ended]).toEqual([true, 1])
    out(box, { type: 'pong' })
    expect([kinds(wire), ended]).toEqual([['pong'], 1])
  })
})

describe('outgoing encode and inOrder', () => {
  const design = (name = 'Stored', padding = 0): DesignRecords => ({
    meta: { designId: 'd', name, padding: 'x'.repeat(padding) },
    pages: { p1: { name: 'Page 1', order: 'a0' } },
    frames: {},
    nodes: {},
  })

  const welcome = (seq: number, records: DesignRecords, tabId = 1, syncId = 's1'): ServerMessage => ({
    type: 'welcome',
    syncId,
    tabId,
    seq,
    secret: `secret${tabId}`,
    access: 'edit',
    size: { layers: 0, frames: 0, pages: 1, sections: 0, connectors: 0, bytes: 10 },
    tabs: {},
    processed: { lastChangeSet: 0, rejected: [] },
    catchUp: { design: records },
  })

  const read = (data: Data) =>
    JSON.parse(typeof data === 'string' ? data : gunzipSync(data).toString('utf8')) as unknown

  it('caches whole-design welcomes by (seq, syncId) in turns, and gzips payloads past 1 MiB', async () => {
    const cache: WelcomeCache = {}
    let turnsTaken = 0
    const turn = () => {
      turnsTaken++
      return Promise.resolve()
    }
    expect(encode({ type: 'pong' }, {}, () => Promise.reject(new Error('no turn')))).toBe('{"type":"pong"}')

    const first = welcome(3, design())
    expect(read(await encode(first, cache, turn))).toEqual(first)
    const second = welcome(3, design('stale'), 2)
    expect(read(await encode(second, cache, turn))).toEqual({ ...second, catchUp: { design: design() } })
    expect(turnsTaken).toBe(1)
    expect(read(await encode(welcome(4, design('Later'), 1, 's2'), cache, turn))).toMatchObject({ syncId: 's2' })
    expect(turnsTaken).toBe(2)

    const big = welcome(1, design('Big', GZIP_BYTES))
    const sent = await encode(big, {}, () => Promise.resolve())
    expect(sent).toBeInstanceOf(Uint8Array)
    expect((sent as Uint8Array).byteLength).toBeLessThan(GZIP_BYTES / 10)
    expect(read(sent)).toEqual(big)

    const json = JSON.stringify(design('Kept'))
    expect(await encode({ type: 'storedVersion', id: 'v1', stored: { json, schemaVersion: 6 } }, {}, turn)).toBe(
      `{"type":"version","id":"v1","schemaVersion":6,"design":${json}}`,
    )
    expect(read(await encode({ type: 'storedVersion', id: 'gone', stored: null }, {}, turn))).toEqual({
      type: 'version',
      id: 'gone',
      schemaVersion: null,
      design: null,
    })
  })

  it('preserves message ordering across async encodes and separates design JSON across turns', async () => {
    const order: string[] = []
    const noted = (name: string): DesignRecords => ({
      ...design(name),
      meta: {
        toJSON: () => {
          order.push(name)
          if (name === 'A') setImmediate(() => order.push('between'))
          return { designId: 'd', name }
        },
      },
    })
    const turn = turns()
    await Promise.all([encode(welcome(1, noted('A')), {}, turn), encode(welcome(1, noted('B')), {}, turn)])
    expect(order).toEqual(['A', 'between', 'B'])

    const sent: Data[] = []
    const send = inOrder(
      (data) => sent.push(data),
      () => {},
    )
    let finish: (data: Data) => void = () => {}
    send('first')
    send(new Promise<Data>((resolve) => (finish = resolve)))
    send('third')
    expect(sent).toEqual(['first'])
    finish('second')
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(sent).toEqual(['first', 'second', 'third'])
  })
})
