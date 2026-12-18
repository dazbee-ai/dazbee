import { createHash } from 'node:crypto'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { ShapeStep, TextStep } from '@dazbee/matchers'
import type { MatchAnswer, MatchJob, PieceKind } from '@dazbee/schema'

import { type Browser, matchClient } from './match-client.ts'
import {
  type Device,
  DONE_MS,
  IDLE_MS,
  type MatcherModule,
  type MatchMessage,
  matchPool,
  type MatchReply,
  type MatchStep,
  type MatchWorker,
  poolLimit,
  WORKER_MEMORY,
} from './match-pool.ts'
import { fileBytes, type FileDeps, MATCHER_CACHE, type MatcherFile } from './matcher-files.ts'

describe('match-client', () => {
  const TEXT_TOLD: TextStep[] = ['reading', 'shortlist', 'fitting', 'finerFit']
  const SHAPE_TOLD: ShapeStep[] = ['patches', 'graphics', 'judging', 'graphics', 'judging']
  const score = (index: number) => ({ ssim: index / 10, inkMissed: 0, far: 0 })
  /** The answer the stand-in gives the piece at `index`. */
  const answerOf = (index: number): MatchAnswer => ({ kind: 'picture', why: 'looksDifferent', scores: score(index) })

  /**
   * A stand-in worker that starts at once and answers each piece through the steps of the matcher it
   * was started as, as a matcher worker does.
   */
  class FakeWorker implements MatchWorker {
    posted: MatchMessage[] = []
    matcher: 'text' | 'shape' | undefined
    terminated = false
    onmessage: Worker['onmessage'] = null
    onerror: Worker['onerror'] = null
    private readonly answering: boolean
    constructor(answering: boolean) {
      this.answering = answering
    }
    postMessage(message: MatchMessage) {
      this.posted.push(message)
      if (message.kind === 'matchStart') {
        this.matcher = message.matcher
        this.reply({ kind: 'matchReady' })
      }
      if (message.kind !== 'matchPiece' || !this.answering) return
      for (const step of this.matcher === 'shape' ? SHAPE_TOLD : TEXT_TOLD)
        this.reply({ kind: 'matchStep', id: message.id, step })
      this.reply({ kind: 'matchAnswer', id: message.id, answer: answerOf(message.index), memory: 0 })
    }
    terminate() {
      this.terminated = true
    }
    reply(data: MatchReply) {
      this.onmessage?.call(this as unknown as Worker, { data } as MessageEvent)
    }
  }

  const LAPTOP: Browser = { webAssembly: true, moduleWorkers: true, cores: 4, memoryGb: 8 }
  const fonts = { catalog: [], uploadPath: '/fonts/' }
  const rect = { x: 0, y: 0, width: 1, height: 1 }
  /** A job of three shape pieces. */
  const SHAPES = {
    picture: '',
    pieces: [
      { kind: 'shape', rect },
      { kind: 'shape', rect },
      { kind: 'shape', rect },
    ],
    kit: { colors: {}, fonts: {}, textStyles: [] },
    setting: 'hybrid',
  } as MatchJob
  /** A job of two text pieces around a shape piece. */
  const JOB = {
    picture: '',
    pieces: [
      { kind: 'text', rect, words: 'Sale' },
      { kind: 'shape', rect },
      { kind: 'text', rect, words: 'Now' },
    ],
    kit: { colors: {}, fonts: {}, textStyles: [] },
    setting: 'hybrid',
  } as MatchJob

  /** A client on a stand-in browser whose pool starts stand-in workers, and the workers it started. */
  function client(browser: Browser, answering = true) {
    const made: FakeWorker[] = []
    const makePool = vi.fn((device: Device) =>
      matchPool({
        start: () => {
          const worker = new FakeWorker(answering)
          made.push(worker)
          return worker
        },
        device,
        compile: async () => ({}) as WebAssembly.Module,
        page: { hidden: () => false, onChange: () => () => {} },
      }),
    )
    return { matcher: matchClient({ browser: () => browser, makePool }), made, makePool }
  }

  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  describe('matchClient', () => {
    it('answers a job’s text and shape pieces in order, each on a worker of its kind, telling each piece’s steps', async () => {
      const { matcher, made } = client(LAPTOP)
      const told = new Map<number, MatchStep[]>()
      const answers = matcher.match(JOB, {
        fonts,
        step: (index, step) => told.set(index, [...(told.get(index) ?? []), step]),
      })
      await vi.advanceTimersByTimeAsync(0)
      expect(await answers).toEqual([answerOf(0), answerOf(1), answerOf(2)])
      expect(told).toEqual(
        new Map<number, MatchStep[]>([
          [0, TEXT_TOLD],
          [1, SHAPE_TOLD],
          [2, TEXT_TOLD],
        ]),
      )
      expect(made.map((worker) => worker.matcher).sort()).toEqual(['shape', 'text'])
    })

    it.each([
      ['text and shape', JOB],
      ['shape', SHAPES],
    ])('ends a %s job when its signal aborts: its workers end and it is answered with the reason', async (_, job) => {
      const { matcher, made } = client(LAPTOP, false)
      const cancel = new AbortController()
      const answers = matcher.match(job, { fonts, signal: cancel.signal })
      await vi.advanceTimersByTimeAsync(0)
      expect(made.length).toBeGreaterThan(0)
      cancel.abort(new Error('cancelled'))
      await expect(answers).rejects.toThrow('cancelled')
      expect(made.every((worker) => worker.terminated)).toBe(true)
    })

    it.each([
      ['without WebAssembly', { ...LAPTOP, webAssembly: false }],
      ['without module workers', { ...LAPTOP, moduleWorkers: false }],
      ['that says it has 1 GB of memory', { ...LAPTOP, memoryGb: 1 }],
    ])('answers every piece `unsupported` in a browser %s, and starts nothing', async (_, browser) => {
      const { matcher, makePool, made } = client(browser)
      const unsupported = { kind: 'picture', why: 'unsupported' }
      expect(await matcher.match(JOB, { fonts })).toEqual([unsupported, unsupported, unsupported])
      expect(await matcher.match(SHAPES, { fonts })).toEqual([unsupported, unsupported, unsupported])
      expect(makePool).not.toHaveBeenCalled()
      expect(made).toHaveLength(0)
    })

    it('runs where the browser doesn’t say its memory', async () => {
      const { matcher } = client({ webAssembly: true, moduleWorkers: true, cores: 2 })
      const answers = matcher.match(JOB, { fonts })
      await vi.advanceTimersByTimeAsync(0)
      expect(await answers).toEqual([answerOf(0), answerOf(1), answerOf(2)])
    })
  })
})

