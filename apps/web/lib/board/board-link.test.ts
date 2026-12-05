import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  blankBoardContent,
  BOARD_PARAM,
  type BoardServerMessage,
  SCHEMA_VERSION,
  SYNC_CLOSE,
  TAB_VERSION_PARAM,
} from '@dazbee/schema'

import { type BoardSocket, boardSyncUrl, openBoardLink } from './board-link.ts'

function fakeSocket(): BoardSocket & {
  sent: unknown[]
  triggerOpen: () => void
  triggerMessage: (msg: BoardServerMessage) => void
  triggerClose: (code: number) => void
} {
  const sent: unknown[] = []
  const sock: BoardSocket & {
    sent: unknown[]
    triggerOpen: () => void
    triggerMessage: (msg: BoardServerMessage) => void
    triggerClose: (code: number) => void
  } = {
    sent,
    onopen: null,
    onmessage: null,
    onclose: null,
    send(data: string) {
      sent.push(JSON.parse(data))
    },
    close() {},
    triggerOpen() {
      sock.onopen?.()
    },
    triggerMessage(msg: BoardServerMessage) {
      sock.onmessage?.({ data: JSON.stringify(msg) })
    },
    triggerClose(code: number) {
      sock.onclose?.({ code })
    },
  }
  return sock
}

describe('board-link', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('builds the Board sync WebSocket URL with board and schemaVersion params', () => {
    expect(boardSyncUrl('ws://localhost:1234', 'b_123')).toBe(
      `ws://localhost:1234?${BOARD_PARAM}=b_123&${TAB_VERSION_PARAM}=${SCHEMA_VERSION}`,
    )
  })

  it('connects, applies welcome, renews token on { type: "token" }, reconnects immediately on 4503, and stops on 4410', async () => {
    vi.useFakeTimers()
    const sockets: ReturnType<typeof fakeSocket>[] = []
    let tokenSeq = 0
    const fetchToken = vi.fn(async () => `tok-${++tokenSeq}`)

    const link = openBoardLink({
      syncUrl: 'ws://sync.test',
      boardId: 'b1',
      initialContent: blankBoardContent(),
      initialAccess: 'edit',
      fetchToken,
      createSocket: () => {
        const s = fakeSocket()
        sockets.push(s)
        return s
      },
      random: () => 0.5,
    })

    // Flush token promise
    await Promise.resolve()
    expect(sockets).toHaveLength(1)
    const first = sockets[0]
    expect(first).toBeDefined()
    if (!first) return

    first.triggerOpen()
    expect(first.sent[0]).toMatchObject({ type: 'hello', token: 'tok-1' })

    first.triggerMessage({
      type: 'welcome',
      syncId: 's1',
      tabId: 1,
      seq: 2,
      secret: 'sec-1',
      access: 'edit',
      size: { pages: 1, takes: 0, refs: 0, notes: 0, sections: 0, connectors: 0, comments: 0, bytes: 100 },
      tabs: { 1: 'Asha' },
      processed: { lastChangeSet: 0, rejected: [] },
      catchUp: { board: blankBoardContent() },
      presence: true,
      presenceNote: true,
      presencePage: true,
    })
    expect(link.state().status).toBe('connected')

    // Token renewal
    first.triggerMessage({ type: 'token' })
    await Promise.resolve()
    expect(first.sent).toContainEqual({ type: 'token', token: 'tok-2' })

    // Server AI/snapshot write triggers 4503 -> fast reconnect with resume
    first.triggerClose(SYNC_CLOSE.storeFailed)
    expect(link.state().status).toBe('reconnecting')
    await vi.advanceTimersByTimeAsync(150)
    expect(sockets).toHaveLength(2)
    const second = sockets[1]
    expect(second).toBeDefined()
    if (!second) return
    second.triggerOpen()
    expect(second.sent[0]).toMatchObject({
      type: 'hello',
      token: 'tok-3',
      resume: { syncId: 's1', tabId: 1, seq: 2, secret: 'sec-1' },
    })

    // Board deleted (4410) stops reconnecting permanently
    second.triggerClose(SYNC_CLOSE.designDeleted)
    expect(link.state().status).toBe('ended')
    expect(link.state().endReason).toBe('deleted')
    await vi.advanceTimersByTimeAsync(5000)
    expect(sockets).toHaveLength(2)

    link.destroy()
  })
})
