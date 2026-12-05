// Async Board host between connections and its Postgres journal (ADR-0026): mirrors DesignHost
// (`sync/host.ts`) with ordered event processing, serialized fenced writes, immediate preview/
// presence/pong delivery, automatic folding on threshold or idle unload, and dead-letter burying.
import {
  type Access,
  BOARD_SYNC_LIMITS,
  type BoardEntry,
  type BoardSaved,
  type BoardServerMessage,
  SYNC_CLOSE,
} from '@dazbee/schema'

import { DesignGone } from '../sync/journal.ts'
import type { Who } from '../sync/server.ts'
import { type BoardOutgoing, type BoardServer, type BoardServerOptions, openBoardServer } from './server.ts'
import type { BoardLoaded } from './state.ts'

export interface BoardConnection {
  send(message: BoardServerMessage): void
  close(code: number, reason: string): void
}

export interface BoardJournal {
  load(): Promise<(BoardLoaded & { lastEntry: number }) | null>
  append(entries: readonly BoardEntry[], expected: number): Promise<void>
  fold(saved: BoardSaved, expected: number): Promise<void>
  bury(saved: BoardSaved, expected: number, from: number, reason: string): Promise<void>
}

export interface BoardHostOptions extends BoardServerOptions {
  foldEntries?: number
  foldBytes?: number
  turn?: () => Promise<void>
  dropped?: (code: number) => void
}

export interface BoardHost {
  connect(conn: BoardConnection, hello: unknown, who: Who): void
  message(conn: BoardConnection, message: unknown, wireBytes: number): void
  close(conn: BoardConnection): void
  access(conn: BoardConnection, access: Access): void
  server(): BoardServer | undefined
  settled(): Promise<void>
  bytes(): number
  unload(): Promise<boolean>
  /**
   * Closes every tab with `storeFailed` and lets the Board load again, after a change written
   * outside the sync server: each tab reconnects, gets the change in its catch-up and sends again
   * what wasn't stored.
   */
  reload(): void
}

interface Out {
  conn: BoardConnection
  message: BoardServerMessage
}

interface PendingWrite {
  out: Out[]
  run: () => Promise<void>
}

class BoardWriteQueue {
  #flying = false
  #queue: PendingWrite[] = []
  last: number

  constructor(lastEntry: number) {
    this.last = lastEntry
  }

  busy(): boolean {
    return this.#flying || this.#queue.length > 0
  }

  after(item: Out): void {
    const tail = this.#queue[this.#queue.length - 1]
    if (tail) tail.out.push(item)
    else this.#queue.push({ out: [item], run: async () => {} })
  }

