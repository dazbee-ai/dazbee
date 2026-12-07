// The poll behind the note that names a design once a job the person started on it ends: the person's own jobs
// read every 10 s while one runs on a design, and not at all once none does, until the poll is woken again, as
// when a job starts in this tab or the tab comes back into view. A job on no design, such as Make an image's, gets
// no note: its picture shows in Assets.
import type { MyAiJob } from '@dazbee/schema'

/** What a note says of a job that ended. */
export type NoteKind = 'ready' | 'some' | 'none' | 'layers'

/** A note for a job that ended on a design or a board. */
export interface AiNoteView {
  jobId: string
  kind: NoteKind
  /** The job's feature, which names what was made: drafts, sizes or a change. */
  feature: MyAiJob['kind']
  workspaceId: string
  brandId: string
  designId: string | null
  designName: string
  boardId?: string | undefined
  boardName?: string | undefined
}

/** What the poll needs from its page: the read, a timer, and where its notes go. */
export interface JobPollDeps {
  read: () => Promise<readonly MyAiJob[]>
  /** Runs `run` after `ms`; the answer cancels it. */
  after: (ms: number, run: () => void) => () => void
  onNotes: (notes: AiNoteView[]) => void
  /** The jobs on a design that ran at the tab's last read, kept across a reload. */
  running?: readonly string[]
  /** Keeps the jobs on a design that ran at this read, for `running` after a reload. */
  onRunning?: (ids: readonly string[]) => void
  /** Called with the jobs on a design this read found running that the last didn't, such as a round started elsewhere. */
  onStarted?: (ids: readonly string[]) => void
}

/** How often the person's jobs are read while one runs: 10 s. */
export const POLL_MS = 10_000

/** The window event a tab sends when it starts a job, which wakes the poll. */
export const JOB_STARTED = 'dazbee:ai-job-started'

/** The channel on which a tab tells the person's other tabs that a job started, which wakes their polls. */
export const JOBS_CHANNEL = 'dazbee-ai-jobs'

/** How many reads in a row may fail before the poll rests until the next wake. */
const FAILED_READS = 3

/**
 * The person's jobs, read now and every `POLL_MS` while one runs on a design; once none does, the poll rests until
 * `wake`. The jobs that ran at the last read before a reload are given back as `running`, so one that ended while
 * the page loaded still gets its note. A read that fails is tried again at the next turn, up to three in a row, so a wake that meets a moment
 * offline still finds the job it was for. `stop` ends it.
 */
export function pollJobs(deps: JobPollDeps) {
  /** The jobs on a design that ran at the last read. */
  let running = new Set<string>(deps.running ?? [])
  let reading = false
  /** Whether a wake came during a read, which may have been sent before the job it is for was saved. */
  let again = false
  let failed = 0
  let stopped = false
  let cancel: (() => void) | null = null

  async function check() {
    if (stopped) return
    if (reading) {
      again = true
      return
    }
    again = false
    cancel?.()
    cancel = null
    reading = true
    let next: boolean
    try {
      const jobs = await deps.read()
      if (stopped) return
      failed = 0
      const notes = notesOf(running, jobs)
      const before = running
      running = new Set(jobs.filter(runsOnCanvas).map((job) => job.id))
      deps.onRunning?.([...running])
      const started = [...running].filter((id) => !before.has(id))
      if (started.length > 0) deps.onStarted?.(started)
      if (notes.length > 0) deps.onNotes(notes)
      next = running.size > 0
    } catch {
      // Offline or signed out: tried again at the next turn.
      failed += 1
      next = failed < FAILED_READS
    } finally {
      reading = false
    }
    if (again) void check()
    else if (next && !stopped) cancel = deps.after(POLL_MS, () => void check())
  }

  void check()
  return {
    /** Reads now, as when a job started or the tab came back. */
    wake: () => {
      failed = 0
      void check()
    },
    /** Whether a next read is due. */
    polling: () => cancel !== null,
    stop: () => {
      stopped = true
      cancel?.()
      cancel = null
    },
  }
}

/**
 * What the note for `job`, ended, says: for layering, that the layers are almost done, a tab finishing them; for
 * the rest, ready, some that didn't come out, or none; null for a cancelled job.
 */
export function noteKindOf(job: MyAiJob): NoteKind | null {
  if (job.state === 'cancelled') return null
  if (job.kind === 'layering') return job.state === 'done' ? 'layers' : 'none'
  if (job.made === 0) return 'none'
  return job.failed > 0 ? 'some' : 'ready'
}

/** The notes for the jobs on a design or board that ran at the last read, `running`, and have ended in `now`. */
export function notesOf(running: ReadonlySet<string>, now: readonly MyAiJob[]): AiNoteView[] {
  return now.flatMap((job): AiNoteView[] => {
    if (!running.has(job.id) || job.endedAt === null) return []
    if (!job.designId && !job.boardId) return []
    const kind = noteKindOf(job)
    if (!kind) return []
    if (job.designId) {
      return [
        {
          jobId: job.id,
          kind,
          feature: job.kind,
          workspaceId: job.workspaceId,
          brandId: job.brandId,
          designId: job.designId,
          designName: job.designName ?? '',
        },
      ]
    }
    return [
      {
        jobId: job.id,
        kind,
        feature: job.kind,
        workspaceId: job.workspaceId,
        brandId: job.brandId,
        designId: null,
        designName: job.boardName ?? '',
        boardId: job.boardId ?? undefined,
        boardName: job.boardName ?? '',
      },
    ]
  })
}

/** Tells this tab's poll, and the person's other tabs', that a job started. */
export function aiJobStarted() {
  if (typeof window === 'undefined') return
  window.dispatchEvent(new Event(JOB_STARTED))
  if (typeof BroadcastChannel === 'undefined') return
  const channel = new BroadcastChannel(JOBS_CHANNEL)
  channel.postMessage('started')
  channel.close()
}

/** Whether `job` is on a design or board and hasn't ended. */
function runsOnCanvas(job: MyAiJob): boolean {
  return (job.designId !== null || Boolean(job.boardId)) && job.endedAt === null
}
