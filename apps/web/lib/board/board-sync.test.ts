// Board WebSocket sync lifecycle (hello/welcome/token renewal/4503 fast-resume/4410 stop) and AI written-handshake polling.
import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  blankBoardContent,
  BOARD_PARAM,
  type BoardAi,
  type BoardServerMessage,
  SCHEMA_VERSION,
  SYNC_CLOSE,
  TAB_VERSION_PARAM,
} from '@dazbee/schema'

import { activeBoardJobs, pendingWrittenTasks, startBoardAiPoller, takeArrivalPercent } from './board-ai-poll.ts'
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

describe('board sync and AI polling', () => {
  afterEach(() => vi.useRealTimers())

  it('connects WS, renews tokens, fast-reconnects with resume on 4503, and stops permanently on 4410', async () => {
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

  it('detects finished takes awaiting written handshake, computes progress, and marks each written once', async () => {
    const AT = '2026-06-15T12:00:00Z'
    const ai: BoardAi = {
      briefs: [],
      takes: [
        {
          takeId: 't1',
          briefId: 'br1',
          jobId: 'j1',
          callIndex: 1,
          kind: 'draft',
          state: 'waiting',
          assetId: null,
          updatedAt: AT,
        },
        {
          takeId: 't2',
          briefId: 'br1',
          jobId: 'j1',
          callIndex: 2,
          kind: 'draft',
          state: 'waiting',
          assetId: null,
          updatedAt: AT,
        },
      ],
      jobs: [
        {
          id: 'j1',
          kind: 'round',
          state: 'running',
          output: null,
          error: null,
          createdAt: AT,
          endedAt: null,
          calls: [
            {
              index: 1,
              function: 'draft',
              state: 'done',
              output: {
                kind: 'pictures',
                pictures: [{ key: 'ai/pic-1.png', assetId: 'asset-1', width: 1080, height: 1350 }],
              },
            },
            { index: 2, function: 'draft', state: 'running' },
          ],
        },
      ],
      refines: [],
    }
    expect(pendingWrittenTasks(ai)).toEqual([{ takeId: 't1', jobId: 'j1', callIndex: 1 }])
    expect(activeBoardJobs(ai)).toEqual([{ jobId: 'j1', kind: 'round', total: 2, ready: 0, failed: 0 }])
    expect([takeArrivalPercent(ai, 't1'), takeArrivalPercent(ai, 't2')]).toEqual([95, 58])

    vi.useFakeTimers()
    const markWritten = vi.fn(async () => {})
    const onWritten = vi.fn()
    const poller = startBoardAiPoller({
      fetchBoardAi: vi.fn(async () => ai),
      markWritten,
      onUpdate: vi.fn(),
      onWritten,
      fastMs: 1000,
    })
    await vi.advanceTimersByTimeAsync(10)
    expect(markWritten).toHaveBeenCalledTimes(1)
    expect(markWritten).toHaveBeenCalledWith({ takeId: 't1', jobId: 'j1', callIndex: 1 })
    expect(onWritten).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1100)
    expect(markWritten).toHaveBeenCalledTimes(1)
    poller.destroy()
  })
})