describe('match-pool', () => {
  const TEXT: MatchAnswer = { kind: 'picture', why: 'failed' }
  /** What a fresh worker says it holds: CanvasKit's and ONNX Runtime's memories. */
  const FRESH = 186 * 2 ** 20

  /** A stand-in worker: it keeps what it is posted and answers when told. */
  class FakeWorker implements MatchWorker {
    posted: MatchMessage[] = []
    terminated = false
    onmessage: Worker['onmessage'] = null
    onerror: Worker['onerror'] = null
    postMessage(message: MatchMessage) {
      this.posted.push(message)
    }
    terminate() {
      this.terminated = true
    }
    reply(data: MatchReply) {
      this.onmessage?.call(this as unknown as Worker, { data } as MessageEvent)
    }
    crash() {
      this.onerror?.call(this as unknown as Worker, { message: 'out of memory', preventDefault() {} } as ErrorEvent)
    }
    /** The kind of matcher it was started as, once it was. */
    matcher() {
      return this.posted.flatMap((message) => (message.kind === 'matchStart' ? [message.matcher] : []))[0]
    }
    /** The pieces posted to it, by task id. */
    pieces() {
      return this.posted.flatMap((message) => (message.kind === 'matchPiece' ? [message] : []))
    }
    /** Answers its last piece with `answer`, saying it holds `memory`. */
    answerLast(answer: MatchAnswer = TEXT, memory = FRESH) {
      const piece = this.pieces().at(-1)
      if (!piece) throw new Error('no piece was posted')
      this.reply({ kind: 'matchAnswer', id: piece.id, answer, memory })
    }
  }

  const LAPTOP: Device = { cores: 4, memoryGb: 8 }
  const PHONE: Device = { cores: 4, memoryGb: 2 }
  /** A device of many cores whose budget is the most, 1.5 GB. */
  const WORKSTATION: Device = { cores: 16, memoryGb: 16 }
  const BUDGET = 1.5 * 2 ** 30
  const rect = { x: 0, y: 0, width: 1, height: 1 }
  const job = (pieces: number, kind: PieceKind = 'text') =>
    ({
      picture: '',
      pieces: Array.from({ length: pieces }, () => (kind === 'text' ? { kind, rect, words: 'A' } : { kind, rect })),
      kit: { colors: {}, fonts: {}, textStyles: [] },
      setting: 'hybrid',
    }) as MatchJob
  const fonts = { catalog: [], uploadPath: '/fonts/' }
  const range = (count: number) => Array.from({ length: count }, (_, i) => i)

  /** A pool on a stand-in device and page, its workers, the answers it gave and the compiles it asked for. */
  function pool(device: Device) {
    const made: FakeWorker[] = []
    const answers = new Map<number, MatchAnswer>()
    let hidden = false
    let shownChanged = () => {}
    const compile = vi.fn((module: MatcherModule) => Promise.resolve({ module } as unknown as WebAssembly.Module))
    const matcher = matchPool({
      start: () => {
        const worker = new FakeWorker()
        made.push(worker)
        return worker
      },
      device,
      compile,
      page: {
        hidden: () => hidden,
        onChange(listener) {
          shownChanged = listener
          return () => {}
        },
      },
    })
    /** Adds a job of `pieces` pieces of a kind; its answers are kept under `answers`, or a map of its own. */
    const add = (pieces: number, id = 0, kind: PieceKind = 'text', kept = answers) =>
      matcher.add({ id, job: job(pieces, kind), fonts }, range(pieces), {
        step: () => {},
        answer: (index, answer) => kept.set(index, answer),
      })
    /** The workers not ended. */
    const alive = () => made.filter((worker) => !worker.terminated)
    /** The modules compiled, in order. */
    const compiled = () => compile.mock.calls.map(([module]) => module)
    /** Lets the compile resolve, then the newest worker answer that it started. */
    const startNewest = async () => {
      await vi.advanceTimersByTimeAsync(0)
      made.at(-1)?.reply({ kind: 'matchReady' })
    }
    const setHidden = (value: boolean) => {
      hidden = value
      shownChanged()
    }
    return { matcher, made, answers, compile, compiled, add, alive, startNewest, setHidden }
  }

  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  describe('poolLimit', () => {
    it('leaves a core to the page and keeps within a quarter of the memory, at most 1.5 GB', () => {
      expect(poolLimit(LAPTOP, 'text')).toBe(3)
      expect(poolLimit({ cores: 16, memoryGb: 8 }, 'text')).toBe(3)
      expect(poolLimit(PHONE, 'text')).toBe(1)
    })
  })

  describe('matchPool', () => {
    it('loads nothing before the first job, and starts one worker for a one-piece job', async () => {
      const { made, compile, add, startNewest, answers, alive } = pool(LAPTOP)
      expect(made).toHaveLength(0)
      expect(compile).not.toHaveBeenCalled()
      add(1)
      await startNewest()
      expect(made).toHaveLength(1)
      expect(made[0]?.posted.map((message) => message.kind)).toEqual(['matchStart', 'matchPiece'])
      made[0]?.answerLast()
      expect(answers.get(0)).toEqual(TEXT)
      expect(alive()).toHaveLength(1)
    })

    it('runs a text job and a shape job at once within one budget, each piece on a worker of its kind, and keeps nothing once both end', async () => {
      const { add, alive, made, compiled, startNewest } = pool(WORKSTATION)
      const text = new Map<number, MatchAnswer>()
      const shapes = new Map<number, MatchAnswer>()
      add(1, 0, 'text', text)
      add(12, 1, 'shape', shapes)
      const answered = new Set<number>()
      let most = { text: 0, shape: 0 }
      for (let round = 0; round < 100 && text.size + shapes.size < 13; round++) {
        await vi.advanceTimersByTimeAsync(0)
        const held = alive().reduce((sum, worker) => sum + WORKER_MEMORY[worker.matcher() ?? 'text'].peak, 0)
        expect(held).toBeLessThanOrEqual(BUDGET)
        const count = (kind: PieceKind) => alive().filter((worker) => worker.matcher() === kind).length
        most = { text: Math.max(most.text, count('text')), shape: Math.max(most.shape, count('shape')) }
        for (const worker of alive()) {
          const piece = worker.pieces().at(-1)
          if (worker.posted.length === 1) worker.reply({ kind: 'matchReady' })
          else if (piece && !answered.has(piece.id)) {
            expect(worker.matcher()).toBe(piece.jobId === 0 ? 'text' : 'shape')
            answered.add(piece.id)
            worker.answerLast()
          }
        }
      }
      expect([text.size, shapes.size]).toEqual([1, 12])
      // The text piece was matched beside as many shape workers as the rest of the budget holds.
      expect(most.text).toBe(1)
      expect(most.shape).toBe(Math.floor((BUDGET - WORKER_MEMORY.text.peak) / WORKER_MEMORY.shape.peak))
      expect(most.shape).toBeGreaterThan(1)
      await vi.advanceTimersByTimeAsync(DONE_MS)
      expect(alive()).toHaveLength(0)
      const before = compiled().length
      add(1, 2, 'shape')
      await startNewest()
      expect(compiled().slice(before)).toEqual(['canvasKit'])
      expect(made.at(-1)?.matcher()).toBe('shape')
    })

    it('puts a crashed worker’s piece back on the queue, and the pool drops by one', async () => {
      const { made, add, startNewest, alive } = pool(LAPTOP)
      add(10)
      for (let i = 0; i < 3; i++) await startNewest()
      const crashed = made[1]
      const piece = crashed?.pieces()[0]?.index
      crashed?.crash()
      expect(crashed?.terminated).toBe(true)
      // The piece waits first; the pool is now at most 2, which it has.
      await vi.advanceTimersByTimeAsync(0)
      expect(made).toHaveLength(3)
      made[0]?.answerLast()
      expect(made[0]?.pieces().at(-1)?.index).toBe(piece)
      expect(alive()).toHaveLength(2)
    })

    it('drops a cancelled job’s pieces and ends the workers matching it', async () => {
      const { made, add, startNewest, answers, matcher, alive } = pool(LAPTOP)
      add(5)
      await startNewest()
      await startNewest()
      // Two match its pieces and a third is starting for the three waiting.
      expect(made).toHaveLength(3)
      matcher.cancel(0)
      expect(alive()).toHaveLength(0)
      await vi.advanceTimersByTimeAsync(IDLE_MS)
      expect(made).toHaveLength(3)
      expect(answers.size).toBe(0)
    })

    it('answers the pieces left `failed` and ends every worker when destroyed', async () => {
      const { made, add, startNewest, answers, matcher, alive } = pool(LAPTOP)
      add(2)
      await startNewest()
      matcher.destroy()
      expect(alive()).toHaveLength(0)
      expect([...answers.values()]).toEqual([
        { kind: 'picture', why: 'failed' },
        { kind: 'picture', why: 'failed' },
      ])
      expect(made).toHaveLength(2)
    })
  })
})

