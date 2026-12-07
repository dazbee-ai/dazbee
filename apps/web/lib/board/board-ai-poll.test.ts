import { afterEach, describe, expect, it, vi } from 'vitest'

import type { BoardAi } from '@dazbee/schema'

import { activeBoardJobs, pendingWrittenTasks, startBoardAiPoller, takeArrivalPercent } from './board-ai-poll.ts'

const AT = '2026-06-15T12:00:00Z'
const sampleAi = (): BoardAi => ({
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
})

describe('board-ai-poll', () => {
  afterEach(() => vi.useRealTimers())

  it('detects finished takes awaiting written handshake, computes progress, and marks each written once', async () => {
    const ai = sampleAi()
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
