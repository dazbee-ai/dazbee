// A fake of the API's AI flow for the arrivals' tests, shared by every tab of a test as the API is: rounds, more
// like this, other sizes, refines, layering and try again it starts or refuses, with their briefs and refines; a layering job's
// split layers, its split pieces, its one plan or a plan per frame, the tab that asked for it, its finish's lease,
// which only that tab holds before the job is done, and the versions kept before a swap; the pictures their drafts
// make and the drafts that fail; the frames' states as the API reads them; and the calls marked written, as
// `markWritten` marks them.
import {
  AI_CALL_FAILURES,
  type AiBriefView,
  type AiFrameTarget,
  type AiFrameView,
  type AiFrameWritten,
  type AiJobRefusal,
  type AiJobView,
  type AiMode,
  type AiRefineLink,
  type AiSize,
  type AiSizeTarget,
  type DesignAi,
  LAYERING_CALL,
  type MadePieces,
  REFINE_CALL,
  type StartAiJob,
} from '@dazbee/schema'

import type { AiStart, EditorAi } from './arrivals.ts'

export interface SeedRound {
  sectionId: string
  frames: AiFrameTarget[]
  words: string
  pictures: string[]
  size: AiSize
  mode: AiMode
}

export interface SeedResize {
  frameId: string
  sizes: AiSizeTarget[]
}

export interface SeedRefine {
  frameId: string
  pictureLayerId: string
}

export interface FakeAi extends EditorAi {
  /** The layering jobs started, in order. */
  readonly started: StartAiJob[]
  /** Seeds a round job and its four waiting AI frames in the fake API; gives its job id or refusal. */
  seedRound(job: SeedRound): Promise<AiStart>
  /** Seeds a resize job and its waiting size frames in the fake API; gives its job id or refusal. */
  seedResize(job: SeedResize): Promise<AiStart>
  /** Seeds a refine job already running on a frame; gives its job id. */
  seedRefine(job: SeedRefine): Promise<AiStart>
  /** The calls marked written, in order, each once it is marked. */
  readonly marks: (AiFrameWritten & { frameId: string })[]
  /** How many times the frames were read. */
  reads(): number
  /** Refuses the next job started, with why. */
  refuseNext(refusal: AiJobRefusal): void
  /** Draft `n` of job `job` fails. */
  fail(job: string, n: number): void
  /** Draft `n` of job `job` makes its picture, asset `assetId`. */
  make(job: string, n: number, assetId: string): void
  /** Call `index` of job `job` makes its picture, asset `assetId`. */
  makeCall(job: string, index: number, assetId: string): void
  /** The frame waits again, for the one call of a new job, as a try-again's; gives the job's id. */
  again(frameId: string): string
  /** The next mark of a call written fails, as with the network down, and marks nothing. */
  failNextMark(): void
  /** The read of the design's AI frames gives what the API holds now. */
  design(): DesignAi
  /**
   * Layering job `job` ends with its plan and frame `n`'s split layers made: each split file's PNG bytes. With
   * `more.pieces` the split cut those split pieces too, with `more.ownPlan` the plan is frame `n`'s own, the job
   * having a plan per frame, and with `more.reading` the frame's reading was made too.
   */
  split(
    job: string,
    n: number,
    files: readonly Uint8Array[],
    plan?: unknown,
    more?: { pieces?: MadePieces; ownPlan?: boolean; reading?: unknown },
  ): void
  /** Every finish's lease lapses, as when the tab holding it closes. */
  lapse(): void
  /** The next end of a finish fails, as with the network down, and ends nothing. */
  failNextFinished(): void
  /** The jobs a version of the design was kept for before a swap, in order. */
  readonly versions: string[]
  /** The holders whose claims were granted, in order, and the finishes ended. */
  readonly claims: string[]
  readonly finishes: string[]
  /** The parts uploaded, in order. */
  readonly parts: Uint8Array[]
  /** The split layers read, in order: each one's number among its job's files. */
  readonly fileReads: number[]
}

/** The call of a round that makes draft `n`: the plan is call 0. */
export const draftCall = (n: number) => n + 1

const AT = '2026-11-27T10:00:00.000Z'

