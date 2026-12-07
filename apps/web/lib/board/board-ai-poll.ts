// Board AI polling and arrival handshake (`GET .../boards/[boardId]/ai` + `POST .../written`):
// detects completed picture calls for rounds, more-like-this, resizes, try-again, and refines,
// marks each take written once so the server stamps `boards.content` and broadcasts `board_written`,
// and summarizes active job progress for the top progress pill and take arrival overlays.
import { type AiJobKind, BoardAi, jobRunning, madeCallPicture, REFINE_CALL } from '@dazbee/schema'

export interface ActiveBoardJob {
  jobId: string
  kind: AiJobKind
  total: number
  ready: number
  failed: number
}

export interface WrittenTask {
  takeId: string
  jobId: string
  callIndex: number
}

/** Finds every AI take or refine whose worker call finished with a picture but is not yet marked written. */
export function pendingWrittenTasks(ai: BoardAi): WrittenTask[] {
  const tasks: WrittenTask[] = []
  const seen = new Set<string>()

  for (const take of ai.takes) {
    if (take.state !== 'waiting') continue
    const assetId = madeCallPicture(ai.jobs, take.jobId, take.callIndex)
    if (!assetId) continue
    const key = `${take.takeId}:${take.jobId}:${take.callIndex}`
    if (seen.has(key)) continue
    seen.add(key)
    tasks.push({ takeId: take.takeId, jobId: take.jobId, callIndex: take.callIndex })
  }

  for (const refine of ai.refines) {
    if (refine.resultAssetId !== null) continue
    const assetId = madeCallPicture(ai.jobs, refine.jobId, REFINE_CALL.edit)
    if (!assetId) continue
    const key = `${refine.takeId}:${refine.jobId}:${REFINE_CALL.edit}`
    if (seen.has(key)) continue
    seen.add(key)
    tasks.push({ takeId: refine.takeId, jobId: refine.jobId, callIndex: REFINE_CALL.edit })
  }

  return tasks
}

/** Summarizes currently running/waiting AI jobs on the Board for the top dark progress pill. */
export function activeBoardJobs(ai: BoardAi): ActiveBoardJob[] {
  const out: ActiveBoardJob[] = []
  for (const job of ai.jobs) {
    if (!jobRunning(job)) continue
    const linked = ai.takes.filter((t) => t.jobId === job.id)
    if (linked.length > 0) {
      const ready = linked.filter((t) => t.state === 'arrived' || t.state === 'editable').length
      const failed = linked.filter((t) => t.state === 'failed').length
      out.push({ jobId: job.id, kind: job.kind, total: linked.length, ready, failed })
    } else if (job.kind === 'refine') {
      const done = job.calls.some((c) => c.index === REFINE_CALL.edit && c.state === 'done')
      out.push({ jobId: job.id, kind: job.kind, total: 1, ready: done ? 1 : 0, failed: 0 })
    } else {
      const done = job.calls.filter((c) => c.state === 'done').length
      out.push({ jobId: job.id, kind: job.kind, total: Math.max(1, job.calls.length), ready: done, failed: 0 })
    }
  }
  return out
}

/** Returns an arrival progress percentage (10..95) while a take's job call is actively running, or null. */
export function takeArrivalPercent(ai: BoardAi | null, takeId: string): number | null {
  if (!ai) return null
  const take = ai.takes.find((t) => t.takeId === takeId)
  if (!take || take.state !== 'waiting') return null
  const job = ai.jobs.find((j) => j.id === take.jobId)
  if (!job) return null
  const call = job.calls.find((c) => c.index === take.callIndex)
  if (!call) return job.state === 'running' ? 24 : null
  if (call.state === 'done') return 95
  if (call.state === 'running') return 58
  return null
}

export interface BoardAiPoller {
  kick(): void
  destroy(): void
}

/**
 * Starts polling `fetchBoardAi` while AI jobs are active (1.5s fast poll; stops idle polling
 * once everything is settled until `kick()` is called). Calls `markWritten` once per finished
 * call and invokes `onUpdate` with every fresh `BoardAi` payload.
 */
export function startBoardAiPoller({
  fetchBoardAi,
  markWritten,
  onUpdate,
  onWritten,
  fastMs = 1_500,
}: {
  fetchBoardAi: () => Promise<BoardAi>
  markWritten: (task: WrittenTask) => Promise<void>
  onUpdate: (ai: BoardAi) => void
  onWritten?: () => void
  fastMs?: number
}): BoardAiPoller {
  let destroyed = false
  let timer: ReturnType<typeof setTimeout> | null = null
  let polling = false
  let wantSoon = false
  const sentWritten = new Set<string>()

  function schedule(delayMs: number) {
    if (destroyed) return
    if (timer !== null) clearTimeout(timer)
    timer = setTimeout(() => {
      timer = null
      void tick()
    }, delayMs)
  }

  async function tick() {
    if (destroyed) return
    if (polling) {
      wantSoon = true
      return
    }
    polling = true
    wantSoon = false
    try {
      const ai = BoardAi.parse(await fetchBoardAi())
      if (destroyed) return
      onUpdate(ai)

      const tasks = pendingWrittenTasks(ai).filter((task) => {
        const key = `${task.takeId}:${task.jobId}:${task.callIndex}`
        return !sentWritten.has(key)
      })

      let wroteAny = false
      for (const task of tasks) {
        const key = `${task.takeId}:${task.jobId}:${task.callIndex}`
        sentWritten.add(key)
        try {
          await markWritten(task)
          wroteAny = true
        } catch {
          sentWritten.delete(key)
        }
      }
      if (wroteAny && !destroyed) onWritten?.()

      const stillActive =
        ai.jobs.some((job) => jobRunning(job)) || ai.takes.some((t) => t.state === 'waiting') || wroteAny

      if (stillActive) schedule(fastMs)
    } catch {
      if (!destroyed) schedule(fastMs * 2)
    } finally {
      polling = false
      if (wantSoon && !destroyed) {
        wantSoon = false
        schedule(200)
      }
    }
  }

  void tick()

  return {
    kick() {
      if (destroyed) return
      if (polling) {
        wantSoon = true
      } else {
        schedule(100)
      }
    },
    destroy() {
      destroyed = true
      if (timer !== null) {
        clearTimeout(timer)
        timer = null
      }
    },
  }
}
