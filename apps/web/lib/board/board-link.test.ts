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

interface FakeSocket extends BoardSocket {
  sent: unknown[]
  open: () => void
  msg: (msg: BoardServerMessage) => void
  drop: (code: number) => void
}

function fakeSocket(): FakeSocket {
  const sent: unknown[] = []
  const sock: FakeSocket = {
    sent,
    onopen: null,
    onmessage: null,
    onclose: null,
    send: (data: string) => void sent.push(JSON.parse(data)),
    close: () => {},
    open: () => sock.onopen?.(),
    msg: (msg) => sock.onmessage?.({ data: JSON.stringify(msg) }),
    drop: (code) => sock.onclose?.({ code }),
  }
  return sock
}

describe('board-link', () => {
  afterEach(() => vi.useRealTimers())

  it('builds the WebSocket URL, connects, renews tokens, fast-reconnects with resume on 4503, and stops on 4410', async () => {
    expect(boardSyncUrl('ws://localhost:1234', 'b_123')).toBe(
      `ws://localhost:1234?${BOARD_PARAM}=b_123&${TAB_VERSION_PARAM}=${SCHEMA_VERSION}`,
    )

    vi.useFakeTimers()
    const sockets: FakeSocket[] = []
    let tokenSeq = 0
    const link = openBoardLink({
      syncUrl: 'ws://sync.test',
      boardId: 'b1',
      initialContent: blankBoardContent(),
      initialAccess: 'edit',
      fetchToken: vi.fn(async () => `tok-${++tokenSeq}`),
      createSocket: () => {
        const s = fakeSocket()
        sockets.push(s)
        return s
      },
      random: () => 0.5,
    })

    await Promise.resolve()
    const first = sockets[0]
    if (!first) throw new Error('no socket')
    first.open()
    expect(first.sent[0]).toMatchObject({ type: 'hello', token: 'tok-1' })

    first.msg({
      type: 'welcome',
      syncId: 's1',
      tabId: 1,
      seq: 2,
      secret: 'sec-1',
      access: 'edit',
      size: { pages: 1, pictures: 0, notes: 0, sections: 0, connectors: 0, comments: 0, bytes: 100 },
      tabs: { 1: 'Asha' },
      processed: { lastChangeSet: 0, rejected: [] },
      catchUp: { board: blankBoardContent() },
      presence: true,
      presenceNote: true,
      presencePage: true,
    })
    expect(link.state().status).toBe('connected')

    first.msg({ type: 'token' })
    await Promise.resolve()
    expect(first.sent).toContainEqual({ type: 'token', token: 'tok-2' })

    first.drop(SYNC_CLOSE.storeFailed)
    expect(link.state().status).toBe('reconnecting')
    await vi.advanceTimersByTimeAsync(150)
    const second = sockets[1]
    if (!second) throw new Error('no reconnect socket')
    second.open()
    expect(second.sent[0]).toMatchObject({
      type: 'hello',
      token: 'tok-3',
      resume: { syncId: 's1', tabId: 1, seq: 2, secret: 'sec-1' },
    })

    second.drop(SYNC_CLOSE.designDeleted)
    expect(link.state()).toMatchObject({ status: 'ended', endReason: 'deleted' })
    await vi.advanceTimersByTimeAsync(5000)
    expect(sockets).toHaveLength(2)
    link.destroy()
  })
})