/** Why a failed draft of the fake failed. */
const FAILURE = AI_CALL_FAILURES[0]

export function fakeAi(): FakeAi {
  const started: StartAiJob[] = []
  const marks: (AiFrameWritten & { frameId: string })[] = []
  const frames: AiFrameView[] = []
  const jobs: AiJobView[] = []
  const briefs: AiBriefView[] = []
  const refines: AiRefineLink[] = []
  const files = new Map<string, Map<number, Uint8Array[]>>()
  const claims: string[] = []
  const finishes: string[] = []
  const parts: Uint8Array[] = []
  const fileReads: number[] = []
  const versions: string[] = []
  /** Each job's finish's holder, by job. */
  const leases = new Map<string, string>()
  let finishedFails = false
  let reads = 0
  let refusal: AiJobRefusal | null = null
  let markFails = false

  const design = (): DesignAi => structuredClone({ frames, jobs, briefs, refines })

  function nextJobId() {
    return `job${jobs.length + 1}`
  }

  function start(job: StartAiJob): Promise<AiStart> {
    if (refusal) {
      const refused = refusal
      refusal = null
      return Promise.resolve({ ok: false, refusal: refused, message: `refused: ${refused}` })
    }
    started.push(job)
    return Promise.resolve({ ok: true, job: layeringJob(job) })
  }

  function seedRound(job: SeedRound): Promise<AiStart> {
    if (refusal) {
      const refused = refusal
      refusal = null
      return Promise.resolve({ ok: false, refusal: refused, message: `refused: ${refused}` })
    }
    const id = nextJobId()
    const briefId = `brief${briefs.length + 1}`
    briefs.push({
      id: briefId,
      sectionId: job.sectionId,
      title: job.words.trim(),
      words: job.words,
      pictureAssetIds: job.pictures,
      referenceAssetId: null,
      size: job.size,
      mode: job.mode,
      planned: true,
      createdAt: AT,
    })
    jobs.push({
      id,
      kind: 'round',
      state: 'running',
      output: null,
      calls: [
        { index: 0, function: 'round-plan', state: 'done', output: { kind: 'text', text: '{}' } },
        ...job.frames.map((_, n) => ({ index: draftCall(n), function: 'draft', state: 'running' as const })),
      ],
      error: null,
      createdAt: AT,
      endedAt: null,
    })
    job.frames.forEach(({ frameId }, n) =>
      frames.push({
        frameId,
        briefId,
        jobId: id,
        callIndex: draftCall(n),
        kind: 'draft',
        state: 'waiting',
        assetId: null,
        updatedAt: AT,
      }),
    )
    return Promise.resolve({ ok: true, job: id })
  }

  function seedResize(job: SeedResize): Promise<AiStart> {
    if (refusal) {
      const refused = refusal
      refusal = null
      return Promise.resolve({ ok: false, refusal: refused, message: `refused: ${refused}` })
    }
    return Promise.resolve({ ok: true, job: resizeJob(job) })
  }

  function seedRefine(job: SeedRefine): Promise<AiStart> {
    if (refusal) {
      const refused = refusal
      refusal = null
      return Promise.resolve({ ok: false, refusal: refused, message: `refused: ${refused}` })
    }
    return Promise.resolve({ ok: true, job: refineJob(job) })
  }

  function makeCall(jobId: string, index: number, assetId: string) {
    const job = jobs.find((j) => j.id === jobId)
    const at = job?.calls.findIndex((c) => c.index === index) ?? -1
    if (!job || at < 0) throw new Error(`no call ${index} of ${jobId}`)
    job.calls[at] = {
      index,
      function: 'draft',
      state: 'done',
      output: { kind: 'pictures', pictures: [{ key: `originals/${assetId}`, width: 1080, height: 1080, assetId }] },
    }
  }

  function again(frameId: string): string {
    const frame = frames.find((f) => f.frameId === frameId)
    if (!frame) throw new Error(`no AI frame ${frameId}`)
    const id = `job${jobs.length + 1}`
    jobs.push({
      id,
      kind: 'try-again',
      state: 'running',
      output: null,
      calls: [{ index: 0, function: 'draft', state: 'running' }],
      error: null,
      createdAt: AT,
      endedAt: null,
    })
    Object.assign(frame, { jobId: id, callIndex: 0, state: 'waiting' })
    return id
  }

  /** Other sizes' job, a call per size running, and an AI frame of the size kind waiting for each; gives its id. */
  function resizeJob(job: SeedResize): string {
    const id = nextJobId()
    jobs.push({
      id,
      kind: 'resize',
      state: 'running',
      output: null,
      calls: job.sizes.map((_, n) => ({ index: n, function: 'resize', state: 'running' as const })),
      error: null,
      createdAt: AT,
      endedAt: null,
    })
    job.sizes.forEach(({ frameId }, n) =>
      frames.push({
        frameId,
        briefId: null,
        jobId: id,
        callIndex: n,
        kind: 'size',
        state: 'waiting',
        assetId: null,
        updatedAt: AT,
      }),
    )
    return id
  }

  /** A layering job, each call running, its frames being made editable; gives the job's id. */
  function layeringJob(job: StartAiJob): string {
    const id = nextJobId()
    jobs.push({
      id,
      kind: 'layering',
      state: 'running',
      output: null,
      calls: [
        { index: LAYERING_CALL.plan(0), function: 'layer-plan', state: 'running' },
        ...job.frames.map((_, n) => ({
          index: LAYERING_CALL.split(n),
          function: 'layer-split',
          state: 'running' as const,
        })),
      ],
      error: null,
      createdAt: AT,
      endedAt: null,
      ...(job.requester ? { requester: job.requester } : {}),
    })
    job.frames.forEach(({ frameId }, n) => {
      const frame = frames.find((f) => f.frameId === frameId)
      if (frame) Object.assign(frame, { jobId: id, callIndex: LAYERING_CALL.split(n), state: 'layering' })
    })
    return id
  }

  function split(
    jobId: string,
    n: number,
    made: readonly Uint8Array[],
    plan: unknown = null,
    { pieces, ownPlan = false, reading }: { pieces?: MadePieces; ownPlan?: boolean; reading?: unknown } = {},
  ) {
    const job = jobs.find((j) => j.id === jobId)
    if (!job) throw new Error(`no job ${jobId}`)
    const own = files.get(jobId) ?? new Map<number, Uint8Array[]>()
    files.set(jobId, own)
    own.set(n, [...made])
    const planned = LAYERING_CALL.plan(ownPlan ? n : 0)
    if (!job.calls.some((call) => call.index === planned))
      job.calls.push({ index: planned, function: 'layer-plan', state: 'running' })
    job.calls = job.calls.map((call) => {
      if (call.index === planned) return { ...call, state: 'done', output: { kind: 'text', text: '', json: plan } }
      if (call.index !== LAYERING_CALL.split(n)) return call
      const layers = made.map((_, i) => ({ key: `originals/${jobId}-${n}-${i}`, width: 512, height: 512 }))
      return {
        ...call,
        state: 'done',
        output: { kind: 'layers', layers, ...(pieces ? { pieces } : {}), gpuSeconds: 1 },
      }
    })
    if (reading !== undefined)
      job.calls.push({
        index: LAYERING_CALL.read(n),
        function: 'reading',
        state: 'done',
        output: { kind: 'text', text: '', json: reading },
      })
    // Done once every frame's split is.
    if (job.calls.every((call) => call.state === 'done')) {
      job.state = 'done'
      job.endedAt = AT
    }
  }

  /** A refine's job, its plan done and its edit running, and its refine; gives the job's id. */
  function refineJob(job: SeedRefine): string {
    const id = nextJobId()
    jobs.push({
      id,
      kind: 'refine',
      state: 'running',
      output: null,
      calls: [
        { index: REFINE_CALL.plan, function: 'refine-plan', state: 'done', output: { kind: 'text', text: '{}' } },
        { index: REFINE_CALL.edit, function: 'refine-edit', state: 'running' },
      ],
      error: null,
      createdAt: AT,
      endedAt: null,
    })
    refines.push({
      id: `refine${refines.length + 1}`,
      frameId: job.frameId,
      pictureLayerId: job.pictureLayerId,
      jobId: id,
      resultAssetId: null,
    })
    return id
  }

  function written(frameId: string, mark: AiFrameWritten): Promise<void> {
    if (markFails) {
      markFails = false
      return Promise.reject(new Error('the network is down'))
    }
    const change = refines.find(
      (r) => r.frameId === frameId && r.jobId === mark.jobId && mark.callIndex === REFINE_CALL.edit,
    )
    const edit = jobs.find((j) => j.id === mark.jobId)?.calls.find((c) => c.index === REFINE_CALL.edit)
    if (change && edit?.state === 'done' && edit.output.kind === 'pictures') {
      marks.push({ frameId, ...mark })
      change.resultAssetId = edit.output.pictures[0]?.assetId ?? null
      return Promise.resolve()
    }
    const frame = frames.find((f) => f.frameId === frameId)
    const call = jobs.find((j) => j.id === mark.jobId)?.calls.find((c) => c.index === mark.callIndex)
    if (!frame || frame.jobId !== mark.jobId || frame.callIndex !== mark.callIndex || call?.state !== 'done')
      return Promise.reject(new Error(`call ${mark.jobId}/${mark.callIndex} can't be marked on ${frameId}`))
    marks.push({ frameId, ...mark })
    if (frame.state === 'waiting' && call.output.kind === 'pictures') {
      frame.state = 'arrived'
      frame.assetId = call.output.pictures[0]?.assetId ?? null
    }
    return Promise.resolve()
  }

  return {
    layerWord: 'Layer',
    started,
    marks,
    claims,
    finishes,
    parts,
    fileReads,
    versions,
    split,
    lapse: () => leases.clear(),
    failNextFinished: () => {
      finishedFails = true
    },
    claim: (jobId, holder) => {
      const job = jobs.find((j) => j.id === jobId)
      if (job?.state !== 'done' && job?.requester !== holder) return Promise.resolve(false)
      const lease = leases.get(jobId)
      if (lease !== undefined && lease !== holder) return Promise.resolve(false)
      leases.set(jobId, holder)
      claims.push(holder)
      return Promise.resolve(true)
    },
    keepVersion: (jobId, holder) => {
      if (leases.get(jobId) !== holder) return Promise.reject(new Error('another tab holds the finish'))
      versions.push(jobId)
      return Promise.resolve()
    },
    finished: (jobId, holder) => {
      if (leases.get(jobId) !== holder) return Promise.reject(new Error('another tab holds the finish'))
      if (finishedFails) {
        finishedFails = false
        return Promise.reject(new Error('the network is down'))
      }
      leases.delete(jobId)
      finishes.push(jobId)
      for (const frame of frames) if (frame.jobId === jobId && frame.state === 'layering') frame.state = 'editable'
      return Promise.resolve()
    },
    file: (jobId, index) => {
      fileReads.push(index)
      const own = files.get(jobId)
      const all = own ? [...own.entries()].sort(([a], [b]) => a - b).flatMap(([, made]) => made) : []
      const bytes = all[index]
      return bytes ? Promise.resolve(bytes) : Promise.reject(new Error(`no file ${index} of ${jobId}`))
    },
    part: (png) => {
      parts.push(png)
      return Promise.resolve(`part${parts.length}`)
    },
    reads: () => reads,
    refuseNext: (why) => {
      refusal = why
    },
    failNextMark: () => {
      markFails = true
    },
    make: (job, n, assetId) => makeCall(job, draftCall(n), assetId),
    fail: (jobId, n) => {
      const job = jobs.find((j) => j.id === jobId)
      const at = job?.calls.findIndex((c) => c.index === draftCall(n)) ?? -1
      const call = job?.calls[at]
      const frame = frames.find((f) => f.jobId === jobId && f.callIndex === draftCall(n))
      if (!job || !call || !frame) throw new Error(`no draft ${n} of ${jobId}`)
      job.calls[at] = { index: call.index, function: call.function, state: 'failed', failure: FAILURE }
      frame.state = 'failed'
    },
    makeCall,
    again,
    design,
    read: () => {
      reads++
      return Promise.resolve(design())
    },
    seedRound,
    seedResize,
    seedRefine,
    start,
    written,
  }
}
