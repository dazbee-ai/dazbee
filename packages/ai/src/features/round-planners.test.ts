// Consolidated round planners tests (strict + free call builders & end-to-end two-planner flows) sharing one scanned kit.
import { eq } from 'drizzle-orm'
import { beforeAll, describe, expect, it } from 'vitest'

import { brandKits } from '@dazbee/db'
import { AiEstimateQuery, type FullRead, type StrictIdeaAnswer } from '@dazbee/schema'

import { forAds, lookNamed, percent, type PlannerBrief } from '../functions/planner-calls.ts'
import { freeIdeaCall, freePictureCall, shownDesigns } from '../functions/round-free.ts'
import { strictIdeaCall, strictPictureCall } from '../functions/round-strict.ts'
import { PICTURES_SENTENCE } from '../prompts/ads/draft.ts'
import { REFERENCE_READER } from '../prompts/ads/reference.ts'
import { ROUND_DIRECTOR } from '../prompts/ads/round-director.ts'
import { FREE_IDEA_PROMPT, FREE_PICTURE_PROMPT } from '../prompts/ads/round-free.ts'
import { STRICT_IDEA_PROMPT, STRICT_PICTURE_PROMPT } from '../prompts/ads/round-strict.ts'
import { FULL_READ_PROMPT } from '../prompts/brand/full-read.ts'
import type { SellerRequest } from '../sellers/seller.ts'
import { db, memoryFiles, newSeller } from '../test-ai.ts'
import { actionHold } from './estimate.ts'
import { type PlannerLooks, plannerLooks } from './planner-looks.ts'
import { PLANNER_CALL, ROUND_CALL } from './round-calls.ts'
import { runOf, scan } from './test-brand-scan.ts'
import {
  chargedCalls,
  flowDeps,
  flowSeller,
  type FlowWorkspace,
  flowWorkspace,
  ledgerOf,
  planOf,
  roundOf,
  runFlow,
  saveFlow,
} from './test-features.ts'

const PHOTO = 'workspaces/w/originals/product-photo'
const BRIEF: PlannerBrief = {
  brand: 'Rocketlane',
  words: 'Launch week for the new resource planner',
  facts: ['Name: Resource planner'],
  photo: PHOTO,
  size: { width: 1024, height: 1024 },
  projectBrief: null,
  idea: null,
  pictures: [],
  voice: '',
  reference: null,
}

const HEADLINES = ['Strict one', 'Strict two', 'Free one', 'Free two'] as const
const FREE_HEADLINES = ['Free one', 'Free two', 'Free three', 'Free four'] as const
const instructionsOf = (r: SellerRequest) => (r.input.kind === 'text' ? r.input.instructions : '')
const promptOf = (r: SellerRequest) => ('prompt' in r.input ? r.input.prompt : '')
const picturesOf = (r: SellerRequest) => ('pictures' in r.input ? r.input.pictures : [])
const askedFor = (instructions: string, prompt: string) =>
  [1, 2, 3, 4].find((count) => instructions.startsWith(forAds(prompt, count))) ?? 0

let sharedWho: FlowWorkspace
let sharedFiles: ReturnType<typeof memoryFiles>
let sharedKit: PlannerLooks
let lookNames: [string, string]
let blueprints: [string, string]
let sampleRead: FullRead

beforeAll(async () => {
  sharedWho = await flowWorkspace()
  sharedFiles = memoryFiles()
  await scan(sharedWho, 'rocketlane', {}, { files: sharedFiles })
  const kit = await plannerLooks({ ...runOf(sharedWho), files: sharedFiles }, sharedWho.brand)
  const [first, second] = kit?.looks ?? []
  const b0 = first?.layouts[0]?.pastAds[0]
  const b1 = second?.layouts[0]?.pastAds[0]
  if (!kit || !first || !second || !b0 || !b1) throw new Error('no scanned looks')
  sharedKit = kit
  lookNames = [first.name, second.name]
  blueprints = [b0, b1]
  const d0 = kit.designs.get(b0)
  if (!d0) throw new Error('missing design')
  sampleRead = d0.fullRead
})

