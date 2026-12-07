// Loaded Board rooms on the sync server (ADR-0026): mirrors `design-host.ts` with byte-budgeted
// admission, idle unloading with fold, ordered event delivery, and shared event-loop turns.
import { createHash } from 'node:crypto'

import { type Db, storedBoardBytes } from '@dazbee/db'
import {
  type BoardConnection,
  type BoardHost,
  type BoardHostOptions,
  type BoardJournal,
  openBoardHost,
} from '@dazbee/doc/board-sync'
import type { Who } from '@dazbee/doc/sync'
import { type Access, type BoardServerMessage, SYNC_CLOSE } from '@dazbee/schema'

import { pgBoardJournal } from './board-journal.ts'
import { GOING_AWAY } from './design-host.ts'
import { idleDesigns } from './idle.ts'
import type { Limits } from './limits.ts'
import type { Data } from './outgoing.ts'
import { turns } from './turns.ts'

export interface BoardSocket {
  send(data: Data, message: BoardServerMessage): void
  close(code: number, reason: string): void
}

export interface BoardsOptions {
  db: Db
  limits: Pick<Limits, 'idleMs' | 'idleDesigns' | 'loadedBytes'>
  log?: (line: string) => void
  host?: Partial<BoardHostOptions>
  journal?: (boardId: string, turn: () => Promise<void>) => BoardJournal
}

export interface Boards {
  connect(boardId: string, socket: BoardSocket, hello: unknown, who: Who): void
  message(boardId: string, socket: BoardSocket, message: unknown, wireBytes: number): void
  close(boardId: string, socket: BoardSocket): void
  access(boardId: string, socket: BoardSocket, access: Access): void
  host(boardId: string): BoardHost | undefined
  /** Reloads Board `boardId` if it is loaded, or every loaded Board with none, after a change made outside this server. */
  written(boardId?: string): void
  loadedBytes(): number
  settled(): Promise<void>
  closeAll(): Promise<void>
}

type Waiting =
  | { type: 'connect'; socket: BoardSocket; hello: unknown; who: Who }
  | { type: 'message'; socket: BoardSocket; message: unknown; wireBytes: number }
  | { type: 'close'; socket: BoardSocket }
  | { type: 'access'; socket: BoardSocket; access: Access }

interface Slot {
  state: 'admitting' | 'open' | 'unloading'
  waiting: Waiting[]
  host?: BoardHost
  reserved: number
  sockets: Map<BoardSocket, BoardConnection>
  done: Promise<void>
}

