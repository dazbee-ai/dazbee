// Consolidated ad generation & editing flow tests: round, more-like-this, try-again, refine, resize, and layering.
import { createHash } from 'node:crypto'

import { eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'

import { aiBriefs, aiJobs, assets, newId } from '@dazbee/db'
import {
  CallOutput,
  type LayeringInput,
  type MadePicture,
  readImageHeader,
  type RefineInput,
  type ResizeInput,
} from '@dazbee/schema'

import { readJob } from '../jobs.ts'
import { PLANNER_PROMPT } from '../prompts/ads/layer-planner.ts'
import { READING_PROMPT } from '../prompts/ads/reading.ts'
import { REFERENCE_READER } from '../prompts/ads/reference.ts'
import { REFINE_EDITOR } from '../prompts/ads/refine-editor.ts'
import { LIKED_DRAFT, ROUND_DIRECTOR } from '../prompts/ads/round-director.ts'
import type { SellerRequest } from '../sellers/seller.ts'
import { db, memoryFiles, newSeller, pngOf } from '../test-ai.ts'
import {
  assetRow,
  chargedCalls,
  flowDeps,
  flowSeller,
  type FlowWorkspace,
  flowWorkspace,
  LAYER_PLAN,
  ledgerOf,
  PLAN,
  planOf,
  roundOf,
  runFlow,
  saveFlow,
  splitWithPieces,
} from './test-features.ts'

const isPicture = (r: SellerRequest) => r.input.kind === 'picture'
const promptOf = (r: SellerRequest) => (r.input.kind === 'picture' ? r.input.prompt : '')
const picturesOf = (r: SellerRequest | undefined) => (r && 'pictures' in r.input ? r.input.pictures : [])

describe('round, more-like-this & try-again', () => {
  it('plans, draws 4 drafts, records tagged assets, stores plan, and honours shows_product on try-again', async () => {
    const who = await flowWorkspace()
    const seller = await flowSeller(newSeller('round'))
    const productKey = `workspaces/${who.workspace}/originals/picked-product`
    const round = await roundOf(who, {
      pictures: [],
      product: { name: 'Pack', facts: ['Product: Pack'], photoKey: productKey },
    })
    await db.update(aiBriefs).set({ productPhotoKey: productKey }).where(eq(aiBriefs.id, round.briefId))
    const job = await saveFlow(who, { kind: 'round', input: round })
    const files = memoryFiles()
    expect(await runFlow(job, flowDeps(seller, files))).toMatchObject({ state: 'done', error: null })

    const [planReq, ...drafts] = seller.requests
    expect(planReq?.input).toMatchObject({ kind: 'text', instructions: ROUND_DIRECTOR })
    expect(picturesOf(planReq)).toContain(productKey)
    expect(await chargedCalls(job)).toEqual([0, 1, 2, 3, 4])
    expect(await planOf(round.briefId)).toEqual(PLAN)

    const byNum = new Map(drafts.map((r) => [Number(/number (\d+)/.exec(promptOf(r))?.[1]), picturesOf(r)]))
    expect([byNum.get(1), byNum.get(4)]).toEqual([[productKey], []])

    const view = await readJob(db, who.workspace, job)
    const pictures = (view?.calls ?? []).flatMap((c): MadePicture[] =>
      c.state === 'done' && c.output.kind === 'pictures' ? c.output.pictures : [],
    )
    expect(pictures).toHaveLength(4)
    const firstPic = pictures[0]
    if (!firstPic) throw new Error('expected picture')
    const firstBytes = files.saved.get(firstPic.key) ?? new Uint8Array()
    expect(await assetRow(firstPic.assetId ?? '')).toMatchObject({
      tags: ['ai'],
      sha256: createHash('sha256').update(firstBytes).digest('hex'),
      ...readImageHeader(firstBytes),
    })

    // Try again on draft 3 (shows_product: false) vs draft 0 (true), plus cross-workspace refusal.
    const [frame0, , , frame3] = round.frames
    if (!frame0 || !frame3) throw new Error('expected frames')
    const retry0 = await saveFlow(who, {
      kind: 'try-again',
      input: {
        brandId: who.brand,
        designId: round.designId,
        briefId: round.briefId,
        draft: 0,
        frame: frame0,
      },
    })
    const retry3 = await saveFlow(who, {
      kind: 'try-again',
      input: {
        brandId: who.brand,
        designId: round.designId,
        briefId: round.briefId,
        draft: 3,
        frame: frame3,
      },
    })
    const before = seller.requests.length
    expect((await runFlow(retry0, flowDeps(seller))).state).toBe('done')
    expect((await runFlow(retry3, flowDeps(seller))).state).toBe('done')
    expect(picturesOf(seller.requests[before])).toEqual([productKey])
    expect(picturesOf(seller.requests[before + 1])).toEqual([])
    expect(await chargedCalls(retry0)).toEqual([0])

    const other = await flowWorkspace()
    await expect(
      saveFlow(other, {
        kind: 'try-again',
        input: {
          brandId: other.brand,
          designId: round.designId,
          briefId: round.briefId,
          draft: 0,
          frame: frame0,
        },
      }),
    ).rejects.toThrow()
  })

  it('handles partial draft failure, plan failure refund, gone preset refusal, and crash recovery without remaking done calls', async () => {
    const who = await flowWorkspace()
    const partial = await flowSeller(newSeller('one-fails'), (r) =>
      isPicture(r) && promptOf(r).includes('number 3') ? 'fail' : undefined,
    )
    const j1 = await saveFlow(who, { kind: 'round', input: await roundOf(who) })
    expect((await runFlow(j1, flowDeps(partial))).state).toBe('done')
    expect(await chargedCalls(j1)).toEqual([0, 1, 2, 4])

    const gone = await flowSeller(newSeller('gone'))
    const jGone = await saveFlow(who, { kind: 'round', input: await roundOf(who) })
    await db
      .update(aiJobs)
      .set({ presets: { 'round-plan': 'gone-preset', draft: 'gpt-image-medium' } })
      .where(eq(aiJobs.id, jGone))
    expect(await runFlow(jGone, flowDeps(gone))).toMatchObject({
      state: 'failed',
      error: 'the AI function round-plan has no preset gone-preset',
    })
    expect(gone.requests).toEqual([])
    expect((await ledgerOf(jGone)).reduce((s, r) => s + r.amount, 0n)).toBe(0n)

    const crash = new AbortController()
    let pics = 0
    const crashSeller = await flowSeller(newSeller('crash'), (r) => {
      if (isPicture(r) && ++pics === 3) crash.abort('taken-back')
      return undefined
    })
    const jCrash = await saveFlow(who, { kind: 'round', input: await roundOf(who) })
    const files = memoryFiles()
    await expect(runFlow(jCrash, flowDeps(crashSeller, files), crash.signal)).rejects.toBe('taken-back')
    const before = crashSeller.requests.length
    expect((await runFlow(jCrash, flowDeps(crashSeller, files))).state).toBe('done')
    expect(crashSeller.requests.slice(before).length).toBeLessThanOrEqual(2)
    expect(await chargedCalls(jCrash)).toEqual([0, 1, 2, 3, 4])
  })

  it('routes reference read and more-like-this liked draft to planner alone', async () => {
    const who = await flowWorkspace()
    const seller = await flowSeller(newSeller('ref-liked'))
    const refKey = `workspaces/${who.workspace}/originals/reference`
    const jRef = await saveFlow(who, { kind: 'round', input: await roundOf(who, { referenceKey: refKey }) })
    await runFlow(jRef, flowDeps(seller))
    const [read, plan, ...drafts] = seller.requests
    expect(read?.input).toMatchObject({ kind: 'text', instructions: REFERENCE_READER, pictures: [refKey] })
    expect(picturesOf(plan)[0]).toBe(refKey)
    expect(drafts.flatMap(picturesOf)).not.toContain(refKey)

    const likedKey = `workspaces/${who.workspace}/originals/liked`
    const seller2 = await flowSeller(newSeller('liked'))
    const jLiked = await saveFlow(who, { kind: 'more-like-this', input: { ...(await roundOf(who)), likedKey } })
    expect((await runFlow(jLiked, flowDeps(seller2))).state).toBe('done')
    expect(seller2.requests[0]?.input.kind === 'text' && seller2.requests[0].input.prompt).toContain(LIKED_DRAFT)
    expect(seller2.requests.slice(1).flatMap(picturesOf)).not.toContain(likedKey)
  })
})

describe('refine & resize', () => {
  it('plans refine with marked copy, edits clean ad, handles unmarked ad, and refunds on plan failure', async () => {
    const who = await flowWorkspace()
    const files = memoryFiles()
    const round = await roundOf(who)
    const pictureKey = await files.save(await pngOf(64, 64, [255, 255, 255, 255]), 'image/png')
    const marksKey = await files.save(await pngOf(64, 64, [0, 90, 255, 255], { quarter: true }), 'image/png')
    const base: RefineInput = {
      brandId: who.brand,
      designId: round.designId,
      briefId: round.briefId,
      frame: { frameId: newId(), pictureLayerId: newId() },
      pictureKey,
      marksKey,
      message: 'Make 1 bigger',
      size: { width: 1080, height: 1080 },
    }

    const s1 = await flowSeller(newSeller('refine'))
    const j1 = await saveFlow(who, { kind: 'refine', input: base })
    expect((await runFlow(j1, flowDeps(s1, files))).state).toBe('done')
    expect(s1.requests[0]?.input).toMatchObject({ kind: 'text', instructions: REFINE_EDITOR })
    expect(picturesOf(s1.requests[0])).toHaveLength(2)
    expect(s1.requests[1]?.input).toEqual({
      kind: 'picture',
      prompt: 'Make the price bigger.',
      pictures: [pictureKey],
      width: 1024,
      height: 1024,
    })
    expect(await chargedCalls(j1)).toEqual([0, 1])

    const s2 = await flowSeller(newSeller('refine-fail'), (r) => (r.input.kind === 'text' ? 'fail' : undefined))
    const j2 = await saveFlow(who, { kind: 'refine', input: { ...base, marksKey: undefined } })
    expect((await runFlow(j2, flowDeps(s2, files))).state).toBe('failed')
    expect(picturesOf(s2.requests[0])).toEqual([pictureKey])
    expect(await chargedCalls(j2)).toEqual([])
  })

  it('resizes across target sizes and charges only succeeded sizes on partial failure', async () => {
    const who = await flowWorkspace()
    const round = await roundOf(who)
    const sized = (width: number, height: number) => ({ frameId: newId(), pictureLayerId: newId(), width, height })
    const input: ResizeInput = {
      brandId: who.brand,
      designId: round.designId,
      briefId: round.briefId,
      sectionId: newId(),
      pictureKey: `workspaces/${who.workspace}/originals/draft`,
      sizes: [sized(1080, 1080), sized(1080, 1350)],
    }

    const s1 = await flowSeller(newSeller('resize'))
    const j1 = await saveFlow(who, { kind: 'resize', input })
    expect((await runFlow(j1, flowDeps(s1))).state).toBe('done')
    expect(s1.requests.map((r) => (r.input.kind === 'picture' ? r.input.prompt : '')).sort()).toEqual([
      'The same ad, re-laid out as a portrait 4:5 image.',
      'The same ad, re-laid out as a square image.',
    ])
    expect(await chargedCalls(j1)).toEqual([0, 1])

    const s2 = await flowSeller(newSeller('resize-partial'), (r) =>
      r.input.kind === 'picture' && r.input.prompt.includes('portrait') ? 'fail' : undefined,
    )
    const j2 = await saveFlow(who, { kind: 'resize', input })
    expect((await runFlow(j2, flowDeps(s2))).state).toBe('done')
    expect(await chargedCalls(j2)).toEqual([0])
  })
})

describe('layering', () => {
  const plans = (r: SellerRequest, name?: string) =>
    r.input.kind === 'text' &&
    r.input.instructions.startsWith(PLANNER_PROMPT) &&
    (name === undefined || (r.input.pictures?.[0]?.endsWith(`/${name}`) ?? false))

  async function layeringOf(who: FlowWorkspace, frames = ['square', 'story']): Promise<LayeringInput> {
    const round = await roundOf(who)
    return {
      brandId: who.brand,
      designId: round.designId,
      briefId: round.briefId,
      frames: frames.map((name) => ({ frameId: newId(), pictureKey: `workspaces/${who.workspace}/originals/${name}` })),
      size: 1024,
    }
  }

  it('plans, splits with planned parts, reads text, and stores layers + pieces tagged ai-part', async () => {
    const who = await flowWorkspace()
    const pieces = await splitWithPieces()
    const seller = await flowSeller(newSeller('layering'), (r) => (r.input.kind === 'layer-split' ? pieces : undefined))
    const job = await saveFlow(who, { kind: 'layering', input: await layeringOf(who, ['square']) })
    expect((await runFlow(job, flowDeps(seller))).state).toBe('done')

    const splitReq = seller.requests.find((r) => r.input.kind === 'layer-split')
    expect(splitReq?.input.kind === 'layer-split' && splitReq.input.parts).toHaveLength(2)
    expect(seller.requests.some((r) => r.input.kind === 'text' && r.input.instructions === READING_PROMPT)).toBe(true)
    expect(await chargedCalls(job)).toEqual([0, 1, 2])
    const splitCall = (await readJob(db, who.workspace, job))?.calls.find((c) => c.function === 'layer-split')
    const out = splitCall?.state === 'done' ? CallOutput.parse(splitCall.output) : null
    if (out?.kind !== 'layers' || !out.pieces) throw new Error('no pieces')
    expect(out.pieces.items).toHaveLength(2)
    const firstPiece = out.pieces.items[0]
    if (!firstPiece) throw new Error('no piece item')
    expect((await assetRow(firstPiece.picture.assetId ?? '')).tags).toEqual(['ai-part'])
  })

  it('skips reading when plan has no text, handles partial plan failure, and rolls back assets/charge on corrupt layer or piece', async () => {
    const who = await flowWorkspace()
    const noText = { ...LAYER_PLAN, elements: LAYER_PLAN.elements.filter((e) => e.kind !== 'text') }
    const sNoText = await flowSeller(newSeller('no-text'), (r) =>
      plans(r, 'story') ? 'fail' : plans(r) ? { kind: 'text', text: JSON.stringify(noText), json: noText } : undefined,
    )
    const j1 = await saveFlow(who, { kind: 'layering', input: await layeringOf(who) })
    expect((await runFlow(j1, flowDeps(sNoText))).state).toBe('done')
    expect(await chargedCalls(j1)).toEqual([0, 1])

    const who2 = await flowWorkspace()
    const badPieces = await splitWithPieces()
    const firstBad = badPieces.pieces?.items[0]
    if (!badPieces.pieces || !firstBad) throw new Error('expected pieces')
    const bad = {
      ...badPieces,
      pieces: { ...badPieces.pieces, items: [{ ...firstBad, bytes: new Uint8Array(8) }] },
    }
    const sBad = await flowSeller(newSeller('bad-piece'), (r) => (r.input.kind === 'layer-split' ? bad : undefined))
    const j2 = await saveFlow(who2, { kind: 'layering', input: await layeringOf(who2, ['square']) })
    await runFlow(j2, flowDeps(sBad))
    expect(await chargedCalls(j2)).toEqual([0, 2])
    expect(await db.select().from(assets).where(eq(assets.brandId, who2.brand))).toEqual([])

    const sFail = await flowSeller(newSeller('plan-fail'), (r) => (r.input.kind === 'text' ? 'fail' : undefined))
    const j3 = await saveFlow(who2, { kind: 'layering', input: await layeringOf(who2, ['square']) })
    expect((await runFlow(j3, flowDeps(sFail))).state).toBe('failed')
    expect(await chargedCalls(j3)).toEqual([])
  })
})