async function plannersSeller(
  name: string,
  { freeFails = false, reference }: { freeFails?: boolean; reference?: { isAd: boolean; read: FullRead } } = {},
) {
  const ad = (n: number, words: string = HEADLINES[n] ?? '') => ({
    why: '',
    angle: `angle ${n}`,
    shows_product: n % 2 === 0,
    texts: [{ role: 'headline', words }],
  })
  const json = (value: unknown) => ({ kind: 'text' as const, text: JSON.stringify(value), json: value })
  return flowSeller(newSeller(name), (request) => {
    const instructions = instructionsOf(request)
    if (reference && instructions === REFERENCE_READER)
      return json({ why: '', is_ad: reference.isAd, kind: 'photographic' })
    if (reference && instructions === FULL_READ_PROMPT) return json({ items: [{ n: 1, ...reference.read }] })
    if (askedFor(instructions, STRICT_IDEA_PROMPT)) {
      return json({
        idea: 'One view of every week',
        ads: [0, 1].map((n) => ({ ...ad(n), style: lookNames[n], kind: 'a kind', blueprint: blueprints[n] })),
      })
    }
    const free = askedFor(instructions, FREE_IDEA_PROMPT)
    if (free) {
      if (freeFails) return 'fail'
      const ads = Array.from({ length: free }, (_, k) => ({
        ...ad(k, (free === 4 ? FREE_HEADLINES : HEADLINES.slice(2))[k]),
        style: lookNames[k % lookNames.length],
        direction: `direction ${k}`,
      }))
      return json({ idea: 'One view of every week', ads })
    }
    if (instructions === STRICT_PICTURE_PROMPT || instructions === FREE_PICTURE_PROMPT) {
      const headline = [...HEADLINES, ...FREE_HEADLINES].find((w) => promptOf(request).includes(`"${w}"`))
      return json({ prompt: `The paragraph of ${headline}.` })
    }
    return undefined
  })
}

describe('strict & free planner call builders', () => {
  it('builds strict idea & picture calls preserving JSON key order, counts, and fallback blueprint', () => {
    const idea = strictIdeaCall(sharedKit, BRIEF, 'Plan {n} ad{s}. {N} in all.', 2)
    if (idea.kind !== 'text') throw new Error('expected text')
    expect(idea.instructions).toBe('Plan two ads. Two in all.')
    expect(idea.prompt).toContain('Brand core:\n{\n "one_line": ')
    const firstLook = sharedKit.looks[0]
    const look = sharedKit.looks[1]
    const design = sharedKit.designs.get(blueprints[1])
    if (!firstLook || !look || !design) throw new Error('expected looks and design')
    expect(idea.prompt).toContain(`"share_of_its_paid_ads": "${percent(firstLook.adShare)}"`)
    expect(idea.pictures).toEqual([PHOTO, ...sharedKit.looks.map((l) => l.sheet)])

    const noPhoto = strictIdeaCall(sharedKit, { ...BRIEF, photo: null, facts: [] }, '', 1)
    expect(noPhoto.kind === 'text' && noPhoto.pictures).toEqual(sharedKit.looks.map((l) => l.sheet))
    const pic = strictPictureCall(
      sharedKit,
      { ...BRIEF, size: { width: 1080, height: 1350 } },
      {
        style: look.name,
        kind: '',
        blueprint: blueprints[1],
        why: '',
        angle: '',
        shows_product: true,
        texts: [{ role: 'headline', words: 'Plan' }],
      },
      'pic prompt',
    )
    if (pic?.kind !== 'text') throw new Error('expected text')
    expect(pic.pictures).toEqual([design.pictureKey, PHOTO])
    expect(pic.prompt).toContain('The canvas: portrait 4:5, 1080 × 1350 px.')

    const fallback = strictPictureCall(
      sharedKit,
      BRIEF,
      { style: '', kind: '', blueprint: 'made-up', why: '', angle: '', shows_product: false, texts: [] },
      '',
    )
    expect(fallback?.kind === 'text' && fallback.pictures).toEqual([sharedKit.designs.get(blueprints[0])?.pictureKey])
  })

  it('builds free idea & picture calls referencing strict ads, weighted sample designs, and unknown-style fallback', () => {
    const strict: StrictIdeaAnswer = {
      idea: 'One view',
      ads: [
        {
          style: 'X',
          kind: 'Y',
          blueprint: 'a',
          why: '',
          angle: 'calm',
          shows_product: true,
          texts: [{ role: 'headline', words: 'Plan' }],
        },
      ],
    }
    const idea = freeIdeaCall(sharedKit, BRIEF, strict, 'Make {n} ad{s}.', 3)
    if (idea.kind !== 'text') throw new Error('expected text')
    expect(idea.instructions).toMatch(/^Make three ads\.\n\nThis round already has one ad, /)
    expect(idea.pictures).toEqual([PHOTO, ...sharedKit.looks.map((l) => l.sheet)])

    const look = sharedKit.looks[0]
    if (!look) throw new Error('expected look')
    const shown = shownDesigns(sharedKit, look)
    expect(shown.length).toBe(Math.min(3, look.leads.length))
    const pic = freePictureCall(
      sharedKit,
      BRIEF,
      {
        style: look.name.toUpperCase(),
        why: '',
        angle: '',
        direction: 'Desk',
        shows_product: true,
        texts: [{ role: 'headline', words: 'Sorted' }],
      },
      'p',
    )
    expect(pic?.kind === 'text' && pic.pictures).toEqual([
      ...shown.map((id) => sharedKit.designs.get(id)?.pictureKey),
      PHOTO,
    ])
    expect(lookNamed(sharedKit, 'made-up')).toBe(sharedKit.looks[0])
  })
})