/** Manages live Board hosts in memory backed by Postgres. */
export function openBoards(options: BoardsOptions): Boards {
  const { db, limits } = options
  const log = options.log ?? (() => {})
  const slots = new Map<string, Slot>()
  const idle = idleDesigns<string>(limits)
  const turn = turns()
  const journalOf = options.journal ?? ((boardId, t) => pgBoardJournal(db, boardId, t))
  let admissions = Promise.resolve()
  let closing = false

  function route(boardId: string, event: Waiting) {
    if (closing && event.type === 'connect') return event.socket.close(GOING_AWAY, 'the server is restarting')
    let slot = slots.get(boardId)
    if (!slot) {
      if (event.type === 'message') event.socket.close(SYNC_CLOSE.protocol, 'say hello first')
      if (event.type !== 'connect') return
      slot = admit(boardId)
    }
    if (slot.state === 'open') deliver(boardId, slot, event)
    else slot.waiting.push(event)
  }

  function admit(boardId: string): Slot {
    let admitted = () => {}
    const slot: Slot = {
      state: 'admitting',
      waiting: [],
      reserved: 0,
      sockets: new Map(),
      done: new Promise<void>((resolve) => (admitted = resolve)),
    }
    slots.set(boardId, slot)
    admissions = admissions.then(() =>
      admission(boardId, slot)
        .catch((error: unknown) => {
          log(`board ${boardId}: could not be admitted: ${String(error)}`)
          refuse(boardId, slot, SYNC_CLOSE.storeFailed, "the server couldn't load the board; reconnecting")
        })
        .finally(admitted),
    )
    return slot
  }

  async function admission(boardId: string, slot: Slot) {
    let bytes: number | null
    try {
      bytes = await storedBoardBytes(db, boardId)
    } catch (error) {
      log(`board ${boardId}: could not be sized: ${String(error)}`)
      return refuse(boardId, slot, SYNC_CLOSE.storeFailed, "the server couldn't load the board; reconnecting")
    }
    if (bytes === null) {
      return refuse(boardId, slot, SYNC_CLOSE.designDeleted, 'the board was deleted')
    }
    while (loadedBytes() + bytes > limits.loadedBytes) {
      if (!idle.releaseLongest()) {
        log(`board ${boardId}: refused, server busy`)
        return refuse(boardId, slot, SYNC_CLOSE.serverBusy, 'the server is busy; try again in a moment')
      }
      await Promise.all([...slots.values()].filter((s) => s.state === 'unloading').map((s) => s.done))
    }
    slot.reserved = bytes
    const host = openBoardHost(journalOf(boardId, turn), {
      hashSecret,
      log,
      ...options.host,
      turn,
      dropped: () => {
        idle.forget(boardId)
        if (slots.get(boardId) === slot) slots.delete(boardId)
      },
    })
    slot.host = host
    slot.state = 'open'
    const queued = slot.waiting.splice(0)
    for (const ev of queued) deliver(boardId, slot, ev)
    if (slot.sockets.size === 0 && slots.get(boardId) === slot) markIdle(boardId)
  }

  function refuse(boardId: string, slot: Slot, code: number, reason: string) {
    if (slots.get(boardId) === slot) slots.delete(boardId)
    for (const ev of slot.waiting.splice(0)) {
      if (ev.type === 'connect') ev.socket.close(code, reason)
    }
  }

  function deliver(boardId: string, slot: Slot, event: Waiting) {
    const host = slot.host
    if (!host) return
    if (event.type === 'connect') {
      idle.wake(boardId)
      const conn: BoardConnection = {
        send: (message) => event.socket.send(JSON.stringify(message), message),
        close: (code, reason) => {
          slot.sockets.delete(event.socket)
          event.socket.close(code, reason)
          if (slot.sockets.size === 0 && slots.get(boardId) === slot) markIdle(boardId)
        },
      }
      slot.sockets.set(event.socket, conn)
      host.connect(conn, event.hello, event.who)
      return
    }
    const conn = slot.sockets.get(event.socket)
    if (!conn) return
    if (event.type === 'close') {
      slot.sockets.delete(event.socket)
      host.close(conn)
      if (slot.sockets.size === 0 && slots.get(boardId) === slot) markIdle(boardId)
      return
    }
    if (event.type === 'access') {
      host.access(conn, event.access)
      return
    }
    host.message(conn, event.message, event.wireBytes)
  }

  function markIdle(boardId: string) {
    if (idle.mayUnload(boardId, () => void unload(boardId))) {
      void unload(boardId)
    }
  }

  async function unload(boardId: string) {
    const slot = slots.get(boardId)
    if (!slot || slot.state !== 'open' || slot.sockets.size > 0 || !slot.host) return
    slot.state = 'unloading'
    let finished = () => {}
    slot.done = new Promise<void>((resolve) => (finished = resolve))
    try {
      const unloaded = await slot.host.unload()
      if (!unloaded) {
        slot.state = 'open'
        for (const ev of slot.waiting.splice(0)) deliver(boardId, slot, ev)
        return
      }
      idle.forget(boardId)
      if (slots.get(boardId) === slot) slots.delete(boardId)
      const pending = slot.waiting.splice(0)
      if (pending.some((ev) => ev.type === 'connect')) {
        for (const ev of pending) route(boardId, ev)
      }
    } finally {
      finished()
    }
  }

  function loadedBytes(): number {
    let total = 0
    for (const slot of slots.values()) {
      total += slot.host ? Math.max(slot.host.bytes(), slot.reserved) : slot.reserved
    }
    return total
  }

  return {
    connect: (boardId, socket, hello, who) => route(boardId, { type: 'connect', socket, hello, who }),
    message: (boardId, socket, message, wireBytes) => route(boardId, { type: 'message', socket, message, wireBytes }),
    close: (boardId, socket) => route(boardId, { type: 'close', socket }),
    access: (boardId, socket, access) => route(boardId, { type: 'access', socket, access }),
    host: (boardId) => slots.get(boardId)?.host,
    written(boardId) {
      const held = boardId === undefined ? [...slots.values()] : [slots.get(boardId)]
      for (const slot of held) slot?.host?.reload()
    },
    loadedBytes,
    async settled() {
      await admissions
      for (const slot of [...slots.values()]) {
        await slot.done
        await slot.host?.settled()
      }
    },
    async closeAll() {
      closing = true
      idle.releaseAll()
      await admissions
      for (const [boardId, slot] of [...slots]) {
        for (const [socket, conn] of [...slot.sockets]) {
          slot.sockets.delete(socket)
          slot.host?.close(conn)
          socket.close(GOING_AWAY, 'the server is restarting')
        }
        for (const ev of slot.waiting.splice(0)) {
          if (ev.type === 'connect') ev.socket.close(GOING_AWAY, 'the server is restarting')
        }
        if (slot.state === 'unloading') await slot.done
        if (slot.host && slots.get(boardId) === slot) await slot.host.unload()
        slots.delete(boardId)
      }
    },
  }
}

function hashSecret(secret: string): string {
  return createHash('sha256').update(secret).digest('hex')
}
