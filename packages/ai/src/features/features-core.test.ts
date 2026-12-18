// Consolidated feature core tests: assets validation/dedupe, holds, estimates, and FEATURES declarations/execution.
import { asc, eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'

import { aiCalls, aiJobs, assets, brands, newId, workspaces } from '@dazbee/db'
import {
  AI_FEATURES,
  AI_TAG,
  type AiAssetTag,
  AiEstimateQuery,
  type AiFeature,
  type AiFeatureInput,
  BRAND_SCAN_CALL,
  PAST_AD_TAG,
  PRODUCT_TAG,
} from '@dazbee/schema'
import { pngHeader } from '@dazbee/svg/test-pictures'

import { giveGrant, layerSize } from '../ledger.ts'
import { testSeller } from '../sellers/test-sellers.ts'
import { aiSettingsOf } from '../settings.ts'
import { addFunction, addJob, db, newSeller, newWorkspace, pngOf, TEST_PRESET, TOKEN_PRICES } from '../test-ai.ts'
import { pictureAssets, PictureRefused } from './assets.ts'
import { actionHold, estimateAction, featureSeconds } from './estimate.ts'
import { FEATURES } from './features.ts'
import { featureCalls, holdOf } from './holds.ts'
import { ROUND_CALL } from './round-calls.ts'
import {
  chargedCalls,
  flowDeps,
  flowSeller,
  type FlowWorkspace,
  flowWorkspace,
  ledgerOf,
  roundOf,
  runFlow,
  saveFlow,
} from './test-features.ts'

describe('pictureAssets', () => {
  const LOGO_SVG = new TextEncoder().encode(
    '<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 80.5"><rect width="240" height="80"/></svg>',
  )

  async function brandPictures() {
    const workspace = `ws-${newId()}`
    const brand = `brand-${newId()}`
    await db.insert(workspaces).values({ id: workspace, name: 'Harbour' })
    await db.insert(brands).values({ id: brand, workspaceId: workspace, name: 'Harbour Coffee' })
    const recorder = pictureAssets({ workspace, brand, name: 'Harbour Coffee' })
    const record = (key: string, bytes: Uint8Array, tag: AiAssetTag) =>
      db.transaction((tx) => recorder.record(tx, { key, bytes }, tag))
    const listed = () =>
      db
        .select({
          id: assets.id,
          contentType: assets.contentType,
          width: assets.width,
          height: assets.height,
          tags: assets.tags,
        })
        .from(assets)
        .where(eq(assets.brandId, brand))
    return { record, listed }
  }

  it('records valid PNG/SVG, merges tags on duplicate bytes, allows header-only AI_TAG, and rejects oversized/corrupt inputs', async () => {
    const { record, listed } = await brandPictures()
    const photo = await pngOf(24, 24, [10, 20, 30, 255])
    const id = await record('shop/one.png', photo, PRODUCT_TAG)
    expect(await record('ads/one.png', photo, PAST_AD_TAG)).toBe(id)
    const logo = await record('shop/logo.svg', LOGO_SVG, PRODUCT_TAG)
    const aiBig = await record('made/big.png', pngHeader(6000, 4200), AI_TAG)
    expect(await listed()).toEqual(
      expect.arrayContaining([
        { id, contentType: 'image/png', width: 24, height: 24, tags: [PRODUCT_TAG, PAST_AD_TAG] },
        { id: logo, contentType: 'image/svg+xml', width: 240, height: 81, tags: [PRODUCT_TAG] },
        { id: aiBig, contentType: 'image/png', width: 6000, height: 4200, tags: [AI_TAG] },
      ]),
    )

    for (const bytes of [
      pngHeader(6000, 4200),
      pngHeader(20_000, 1_000),
      pngHeader(40, 40),
      new TextEncoder().encode('<html></html>'),
      new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" width="0" height="0"/>'),
    ]) {
      await expect(record('shop/bad', bytes, PRODUCT_TAG)).rejects.toThrow(PictureRefused)
    }
    await expect(record('made/logo.svg', LOGO_SVG, AI_TAG)).rejects.toThrow('is not a PNG, JPEG or WebP image')
  })
})

describe('holdOf & estimateAction', () => {
  it('computes holds with 1.25x margin from guess then measured, fixed layer-split charge, and refuses unknown/unpriced', async () => {
    const sold = () => [testSeller(newSeller('hold'))]
    const plan = await addFunction(sold(), { guess: { cost: 400_000n, seconds: 10 } })
    const draft = await addFunction(sold(), { kind: 'picture', guess: { cost: 1_000_000n, seconds: 20 } })
    const calls = [
      { fn: plan.fn, preset: TEST_PRESET },
      ...Array.from({ length: 4 }, () => ({ fn: draft.fn, preset: TEST_PRESET })),
    ]
    expect(await holdOf(db, calls)).toBe(5_500_000n)

    const ws = newWorkspace()
    const startedAt = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000)
    await db.insert(aiCalls).values({
      id: newId(),
      jobId: await addJob(ws),
      workspaceId: ws,
      callIndex: 0,
      try: 1,
      attempt: 1,
      feature: 'calls',
      function: draft.fn,
      preset: TEST_PRESET,
      kind: 'text',
      model: 'test-model',
      seller: 'openai',
      state: 'done',
      realCost: 1_200_000n,
      startedAt,
      endedAt: new Date(startedAt.getTime() + 2000),
    })
    expect(await holdOf(db, calls)).toBe(6_500_000n)

    const settings = await aiSettingsOf(db)
    const margin = (amount: bigint) => (amount * 5n + 3n) / 4n
    expect(
      await holdOf(db, [
        { fn: 'layer-split', preset: 'ming', input: { kind: 'layer-split', picture: 'x', size: 1024 } },
      ]),
    ).toBe(margin(settings.layerSplit1024))
    await expect(holdOf(db, [{ fn: 'draft', preset: 'gone-preset' }])).rejects.toThrow('has no preset gone-preset')
    const stdOnly = await addFunction(
      [{ seller: 'openai', prices: [...TOKEN_PRICES, { unit: 'cached-input-token', pricePerMillion: 100_000n }] }],
      { settings: { tier: 'fast' } },
    )
    await expect(holdOf(db, [{ fn: stdOnly.fn, preset: TEST_PRESET }])).rejects.toThrow('no seller is priced')
  })

  it('estimates allowance share, longest-path durations across concurrency batches, and reference delta', async () => {
    const wsWith = async (amount: bigint | null) => {
      const workspace = newWorkspace()
      if (amount !== null) await giveGrant(db, { workspace, amount, expiresAt: new Date(Date.now() + 86_400_000) })
      return workspace
    }
    const roundQ = AiEstimateQuery.parse({ action: 'round' })
    const hold = await actionHold(db, await wsWith(null), roundQ)
    expect(await estimateAction(db, await wsWith(hold * 25n), roundQ)).toEqual({ share: 4, seconds: 33 + 28 })
    expect((await estimateAction(db, await wsWith(hold * 1000n), roundQ)).share).toBe('under-1')
    expect((await estimateAction(db, await wsWith(null), roundQ)).share).toBeNull()

    const ws = await wsWith(null)
    const story = { width: 1080, height: 1920 }
    expect(
      (
        await estimateAction(
          db,
          ws,
          AiEstimateQuery.parse({ action: 'resize', sizes: [story, story, story, story, story] }),
        )
      ).seconds,
    ).toBe(2 * 117)
    expect(
      (await estimateAction(db, ws, AiEstimateQuery.parse({ action: 'layering', sizes: [story, story, story] })))
        .seconds,
    ).toBe(48 + 2 * 46)
    const withRef = AiEstimateQuery.parse({ action: 'round', reference: 'true' })
    expect((await actionHold(db, ws, withRef)) - hold).toBe(87_500n)
    expect((await estimateAction(db, ws, withRef)).seconds).toBe(6 + 33 + 28)
  })
})