describe('round of the two planners (end-to-end)', () => {
  it('plans 2 strict + 2 free drafts, routes product photo only to shows_product drafts, and plans 4 free by default', async () => {
    const seller = await plannersSeller('two-planners')
    const photo = `workspaces/${sharedWho.workspace}/originals/picked-product`
    const round = await roundOf(sharedWho, {
      looks: true,
      strictAds: 2,
      logoKey: 'logo',
      product: { name: 'Planner', facts: ['Weeks'], photoKey: photo },
    })
    const job = await saveFlow(sharedWho, { kind: 'round', input: round })
    expect((await runFlow(job, flowDeps(seller, sharedFiles))).state).toBe('done')

    const drafts = seller.requests.filter((r) => r.input.kind === 'picture')
    const byHeadline = new Map(drafts.map((r) => [HEADLINES.find((w) => promptOf(r).includes(w)), r]))
    const strictOne = byHeadline.get('Strict one')
    if (!strictOne) throw new Error('expected Strict one')
    expect(promptOf(strictOne)).toBe(`The paragraph of Strict one.\n\n${PICTURES_SENTENCE}`)
    expect(
      HEADLINES.map((w) => {
        const match = byHeadline.get(w)
        return match ? picturesOf(match) : null
      }),
    ).toEqual([[photo], [], [photo], []])
    expect(await chargedCalls(job)).toEqual([
      ...[0, 1, 2, 3].map(ROUND_CALL.draft),
      PLANNER_CALL.strictIdea,
      PLANNER_CALL.strictPicture(0),
      PLANNER_CALL.strictPicture(1),
      PLANNER_CALL.freeIdea,
      PLANNER_CALL.freePicture(0),
      PLANNER_CALL.freePicture(1),
    ])

    const seller4 = await plannersSeller('four-free')
    const round4 = await roundOf(sharedWho, {
      looks: true,
      product: { name: 'Planner', facts: ['Weeks'], photoKey: photo },
    })
    const job4 = await saveFlow(sharedWho, { kind: 'round', input: round4 })
    expect((await runFlow(job4, flowDeps(seller4, sharedFiles))).state).toBe('done')
    expect(seller4.requests.filter((r) => askedFor(instructionsOf(r), STRICT_IDEA_PROMPT))).toEqual([])
    const hold = -((await ledgerOf(job4))[0]?.amount ?? 0n)
    expect(await actionHold(db, sharedWho.workspace, AiEstimateQuery.parse({ action: 'round' }), sharedWho.brand)).toBe(
      hold,
    )
  })

  it('fails 4-free round on free-idea failure, preserves strict drafts on partial failure, and handles reference ad & switched-off looks', async () => {
    const fail4 = await plannersSeller('four-fail', { freeFails: true })
    const jFail = await saveFlow(sharedWho, { kind: 'round', input: await roundOf(sharedWho, { looks: true }) })
    expect((await runFlow(jFail, flowDeps(fail4, sharedFiles))).state).toBe('failed')
    expect(fail4.requests.filter((r) => r.input.kind === 'picture')).toEqual([])

    const partial = await plannersSeller('partial-free-fail', { freeFails: true })
    const rPartial = await roundOf(sharedWho, { looks: true, strictAds: 2 })
    const jPartial = await saveFlow(sharedWho, { kind: 'round', input: rPartial })
    expect((await runFlow(jPartial, flowDeps(partial, sharedFiles))).state).toBe('done')
    const storedPlan = (await planOf(rPartial.briefId)) as { ads: { prompt: string }[] }
    expect(storedPlan.ads[0]?.prompt).toBe('The paragraph of Strict one.')

    const refKey = `workspaces/${sharedWho.workspace}/originals/ref-ad`
    const sRef = await plannersSeller('ref-ad', { reference: { isAd: true, read: sampleRead } })
    const jRef = await saveFlow(sharedWho, {
      kind: 'round',
      input: await roundOf(sharedWho, { looks: true, strictAds: 2, referenceKey: refKey }),
    })
    expect((await runFlow(jRef, flowDeps(sRef, sharedFiles))).state).toBe('done')
    expect(sRef.requests.some((r) => instructionsOf(r) === FULL_READ_PROMPT)).toBe(true)

    // When all looks are switched off, falls back to classic round-plan director.
    const [kitRow] = await db
      .select({ looks: brandKits.looks })
      .from(brandKits)
      .where(eq(brandKits.brandId, sharedWho.brand))
    const existingLooks = kitRow?.looks
    if (!existingLooks) throw new Error('expected looks')
    await db
      .update(brandKits)
      .set({ looks: { ...existingLooks, off: existingLooks.looks.map((l) => l.id) } })
      .where(eq(brandKits.brandId, sharedWho.brand))
    const sFallback = await flowSeller(newSeller('all-off'))
    const jFallback = await saveFlow(sharedWho, {
      kind: 'round',
      input: await roundOf(sharedWho, { looks: true, strictAds: 2 }),
    })
    expect((await runFlow(jFallback, flowDeps(sFallback, sharedFiles))).state).toBe('done')
    const firstReq = sFallback.requests[0]
    expect(firstReq && instructionsOf(firstReq)).toBe(ROUND_DIRECTOR)
  })
})
