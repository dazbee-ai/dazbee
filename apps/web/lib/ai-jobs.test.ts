// AI job poller state machine: polling cadence, completion notes, offline retry, reload catch-up, and board jobs.
import { describe, expect, it } from 'vitest'

import type { MyAiJob } from '@dazbee/schema'

import { type AiNoteView, noteKindOf, POLL_MS, pollJobs } from './ai-jobs.ts'

const AT = '2026-11-27T10:00:00.000Z'
const job = (id: string, over: Partial<MyAiJob> = {}): MyAiJob => ({
  id,
  kind: 'round',
  state: 'running',
  workspaceId: 'w',
  brandId: 'b',
  designId: 'd',
  designName: 'Diwali serum sale',
  made: 0,
  failed: 0,
  createdAt: AT,
  endedAt: null,
  ...over,
})
const ended = (id: string, over: Partial<MyAiJob> = {}) => job(id, { state: 'done', made: 4, endedAt: AT, ...over })
const settle = () => new Promise((done) => setTimeout(done, 0))

function poll(reads: (readonly MyAiJob[])[]) {
  const timers: { ms: number; run: () => void }[] = []
  const notes: AiNoteView[] = []
  let n = 0
  const p = pollJobs({
    read: async () => reads[Math.min(n++, reads.length - 1)] ?? [],
    after: (ms, run) => {
      const timer = { ms, run }
      timers.push(timer)
      return () => timers.splice(timers.indexOf(timer), 1)
    },
    onNotes: (made) => notes.push(...made),
  })
  const tick = async () => {
    for (const timer of timers.splice(0)) timer.run()
    await settle()
  }
  return { p, timers, notes, tick, reads: () => n }
}

describe('pollJobs & noteKindOf', () => {
  it('polls on POLL_MS while active, emits note once finished, stops when idle, and supports wake/stop', async () => {
    const { p, timers, notes, tick, reads } = poll([[job('j1')], [ended('j1')], [job('j2')]])
    await settle()
    expect(timers.map((t) => t.ms)).toEqual([POLL_MS])
    await tick()
    expect(notes.map((n) => [n.jobId, n.kind])).toEqual([['j1', 'ready']])
    expect(p.polling()).toBe(false)
    p.wake()
    await settle()
    expect([reads(), p.polling()]).toEqual([3, true])
    p.stop()
    expect(p.polling()).toBe(false)
  })

  it('retries failed reads on wake and detects jobs that ended during reload or started newly', async () => {
    const timers: (() => void)[] = []
    const notes: AiNoteView[] = []
    const started: (readonly string[])[] = []
    const answers: (() => readonly MyAiJob[])[] = [
      () => [ended('j4')],
      () => {
        throw new Error('offline')
      },
      () => [job('j3')],
      () => [ended('j3')],
    ]
    const p = pollJobs({
      read: async () => (answers.shift() ?? (() => []))(),
      after: (_ms, run) => {
        timers.push(run)
        return () => {}
      },
      onNotes: (made) => notes.push(...made),
      running: ['j4'],
      onStarted: (ids) => started.push(ids),
    })
    await settle()
    expect(notes.map((n) => n.jobId)).toEqual(['j4'])
    p.wake()
    await settle()
    expect(timers).toHaveLength(1)
    for (let i = 0; i < 2; i++) {
      timers.shift()?.()
      await settle()
    }
    expect(started).toEqual([['j3']])
    expect(notes.map((n) => n.jobId)).toEqual(['j4', 'j3'])
  })

  it('polls board jobs, ignores orphan jobs, and classifies noteKindOf outcomes', async () => {
    const boardJob = job('jb1', { designId: null, designName: null, boardId: 'b1', boardName: 'Summer Board' })
    const boardEnded = ended('jb1', { designId: null, designName: null, boardId: 'b1', boardName: 'Summer Board' })
    const { p, notes, tick } = poll([[boardJob], [boardEnded]])
    await settle()
    await tick()
    expect(notes[0]).toMatchObject({ jobId: 'jb1', boardId: 'b1', boardName: 'Summer Board' })
    expect(p.polling()).toBe(false)

    const orphan = poll([[job('orphan', { kind: 'layering', designId: null, designName: null })], []])
    await settle()
    await orphan.tick()
    expect([orphan.p.polling(), orphan.notes]).toEqual([false, []])

    expect([
      noteKindOf(ended('a')),
      noteKindOf(ended('a', { failed: 1 })),
      noteKindOf(ended('a', { state: 'failed', made: 0, failed: 4 })),
      noteKindOf(ended('a', { kind: 'layering' })),
      noteKindOf(ended('a', { state: 'cancelled' })),
    ]).toEqual(['ready', 'some', 'none', 'layers', null])
  })
})