describe('FEATURES declarations & runner invariants', () => {
  it('declares every AI feature with unique call indices', () => {
    expect(Object.keys(FEATURES).sort()).toEqual([...AI_FEATURES].sort())
    for (const feature of AI_FEATURES) {
      const calls = FEATURES[feature].stages({ count: 3, reference: true, layerSize: 1024 }).flat()
      expect(calls.length, feature).toBeGreaterThan(0)
      expect(new Set(calls.map((c) => c.index)).size, feature).toBe(calls.length)
    }
  })

  const SAMPLES: Partial<Record<AiFeature, (who: FlowWorkspace) => Promise<AiFeatureInput>>> = {
    round: async (who) => ({
      kind: 'round',
      input: await roundOf(who, { referenceKey: `workspaces/${who.workspace}/originals/reference` }),
    }),
    layering: async (who) => {
      const r = await roundOf(who)
      return {
        kind: 'layering',
        input: {
          brandId: who.brand,
          designId: r.designId,
          briefId: r.briefId,
          frames: [{ frameId: newId(), pictureKey: `workspaces/${who.workspace}/originals/sq` }],
          size: await layerSize(db, who.workspace),
        },
      }
    },
    'brand-scan': async (who) => ({
      kind: 'brand-scan',
      input: { brandId: who.brand, name: 'Harbour Coffee', website: 'https://harbour.example' },
    }),
  }

  for (const feature of ['round', 'layering', 'brand-scan'] as const) {
    it(`runs ${feature} from declaration matching hold, charges, estimate, and full refund on total failure`, async () => {
      const who = await flowWorkspace()
      const seller = await flowSeller(newSeller(feature))
      const sample = SAMPLES[feature]
      if (!sample) throw new Error(`missing sample ${feature}`)
      const flow = await sample(who)
      const job = await saveFlow(who, flow)
      const [saved] = await db.select().from(aiJobs).where(eq(aiJobs.id, job))
      const presets = saved?.presets ?? {}
      const def = FEATURES[feature]
      const shape = def.shape(flow.input)
      const declared = def.stages(shape).flat()
      expect(Object.keys(presets).sort()).toEqual([...new Set(declared.map((c) => c.fn))].sort())

      expect((await runFlow(job, flowDeps(seller))).state).toBe('done')
      const scanned = [BRAND_SCAN_CALL.site, BRAND_SCAN_CALL.core, BRAND_SCAN_CALL.shop] as number[]
      const expected = declared.filter((c) => feature !== 'brand-scan' || scanned.includes(c.index))
      const made = await db.select().from(aiCalls).where(eq(aiCalls.jobId, job)).orderBy(asc(aiCalls.callIndex))
      expect(made.map((r) => [r.callIndex, r.feature, r.function, r.state])).toEqual(
        expected.map((c) => [c.index, feature, c.fn, 'done']).sort((a, b) => Number(a[0]) - Number(b[0])),
      )

      const hold = await holdOf(db, featureCalls(feature, shape, presets))
      const ledger = await ledgerOf(job)
      expect(ledger[0]).toEqual(hold === 0n ? undefined : { kind: 'hold', amount: -hold, call: null })
      expect(await chargedCalls(job)).toEqual(expected.map((c) => c.index).sort((a, b) => a - b))
      const query = AiEstimateQuery.parse({
        action: feature,
        sizes: Array.from({ length: shape.count }, () => ({ width: 1080, height: 1080 })),
        reference: shape.reference,
      })
      expect(await actionHold(db, who.workspace, query)).toBe(hold)
      expect((await estimateAction(db, who.workspace, query)).seconds).toBe(
        await featureSeconds(db, feature, shape, presets),
      )

      const failWho = await flowWorkspace()
      const failSeller = await flowSeller(newSeller(`${feature}-fail`), () => 'fail')
      const failJob = await saveFlow(failWho, await sample(failWho))
      expect((await runFlow(failJob, flowDeps(failSeller))).state).toBe('failed')
      expect(await chargedCalls(failJob)).toEqual([])
      expect((await ledgerOf(failJob)).reduce((s, r) => s + r.amount, 0n)).toBe(0n)
    })
  }

  it('holds and runs reference read only when round has a reference ad', async () => {
    const who = await flowWorkspace()
    const seller = await flowSeller(newSeller('ref-check'))
    const jNo = await saveFlow(who, { kind: 'round', input: await roundOf(who) })
    const jYes = await saveFlow(who, {
      kind: 'round',
      input: await roundOf(who, { referenceKey: `workspaces/${who.workspace}/originals/ref` }),
    })
    expect((await runFlow(jNo, flowDeps(seller))).state).toBe('done')
    expect((await runFlow(jYes, flowDeps(seller))).state).toBe('done')
    expect((await chargedCalls(jNo)).includes(ROUND_CALL.referenceRead)).toBe(false)
    expect((await chargedCalls(jYes)).includes(ROUND_CALL.referenceRead)).toBe(true)
  })
})