describe('matcher-files', () => {
  function cacheStorage() {
    const kept = new Map<string, Uint8Array>()
    const opened: string[] = []
    const absolute = (url: string) => new URL(url, 'https://app.example').href
    const cache = {
      async match(url: string) {
        const bytes = kept.get(absolute(url))
        return bytes ? new Response(new Uint8Array(bytes)) : undefined
      },
      async put(url: string, response: Response) {
        kept.set(absolute(url), new Uint8Array(await response.arrayBuffer()))
      },
      async keys() {
        return [...kept.keys()].map((url) => ({ url }) as Request)
      },
      async delete(request: Request) {
        return kept.delete(request.url)
      },
    }
    const caches = {
      async open(name: string) {
        opened.push(name)
        return cache as unknown as Cache
      },
    }
    return { caches, kept, opened, absolute }
  }

  const BYTES = new Uint8Array([1, 2, 3, 4])
  const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')
  const FILE: MatcherFile = { url: `/matchers/${sha256(BYTES)}.bin`, sha256: sha256(BYTES) }

  /** Deps whose fetch answers `bytes` for every address, counting its asks. */
  function deps(bytes: Uint8Array, storage = cacheStorage()): FileDeps & { fetch: ReturnType<typeof vi.fn> } {
    return {
      caches: storage.caches,
      fetch: vi.fn(async () => new Response(new Uint8Array(bytes))),
    }
  }

  describe('fileBytes', () => {
    it('fetches a file once, keeps it in Cache Storage and reads it back from there', async () => {
      const storage = cacheStorage()
      const files = deps(BYTES, storage)
      expect(await fileBytes(FILE, files)).toEqual(BYTES)
      expect(await fileBytes(FILE, files)).toEqual(BYTES)
      expect(files.fetch).toHaveBeenCalledTimes(1)
      expect(storage.opened.every((name) => name === MATCHER_CACHE)).toBe(true)
      expect(storage.kept.get(storage.absolute(FILE.url))).toEqual(BYTES)
    })

    it('keeps no file whose SHA-256 isn’t its name’s, and refuses it', async () => {
      const storage = cacheStorage()
      const files = deps(new Uint8Array([9, 9]), storage)
      await expect(fileBytes(FILE, files)).rejects.toThrow('is not the file its address names')
      expect(storage.kept.size).toBe(0)
    })

    it('refuses a file that doesn’t come, and keeps nothing', async () => {
      const storage = cacheStorage()
      const files = { caches: storage.caches, fetch: async () => new Response('', { status: 404 }) }
      await expect(fileBytes(FILE, files)).rejects.toThrow('404')
      expect(storage.kept.size).toBe(0)
    })
  })
})