  enqueue(
    out: Out[],
    run: () => Promise<void>,
    nextLast: number,
    onDone: (delivered: Out[]) => void,
    onFail: (err: unknown) => void,
  ): void {
    this.last = nextLast
    this.#queue.push({ out, run })
    if (!this.#flying) this.#drain(onDone, onFail)
  }

  #drain(onDone: (delivered: Out[]) => void, onFail: (err: unknown) => void): void {
    const next = this.#queue.shift()
    if (!next) {
      this.#flying = false
      return
    }
    this.#flying = true
    void next
      .run()
      .then(() => {
        this.#flying = false
        onDone(next.out)
        if (this.#queue.length > 0) this.#drain(onDone, onFail)
      })
      .catch((error: unknown) => {
        this.#flying = false
        this.#queue = []
        onFail(error)
      })
  }
}

type Event =
  | { type: 'connect'; conn: BoardConnection; hello: unknown; who: Who }
  | { type: 'message'; conn: BoardConnection; message: unknown; wireBytes: number }
  | { type: 'close'; conn: BoardConnection }
  | { type: 'access'; conn: BoardConnection; access: Access }
  | { type: 'fold' }

const UNSAVED = "the server couldn't store the latest changes; reconnecting"
const DELETED = 'the board was deleted'
const CHANGED = 'the board was changed elsewhere; reconnecting'

/** Opens an async Board host backed by `journal`. */
export function openBoardHost(journal: BoardJournal, options: BoardHostOptions): BoardHost {
  const foldEntries = options.foldEntries ?? BOARD_SYNC_LIMITS.foldEntries
  const foldBytes = options.foldBytes ?? BOARD_SYNC_LIMITS.foldBytes
  const events: Event[] = []
  let server: BoardServer | undefined
  let writes = new BoardWriteQueue(0)
  let opening = false
  let working = false
  let waitingTurn = false
  let granted = false
  let closed = false
  let epoch = 0
  let sinceFold = { entries: 0, bytes: 0 }
  const tabs = new Map<BoardConnection, number>()
  const conns = new Map<number, BoardConnection>()
  const welcomed = new Set<BoardConnection>()
  const presenceWaiting = new Map<BoardConnection, Map<number, BoardServerMessage>>()
  const waiters: (() => void)[] = []

  function push(event: Event) {
    if (closed) throw new Error('the board host is closed')
    events.push(event)
    work()
  }

  function work() {
    if (!server) return open()
    if (working || waitingTurn) return
    working = true
    try {
      while (events.length > 0 && server && !closed) {
        const next = events[0]
        if (!next) break
        if (options.turn && !granted && (next.type === 'connect' || next.type === 'fold')) {
          waitingTurn = true
          const myEpoch = epoch
          void options.turn().then(() => {
            waitingTurn = false
            if (closed || epoch !== myEpoch) return
            granted = true
            work()
          })
          return
        }
        granted = false
        events.shift()
        handle(next)
      }
    } finally {
      working = false
      if (!opening && !waitingTurn && events.length === 0 && !writes.busy()) flushWaiters()
    }
  }

  function open() {
    if (opening || closed) return
    opening = true
    const myEpoch = epoch
    void (async () => {
      try {
        if (options.turn) await options.turn()
        const loaded = await journal.load()
        if (closed || epoch !== myEpoch) return
        if (!loaded) {
          drop(SYNC_CLOSE.designDeleted, DELETED)
          return
        }
        const opened = openBoardServer(loaded, options)
        const dead = opened.dead
        if (dead) {
          await journal.bury(opened.save(), loaded.lastEntry, dead.from, dead.reason)
          if (closed || epoch !== myEpoch) return
        }
        server = opened
        writes = new BoardWriteQueue(loaded.lastEntry)
        sinceFold = { entries: 0, bytes: 0 }
      } catch (error) {
        if (closed || epoch !== myEpoch) return
        if (error instanceof DesignGone) drop(SYNC_CLOSE.designDeleted, DELETED)
        else drop(SYNC_CLOSE.storeFailed, UNSAVED)
      } finally {
        opening = false
        if (server && !closed) work()
        else flushWaiters()
      }
    })()
  }

  function handle(event: Event) {
    if (!server) return
    if (event.type === 'fold') {
      if (sinceFold.entries === 0) return
      const saved = server.save()
      const expected = writes.last
      sinceFold = { entries: 0, bytes: 0 }
      enqueueWrite([], () => journal.fold(saved, expected), expected)
      return
    }
    if (event.type === 'connect') {
      const joined = server.join(event.hello, event.who)
      if ('close' in joined) {
        event.conn.close(joined.close, joined.reason)
        return
      }
      const existing = conns.get(joined.tabId)
      if (existing && existing !== event.conn) {
        tabs.delete(existing)
        welcomed.delete(existing)
        presenceWaiting.delete(existing)
        existing.close(SYNC_CLOSE.replaced, 'the tab connected again')
      }
      tabs.set(event.conn, joined.tabId)
      conns.set(joined.tabId, event.conn)
      deliver(joined.out, server.takeJournal())
      return
    }
    const tabId = tabs.get(event.conn)
    if (tabId === undefined) return
    if (event.type === 'close') {
      tabs.delete(event.conn)
      welcomed.delete(event.conn)
      presenceWaiting.delete(event.conn)
      if (conns.get(tabId) === event.conn) conns.delete(tabId)
      deliver(server.leave(tabId), [])
      return
    }
    if (event.type === 'access') {
      deliver(server.setAccess(tabId, event.access), [])
      return
    }
    const res = server.receive(tabId, event.message, event.wireBytes)
    if ('close' in res) {
      tabs.delete(event.conn)
      welcomed.delete(event.conn)
      presenceWaiting.delete(event.conn)
      if (conns.get(tabId) === event.conn) conns.delete(tabId)
      event.conn.close(res.close, res.reason)
      deliver(server.leave(tabId), [])
      return
    }
    deliver(res, server.takeJournal())
  }

  function deliver(outgoing: BoardOutgoing[], entries: BoardEntry[]) {
    const items: Out[] = []
    for (const out of outgoing) {
      if (out.to === 'all') {
        for (const [id, conn] of conns) {
          if (id === out.except) continue
          items.push({ conn, message: out.message })
        }
      } else {
        const conn = conns.get(out.to)
        if (conn) items.push({ conn, message: out.message })
      }
    }
    if (entries.length === 0) {
      for (const item of items) sendImmediate(item)
      return
    }
    const expected = writes.last
    const last = entries[entries.length - 1]?.entry ?? expected
    const bytes = entries.reduce((sum, e) => sum + (e.kind === 'accepted' ? e.bytes : 64), 0)
    sinceFold = { entries: sinceFold.entries + entries.length, bytes: sinceFold.bytes + bytes }
    enqueueWrite(items, () => journal.append(entries, expected), last)
    if (sinceFold.entries >= foldEntries || sinceFold.bytes >= foldBytes) {
      events.push({ type: 'fold' })
    }
  }

  function sendImmediate({ conn, message }: Out) {
    if (!tabs.has(conn)) return
    if (message.type === 'preview') {
      if (welcomed.has(conn)) conn.send(message)
      return
    }
    if (message.type === 'presence') {
      if (welcomed.has(conn)) {
        conn.send(message)
      } else {
        let map = presenceWaiting.get(conn)
        if (!map) {
          map = new Map()
          presenceWaiting.set(conn, map)
        }
        map.set(message.tabId, message)
      }
      return
    }
    if (writes.busy()) {
      writes.after({ conn, message })
      return
    }
    sendAfterWelcome(conn, message)
  }

  function sendAfterWelcome(conn: BoardConnection, message: BoardServerMessage) {
    if (!tabs.has(conn)) return
    conn.send(message)
    if (message.type === 'welcome') {
      welcomed.add(conn)
      const queued = presenceWaiting.get(conn)
      if (queued) {
        presenceWaiting.delete(conn)
        for (const p of queued.values()) conn.send(p)
      }
    }
  }

  function enqueueWrite(out: Out[], write: () => Promise<void>, nextLast: number) {
    const myEpoch = epoch
    writes.enqueue(
      out,
      write,
      nextLast,
      (delivered) => {
        if (closed || epoch !== myEpoch) return
        for (const item of delivered) sendAfterWelcome(item.conn, item.message)
        if (!writes.busy() && !working && !opening && !waitingTurn && events.length === 0) flushWaiters()
      },
      (error) => {
        if (closed || epoch !== myEpoch) return
        if (error instanceof DesignGone) drop(SYNC_CLOSE.designDeleted, DELETED)
        else drop(SYNC_CLOSE.storeFailed, UNSAVED)
      },
    )
  }

  function drop(code: number, reason: string) {
    epoch += 1
    server = undefined
    const pending = [...tabs.keys()]
    for (const ev of events) {
      if (ev.type === 'connect' && !tabs.has(ev.conn)) pending.push(ev.conn)
    }
    events.length = 0
    tabs.clear()
    conns.clear()
    welcomed.clear()
    presenceWaiting.clear()
    for (const conn of pending) conn.close(code, reason)
    options.dropped?.(code)
    flushWaiters()
  }

  function flushWaiters() {
    while (waiters.length > 0) waiters.shift()?.()
  }

  async function settled(): Promise<void> {
    if (!opening && !working && !waitingTurn && events.length === 0 && !writes.busy()) return
    await new Promise<void>((resolve) => waiters.push(resolve))
    await settled()
  }

  return {
    connect: (conn, hello, who) => push({ type: 'connect', conn, hello, who }),
    message: (conn, message, wireBytes) => push({ type: 'message', conn, message, wireBytes }),
    close: (conn) => push({ type: 'close', conn }),
    access: (conn, access) => push({ type: 'access', conn, access }),
    server: () => server,
    settled,
    bytes: () => (server ? server.size().bytes : 0),
    reload() {
      if (!closed) drop(SYNC_CLOSE.storeFailed, CHANGED)
    },
    async unload(): Promise<boolean> {
      await settled()
      if (tabs.size > 0) return false
      if (server && sinceFold.entries > 0) {
        push({ type: 'fold' })
        await settled()
      }
      if (tabs.size > 0) return false
      closed = true
      server = undefined
      return true
    },
  }
}
