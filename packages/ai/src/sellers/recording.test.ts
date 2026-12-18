// Consolidated tests for AI recording/replaying sellers and env seller configuration (in-use).
import { mkdtemp, readdir, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

import { eq } from 'drizzle-orm'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { aiCalls, newId } from '@dazbee/db'
import type { CallInput, LayeringInput } from '@dazbee/schema'

import {
  chargedCalls,
  flowDeps,
  flowSeller,
  type FlowWorkspace,
  flowWorkspace,
  ledgerOf,
  PLAN,
  planOf,
  roundOf,
  runFlow,
  saveFlow,
  splitWithPieces,
} from '../features/test-features.ts'
import { db, memoryFiles, newSeller } from '../test-ai.ts'
import { aiRecordingOf, reportsOf, useSellersOf } from './in-use.ts'
import { recordingSeller, replaySellers } from './recording.ts'
import { type SellerAdapter, sellerAdapter, SellerError, type SellerRequest, useSeller } from './seller.ts'
import { testSeller } from './test-sellers.ts'

const READ: CallInput = { kind: 'text', instructions: 'Read the ad.', prompt: 'The ad.', pictures: [] }
const newRecording = () => mkdtemp(join(tmpdir(), 'dazbee-recording-'))

function requestOf(under: string, index: number, job = 'job-1', signal = new AbortController().signal): SellerRequest {
  const [fn = '', preset = ''] = under.split('/')
  return {
    call: { job, function: fn, preset, index },
    model: 'gpt-6-luna',
    input: READ,
    options: {},
    signal,
    readPicture: async () => new Uint8Array(),
    references: async () => [],
    keepRequestId: async () => undefined,
  }
}

async function textOf(seller: SellerAdapter, request: SellerRequest): Promise<string> {
  const { output } = await seller.call(request)
  return output.kind === 'text' ? output.text : output.kind
}

async function recordedIn(dir: string, step: string) {
  const folders = (await readdir(join(dir, step))).sort()
  return Promise.all(
    folders.map(async (folder) => ({
      folder,
      files: (await readdir(join(dir, step, folder))).sort(),
      call: JSON.parse(await readFile(join(dir, step, folder, 'call.json'), 'utf8')),
    })),
  )
}

afterEach(() => vi.unstubAllGlobals())

describe('in-use (useSellersOf, aiRecordingOf, reportsOf)', () => {
  it('enforces production/env guards, supports AI_REPLAY_ONLY, and disables reports when replaying', async () => {
    const dir = await newRecording()
    expect(useSellersOf({ AI_REPLAY_DIR: dir, OPENAI_API_KEY: 'k' })).toContain('openai')
    expect(
      useSellersOf({ AI_REPLAY_DIR: dir, AI_REPLAY_ONLY: 'scrapecreators, firecrawl', OPENAI_API_KEY: 'k' }),
    ).toEqual(['scrapecreators', 'firecrawl', 'openai'])
    await expect(sellerAdapter('scrapecreators')?.call(requestOf('posts/api', 0))).rejects.toMatchObject({
      code: 'not_recorded',
    })

    expect(aiRecordingOf({})).toBeNull()
    expect(aiRecordingOf({ AI_RECORD_DIR: 'rec' })).toEqual({ mode: 'record', dir: resolve('rec') })
    expect(aiRecordingOf({ AI_REPLAY_DIR: 'rec', AI_REPLAY_SPEED: '2.5' })).toMatchObject({
      mode: 'replay',
      speed: 2.5,
    })
    expect(() => aiRecordingOf({ AI_RECORD_DIR: 'rec', NODE_ENV: 'production' })).toThrow(/never set in production/)
    expect(() => aiRecordingOf({ AI_RECORD_DIR: 'a', AI_REPLAY_DIR: 'b' })).toThrow(/not set together/)
    expect(() => aiRecordingOf({ AI_REPLAY_ONLY: 'firecrawl' })).toThrow(/only with AI_REPLAY_DIR/)
    expect(() => aiRecordingOf({ AI_REPLAY_DIR: 'r', AI_REPLAY_ONLY: 'shopify' })).toThrow(/names no seller/)
    expect(() => aiRecordingOf({ AI_REPLAY_DIR: 'r', AI_REPLAY_SPEED: '0' })).toThrow(/above 0/)

    expect(reportsOf({ AI_REPLAY_DIR: 'rec', OPENAI_ADMIN_API_KEY: 'k' }).size).toBe(0)
    expect(reportsOf({ OPENAI_ADMIN_API_KEY: 'k' }).has('openai')).toBe(true)
  })
})

describe('recordingSeller & replaySellers', () => {
  it('records a round and replays it offline at zero cost with no network calls', async () => {
    const dir = await newRecording()
    const seller = await flowSeller(newSeller('recorded'))
    useSeller(recordingSeller(seller, dir))
    const who = await flowWorkspace()
    const recorded = await saveFlow(who, { kind: 'round', input: await roundOf(who) })
    expect(await runFlow(recorded, flowDeps(seller))).toMatchObject({ state: 'done' })
    expect(await chargedCalls(recorded)).toEqual([0, 1, 2, 3, 4])

    const [replay] = replaySellers([seller.seller], dir, 1000)
    if (!replay) throw new Error('no replay')
    useSeller(replay)
    const fetch = vi.fn(() => Promise.reject(new Error('no network in a replay')))
    vi.stubGlobal('fetch', fetch)
    const other = await flowWorkspace()
    const round = await roundOf(other, { words: 'Tea for two', size: { width: 1080, height: 1920 } })
    const job = await saveFlow(other, { kind: 'round', input: round })
    expect(await runFlow(job, flowDeps(seller, memoryFiles()))).toMatchObject({ state: 'done', error: null })
    expect(fetch).not.toHaveBeenCalled()
    expect(await planOf(round.briefId)).toEqual(PLAN)
    const rows = await db.select().from(aiCalls).where(eq(aiCalls.jobId, job))
    expect(
      rows.every((r) => r.realCost === 0n && r.chargeCost === 0n && r.sellerRequestId?.startsWith('replayed:')),
    ).toBe(true)
    expect((await ledgerOf(job)).filter((e) => e.kind === 'charge')).toEqual([])
  })

  it('records and replays layering layers + pieces at zero cost and survives write errors', async () => {
    const dir = await newRecording()
    const answer = await splitWithPieces()
    const seller = await flowSeller(newSeller('pieces'), (r) => (r.input.kind === 'layer-split' ? answer : undefined))
    useSeller(recordingSeller(seller, dir))
    const who: FlowWorkspace = await flowWorkspace()
    const round = await roundOf(who)
    const input: LayeringInput = {
      brandId: who.brand,
      designId: round.designId,
      briefId: round.briefId,
      frames: [{ frameId: newId(), pictureKey: `workspaces/${who.workspace}/originals/square` }],
      size: 1024,
    }
    expect(await runFlow(await saveFlow(who, { kind: 'layering', input }), flowDeps(seller))).toMatchObject({
      state: 'done',
    })
    const [split] = await recordedIn(dir, 'layer-split/ming')
    expect(split?.files).toEqual(['call.json', 'layer-0.png', 'layer-1.png', 'piece-0.png', 'piece-1.png'])

    const [replay] = replaySellers([seller.seller], dir, 1000)
    if (!replay) throw new Error('no replay')
    expect((await replay.call(requestOf('layer-split/ming', 1))).output).toEqual(answer)

    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    expect(await textOf(recordingSeller(testSeller('rec'), '\0 bad'), requestOf('reading/luna', 0))).toBe('test answer')
    expect(errorSpy).toHaveBeenCalled()
    errorSpy.mockRestore()
  })

  it('matches recordings by function/preset/index/job, rejects unrecorded presets, and honours replay speed & abort', async () => {
    const dir = await newRecording()
    const rec = recordingSeller(
      testSeller('rec', [{ answer: { kind: 'text', text: 'one' } }, { answer: { kind: 'text', text: 'two' } }], {
        afterMs: 60,
      }),
      dir,
    )
    await rec.call(requestOf('reading/luna', 1, 'job-a'))
    await rec.call(requestOf('reading/luna', 2, 'job-b'))
    const [replay] = replaySellers(['replay'], dir, 1000)
    if (!replay) throw new Error('no replay')
    expect(await textOf(replay, requestOf('reading/luna', 2, 'other'))).toBe('two')
    expect([
      await textOf(replay, requestOf('reading/luna', 7)),
      await textOf(replay, requestOf('reading/luna', 7)),
    ]).toEqual(['one', 'two'])
    await expect(replay.call(requestOf('reading/other', 1))).rejects.toBeInstanceOf(SellerError)

    const [slowReplay] = replaySellers(['replay'], dir, 2)
    if (!slowReplay) throw new Error('no slow replay')
    const abort = new AbortController()
    const call = slowReplay.call(requestOf('reading/luna', 1, 'job-1', abort.signal))
    setTimeout(() => abort.abort(new Error('cancelled')), 5)
    await expect(call).rejects.toMatchObject({ name: 'AbortError' })
  })
})
