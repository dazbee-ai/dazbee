// A round of the two planners for a brand whose kit has looks, from a recorded scan of Rocketlane, with the flow
// seller, against Postgres from Docker Compose.
import { eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'

import { aiBriefs, brandKits } from '@dazbee/db'
import { AiEstimateQuery, type FullRead } from '@dazbee/schema'

import { aiFunctionDef } from '../functions/ai-function.ts'
import { forAds } from '../functions/planner-calls.ts'
import { PICTURES_SENTENCE } from '../prompts/ads/draft.ts'
import { REFERENCE_READER } from '../prompts/ads/reference.ts'
import { ROUND_DIRECTOR } from '../prompts/ads/round-director.ts'
import { FREE_IDEA_PROMPT, FREE_PICTURE_PROMPT } from '../prompts/ads/round-free.ts'
import {
  STRICT_IDEA_PROMPT,
  STRICT_IDEA_REFERENCE,
  STRICT_PICTURE_PROMPT,
  STRICT_PICTURE_REFERENCE,
} from '../prompts/ads/round-strict.ts'
import { FULL_READ_PROMPT } from '../prompts/brand/full-read.ts'
import type { SellerRequest } from '../sellers/seller.ts'
import { aiSettingsOf } from '../settings.ts'
import { db, memoryFiles, newSeller } from '../test-ai.ts'
import { actionHold } from './estimate.ts'
import { featureCalls } from './holds.ts'
import { plannerLooks } from './planner-looks.ts'
import { PLANNER_CALL, ROUND_CALL } from './round-calls.ts'
import { runOf, scan } from './test-brand-scan.ts'
import {
  chargedCalls,
  flowDeps,
  flowSeller,
  flowWorkspace,
  ledgerOf,
  PLAN,
  planOf,
  roundOf,
  runFlow,
  saveFlow,
} from './test-features.ts'

/** The instructions of a text request, or ''. */
const instructionsOf = (request: SellerRequest) => (request.input.kind === 'text' ? request.input.instructions : '')

/** The prompt of a request. */
const promptOf = (request: SellerRequest) => ('prompt' in request.input ? request.input.prompt : '')

/** The pictures a request sends. */
const picturesOf = (request: SellerRequest) => ('pictures' in request.input ? request.input.pictures : [])

/** The blueprint a strict ad built on the reference ad names. */
const REFERENCE = 'reference'

/** The headline of each planned ad: strict one and two, then free one and two. */
const HEADLINES = ['Strict one', 'Strict two', 'Free one', 'Free two'] as const

/** The headline of each ad of a round of four free ads. */
const FREE_HEADLINES = ['Free one', 'Free two', 'Free three', 'Free four'] as const

/** The idea calls' instructions for a round of two strict and two free ads. */
const STRICT_TWO = forAds(STRICT_IDEA_PROMPT, 2)
const FREE_TWO = forAds(FREE_IDEA_PROMPT, 2)

/** How many ads an idea call with `instructions` was asked for by `prompt`, or 0 for another call. */
const askedFor = (instructions: string, prompt: string) =>
  [1, 2, 3, 4].find((count) => instructions.startsWith(forAds(prompt, count))) ?? 0

/** A brand of a fresh workspace whose kit has the looks a recorded scan of Rocketlane wrote, and the scan's pictures. */
async function brandWithLooks() {
  const who = await flowWorkspace()
  const files = memoryFiles()
  await scan(who, 'rocketlane', {}, { files })
  const kit = await plannerLooks({ ...runOf(who), files }, who.brand)
  const [first, second] = kit?.looks ?? []
  const blueprints = [first?.layouts[0]?.pastAds[0], second?.layouts[0]?.pastAds[0]]
  if (!first || !second || !blueprints[0] || !blueprints[1]) throw new Error('no looks')
  return {
    who,
    files,
    looks: [first.name, second.name],
    layouts: [first.layouts[0]?.name, second.layouts[0]?.name],
    blueprints: blueprints as [string, string],
    read: kit?.designs.get(blueprints[0])?.fullRead as FullRead,
  }
}

/**
 * A seller that answers the two planners' calls: the strict two on `blueprints`, the free two in `looks`, the first
 * of each two showing the product, and each picture call with a paragraph naming its ad's headline; with `reference`,
 * the reference read finds the reference an ad or not, and the full read reads it as `reference.read`.
 */
async function plannersSeller(
  name: string,
  looks: readonly string[],
  blueprints: readonly [string, string],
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
        ads: [0, 1].map((n) => ({ ...ad(n), style: looks[n], kind: 'a kind', blueprint: blueprints[n] })),
      })
    }
    const free = askedFor(instructions, FREE_IDEA_PROMPT)
    if (free) {
      if (freeFails) return 'fail'
      const ads = Array.from({ length: free }, (_, k) => ({
        ...ad(k, (free === 4 ? FREE_HEADLINES : HEADLINES.slice(2))[k]),
        style: looks[k % looks.length],
        direction: `direction ${k}`,
      }))
      return json({ idea: 'One view of every week', ads })
    }
    if (instructions === STRICT_PICTURE_PROMPT || instructions === FREE_PICTURE_PROMPT) {
      const headline = [...HEADLINES, ...FREE_HEADLINES].find((words) => promptOf(request).includes(`"${words}"`))
      return json({ prompt: `The paragraph of ${headline}.` })
    }
    return undefined
  })
}

describe('a round of the two planners', () => {
  it('plans two strict and two free drafts, tells the free idea the strict two, and sends each draft only the product photo it shows', async () => {
    const { who, files, looks, layouts, blueprints } = await brandWithLooks()
    const seller = await plannersSeller('two-planners', looks, blueprints)
    const photo = `workspaces/${who.workspace}/originals/picked-product`
    const logo = `workspaces/${who.workspace}/originals/logo`
    const round = await roundOf(who, {
      looks: true,
      strictAds: 2,
      logoKey: logo,
      product: { name: 'Resource planner', facts: ['Plans every week'], photoKey: photo },
    })
    const job = await saveFlow(who, { kind: 'round', input: round })
    expect((await runFlow(job, flowDeps(seller, files))).state).toBe('done')

    const requests = seller.requests
    const strictIdea = requests.filter((request) => instructionsOf(request) === STRICT_TWO)
    const freeIdea = requests.filter((request) => instructionsOf(request).startsWith(FREE_TWO))
    expect(strictIdea).toHaveLength(1)
    expect(freeIdea).toHaveLength(1)
    expect(requests.indexOf(strictIdea[0] as SellerRequest)).toBe(0)
    const told = instructionsOf(freeIdea[0] as SellerRequest)
    expect(told).toContain('for this idea: One view of every week\n')
    expect(told).toContain(`- ${looks[0]} / ${layouts[0]}: "Strict one", angle 0\n`)
    expect(told).toContain(`- ${looks[1]} / ${layouts[1]}: "Strict two", angle 1\n`)

    // Each draft is drawn from its own paragraph, with the product photo when it shows the product and no picture
    // otherwise: never the logo, never the brief's other pictures.
    const drafts = requests.filter((request) => request.input.kind === 'picture')
    const byHeadline = new Map(
      drafts.map((request) => [HEADLINES.find((words) => promptOf(request).includes(words)), request]),
    )
    expect([...byHeadline.keys()].sort()).toEqual([...HEADLINES].sort())
    expect(promptOf(byHeadline.get('Strict one') as SellerRequest)).toBe(
      `The paragraph of Strict one.\n\n${PICTURES_SENTENCE}`,
    )
    expect(promptOf(byHeadline.get('Strict two') as SellerRequest)).toBe('The paragraph of Strict two.')
    expect(HEADLINES.map((words) => picturesOf(byHeadline.get(words) as SellerRequest))).toEqual([
      [photo],
      [],
      [photo],
      [],
    ])

    expect(await chargedCalls(job)).toEqual([
      ...[0, 1, 2, 3].map(ROUND_CALL.draft),
      PLANNER_CALL.strictIdea,
      PLANNER_CALL.strictPicture(0),
      PLANNER_CALL.strictPicture(1),
      PLANNER_CALL.freeIdea,
      PLANNER_CALL.freePicture(0),
      PLANNER_CALL.freePicture(1),
    ])
    const plan = (await planOf(round.briefId)) as { brand: string; ads: Record<string, unknown>[] }
    expect(plan.brand).toBe('One view of every week')
    expect(plan.ads.map((ad) => [ad.planner, ad.look, ad.blueprint ?? null, ad.shows_product, ad.prompt])).toEqual([
      ['strict', looks[0], blueprints[0], true, 'The paragraph of Strict one.'],
      ['strict', looks[1], blueprints[1], false, 'The paragraph of Strict two.'],
      ['free', looks[0], null, true, 'The paragraph of Free one.'],
      ['free', looks[1], null, false, 'The paragraph of Free two.'],
    ])
  })

  it('plans four free drafts by default, standing on the free idea, with no strict call, at the hold the estimate gives', async () => {
    const { who, files, looks, blueprints } = await brandWithLooks()
    const seller = await plannersSeller('four-free', looks, blueprints)
    const photo = `workspaces/${who.workspace}/originals/picked-product`
    const round = await roundOf(who, {
      looks: true,
      product: { name: 'Resource planner', facts: ['Plans every week'], photoKey: photo },
    })
    const job = await saveFlow(who, { kind: 'round', input: round })
    expect((await runFlow(job, flowDeps(seller, files))).state).toBe('done')

    const requests = seller.requests
    expect(requests.filter((request) => askedFor(instructionsOf(request), STRICT_IDEA_PROMPT))).toEqual([])
    const freeIdea = requests.filter((request) => askedFor(instructionsOf(request), FREE_IDEA_PROMPT))
    expect(freeIdea.map(instructionsOf)).toEqual([forAds(FREE_IDEA_PROMPT, 4)])
    expect(instructionsOf(freeIdea[0] as SellerRequest)).toContain('you come up with four new single paid ads, each')

    const drafts = requests.filter((request) => request.input.kind === 'picture')
    const byHeadline = new Map(
      drafts.map((request) => [FREE_HEADLINES.find((words) => promptOf(request).includes(words)), request]),
    )
    expect(FREE_HEADLINES.map((words) => promptOf(byHeadline.get(words) as SellerRequest).split('\n')[0])).toEqual(
      FREE_HEADLINES.map((words) => `The paragraph of ${words}.`),
    )
    expect(FREE_HEADLINES.map((words) => picturesOf(byHeadline.get(words) as SellerRequest))).toEqual([
      [photo],
      [],
      [photo],
      [],
    ])

    expect(await chargedCalls(job)).toEqual([
      ...[0, 1, 2, 3].map(ROUND_CALL.draft),
      PLANNER_CALL.freeIdea,
      ...[0, 1, 2, 3].map(PLANNER_CALL.freePicture).sort((a, b) => a - b),
    ])
    const plan = (await planOf(round.briefId)) as { brand: string; ads: Record<string, unknown>[] }
    expect(plan.brand).toBe('One view of every week')
    expect(plan.ads.map((ad) => [ad.planner, ad.prompt])).toEqual(
      FREE_HEADLINES.map((words) => ['free', `The paragraph of ${words}.`]),
    )

    // The estimate for the brand is the hold of the round it starts.
    const hold = -((await ledgerOf(job))[0]?.amount ?? 0n)
    expect(await actionHold(db, who.workspace, AiEstimateQuery.parse({ action: 'round' }), who.brand)).toBe(hold)
  })

  it('fails with no draft made when the free idea call a round of four free ads stands on fails', async () => {
    const { who, files, looks, blueprints } = await brandWithLooks()
    const seller = await plannersSeller('four-free-fails', looks, blueprints, { freeFails: true })
    const round = await roundOf(who, { looks: true })
    const job = await saveFlow(who, { kind: 'round', input: round })
    expect((await runFlow(job, flowDeps(seller, files))).state).toBe('failed')
    expect(seller.requests.filter((request) => request.input.kind === 'picture')).toEqual([])
  })

  it('draws a draft again on Try again from the same paragraph with the same pictures', async () => {
    const { who, files, looks, blueprints } = await brandWithLooks()
    const seller = await plannersSeller('two-planners-again', looks, blueprints)
    const photo = `workspaces/${who.workspace}/originals/picked-product`
    const round = await roundOf(who, {
      looks: true,
      strictAds: 2,
      product: { name: 'Resource planner', facts: [], photoKey: photo },
    })
    await db.update(aiBriefs).set({ productPhotoKey: photo }).where(eq(aiBriefs.id, round.briefId))
    expect((await runFlow(await saveFlow(who, { kind: 'round', input: round }), flowDeps(seller, files))).state).toBe(
      'done',
    )
    const first = seller.requests.filter((request) => request.input.kind === 'picture')
    const frame = round.frames[2]
    if (!frame) throw new Error('no frame')
    const again = await saveFlow(who, {
      kind: 'try-again',
      input: { brandId: who.brand, designId: round.designId, briefId: round.briefId, draft: 2, frame },
    })
    const before = seller.requests.length
    expect((await runFlow(again, flowDeps(seller, files))).state).toBe('done')
    const redrawn = seller.requests.slice(before)
    expect(redrawn).toHaveLength(1)
    const original = first.find((request) => promptOf(request).includes('Free one'))
    expect(promptOf(redrawn[0] as SellerRequest)).toBe(promptOf(original as SellerRequest))
    expect(picturesOf(redrawn[0] as SellerRequest)).toEqual([photo])
  })

  it('keeps every plan it can read when the free idea call fails, so Try again redraws a strict draft from its paragraph', async () => {
    const { who, files, looks, blueprints } = await brandWithLooks()
    const seller = await plannersSeller('free-fails', looks, blueprints, { freeFails: true })
    const photo = `workspaces/${who.workspace}/originals/picked-product`
    const round = await roundOf(who, {
      looks: true,
      strictAds: 2,
      product: { name: 'Resource planner', facts: [], photoKey: photo },
    })
    await db.update(aiBriefs).set({ productPhotoKey: photo }).where(eq(aiBriefs.id, round.briefId))
    expect((await runFlow(await saveFlow(who, { kind: 'round', input: round }), flowDeps(seller, files))).state).toBe(
      'done',
    )
    const plan = (await planOf(round.briefId)) as { ads: Record<string, unknown>[] }
    expect(plan.ads.map((ad) => [ad.planner, ad.kind === '' ? 'no kind' : 'kind'])).toEqual([
      ['strict', 'kind'],
      ['strict', 'kind'],
      ['free', 'kind'],
      ['free', 'kind'],
    ])

    const frame = round.frames[0]
    if (!frame) throw new Error('no frame')
    const again = await saveFlow(who, {
      kind: 'try-again',
      input: { brandId: who.brand, designId: round.designId, briefId: round.briefId, draft: 0, frame },
    })
    const before = seller.requests.length
    expect((await runFlow(again, flowDeps(seller, files))).state).toBe('done')
    const [redrawn] = seller.requests.slice(before)
    expect(promptOf(redrawn as SellerRequest)).toBe(`The paragraph of Strict one.\n\n${PICTURES_SENTENCE}`)
    expect(picturesOf(redrawn as SellerRequest)).toEqual([photo])
  })

  it('makes the round plan in the strict idea call’s place when every look is switched off by the time it runs', async () => {
    const { who, files, looks, blueprints } = await brandWithLooks()
    const [kit] = await db.select({ looks: brandKits.looks }).from(brandKits).where(eq(brandKits.brandId, who.brand))
    if (!kit?.looks) throw new Error('no looks')
    const off = kit.looks.looks.map((look) => look.id)
    await db
      .update(brandKits)
      .set({ looks: { ...kit.looks, off } })
      .where(eq(brandKits.brandId, who.brand))
    const seller = await plannersSeller('all-off', looks, blueprints)
    const round = await roundOf(who, { looks: true })
    expect((await runFlow(await saveFlow(who, { kind: 'round', input: round }), flowDeps(seller, files))).state).toBe(
      'done',
    )
    expect(seller.requests.map(instructionsOf).filter(Boolean)).toEqual([ROUND_DIRECTOR])
    expect(await planOf(round.briefId)).toEqual(PLAN)
  })
})

describe('what a round of the two planners is planned from', () => {
  it('reads the canvas, the project brief, the idea and the person’s words last, their voice in the core’s place, their pictures, and no look they switched off', async () => {
    const { who, files, looks, blueprints } = await brandWithLooks()
    const [kit] = await db.select({ looks: brandKits.looks }).from(brandKits).where(eq(brandKits.brandId, who.brand))
    // The second look is switched off: the planners plan both their ads in the first.
    const offLook = kit?.looks?.looks.find((look) => look.name === looks[1])
    if (!kit?.looks || !offLook) throw new Error('no second look')
    await db
      .update(brandKits)
      .set({ looks: { ...kit.looks, off: [offLook.id] } })
      .where(eq(brandKits.brandId, who.brand))
    const seller = await plannersSeller('inputs', [looks[0] ?? '', looks[0] ?? ''], [blueprints[0], blueprints[0]])
    const own = `workspaces/${who.workspace}/originals/own`
    const round = await roundOf(who, {
      looks: true,
      strictAds: 2,
      size: { width: 1080, height: 1350 },
      projectBrief: 'For first-time agency owners. Launch month.',
      idea: 'Your week, already planned',
      pictures: [own],
      brand: { name: 'Rocketlane', colors: [], fonts: [], voice: 'Calm and dry.' },
    })
    expect((await runFlow(await saveFlow(who, { kind: 'round', input: round }), flowDeps(seller, files))).state).toBe(
      'done',
    )

    const ideas = seller.requests.filter(
      (request) => instructionsOf(request) === STRICT_TWO || instructionsOf(request).startsWith(FREE_TWO),
    )
    expect(ideas).toHaveLength(2)
    for (const idea of ideas) {
      const prompt = promptOf(idea)
      expect(prompt).toMatch(
        /\n\nThe canvas: portrait 4:5, 1080 × 1350 px\. Lay every ad out for it\.\n\nThe project brief, as background \(who it is for, the campaign, the facts\); where it differs from the person's brief below, the person's brief wins:\nFor first-time agency owners\. Launch month\.\n\nThe idea for every ad of the round:\nYour week, already planned\n\nThe brief:\nHarbour Coffee, fresh every morning\nShow the cup\.$/,
      )
      expect(prompt).toContain('\n "voice": "Calm and dry."')
      expect(prompt).not.toContain('"ad_voice"')
      expect(prompt).not.toContain(offLook.name)
      expect(picturesOf(idea).at(-1)).toBe(own)
      expect(picturesOf(idea)).not.toContain(offLook.sheetKey)
    }
    const paragraphs = seller.requests.filter(
      (request) => instructionsOf(request) === STRICT_PICTURE_PROMPT || instructionsOf(request) === FREE_PICTURE_PROMPT,
    )
    expect(paragraphs).toHaveLength(4)
    for (const paragraph of paragraphs) {
      expect(promptOf(paragraph)).toContain('The canvas: portrait 4:5, 1080 × 1350 px.')
      expect(picturesOf(paragraph)).not.toContain(own)
    }
    // The person's own pictures go to the planners only, never to a draft.
    const drafts = seller.requests.filter((request) => request.input.kind === 'picture')
    expect(drafts.flatMap(picturesOf)).toEqual([])
  })
})

describe('a round of the two planners with a reference ad', () => {
  it('builds both strict ads on the reference ad, read in full beside the reference read, each in the look it names', async () => {
    const { who, files, looks, read } = await brandWithLooks()
    const reference = `workspaces/${who.workspace}/originals/reference`
    const photo = `workspaces/${who.workspace}/originals/picked-product`
    const seller = await plannersSeller('reference', looks, [REFERENCE, REFERENCE], { reference: { isAd: true, read } })
    const round = await roundOf(who, {
      looks: true,
      referenceKey: reference,
      product: { name: 'Resource planner', facts: ['Plans every week'], photoKey: photo },
    })
    expect((await runFlow(await saveFlow(who, { kind: 'round', input: round }), flowDeps(seller, files))).state).toBe(
      'done',
    )

    const requests = seller.requests
    const fullRead = requests.filter((request) => instructionsOf(request) === FULL_READ_PROMPT)
    expect(fullRead.map(picturesOf)).toEqual([[reference]])
    expect(fullRead[0]?.call.index).toBe(PLANNER_CALL.referenceFullRead)
    const strictIdea = requests.filter((request) => instructionsOf(request).startsWith(STRICT_TWO))
    expect(strictIdea.map(instructionsOf)).toEqual([STRICT_TWO + STRICT_IDEA_REFERENCE])
    expect(promptOf(strictIdea[0] as SellerRequest)).toContain(`The reference ad's reading:\n{\n "picture_kind": `)
    expect(picturesOf(strictIdea[0] as SellerRequest).slice(0, 2)).toEqual([photo, reference])
    // The reads come before the strict idea call, which waits for them.
    expect(requests.indexOf(strictIdea[0] as SellerRequest)).toBe(2)

    const strictPictures = requests.filter((request) => instructionsOf(request) === STRICT_PICTURE_PROMPT)
    expect(strictPictures).toHaveLength(2)
    strictPictures.forEach((request) => {
      expect(picturesOf(request)[0]).toBe(reference)
      expect(promptOf(request)).toContain(STRICT_PICTURE_REFERENCE)
    })
    const byLook = strictPictures.map((request) =>
      looks.find((look) => promptOf(request).includes(`"name": "${look}"`)),
    )
    expect(byLook.sort()).toEqual([...looks].sort())
    const freeIdea = requests.find((request) => instructionsOf(request).startsWith(FREE_TWO))
    expect(instructionsOf(freeIdea as SellerRequest)).toContain("two ads, built on the advertiser's reference ad")
    expect(instructionsOf(freeIdea as SellerRequest)).toContain(`- ${looks[0]} / a kind: "Strict one", angle 0\n`)

    // A draft is sent the product photo only, never the reference.
    const drafts = requests.filter((request) => request.input.kind === 'picture')
    expect(drafts.flatMap(picturesOf).every((key) => key === photo)).toBe(true)
    const plan = (await planOf(round.briefId)) as { ads: Record<string, unknown>[] }
    expect(plan.ads.map((ad) => [ad.planner, ad.look, ad.blueprint ?? null, ad.kind])).toEqual([
      ['strict', looks[0], REFERENCE, 'a kind'],
      ['strict', looks[1], REFERENCE, 'a kind'],
      ['free', looks[0], null, 'free'],
      ['free', looks[1], null, 'free'],
    ])
  })

  it('holds the reference ad’s full read at what it charges, nothing, as every full read', async () => {
    const reads = featureCalls('round', { count: 4, reference: true, looks: true }, {}).filter(
      (call) => call.fn === 'full-read',
    )
    expect(reads).toHaveLength(1)
    const settings = await aiSettingsOf(db)
    expect(reads[0]?.input && aiFunctionDef('full-read').fixedCharge?.(settings, reads[0].input)).toBe(0n)
  })

  it('takes a reference that the reference read finds isn’t an ad as the product photo when no product is picked', async () => {
    const { who, files, looks, blueprints, read } = await brandWithLooks()
    const reference = `workspaces/${who.workspace}/originals/reference`
    const seller = await plannersSeller('not-an-ad', looks, blueprints, { reference: { isAd: false, read } })
    const round = await roundOf(who, { looks: true, referenceKey: reference })
    expect((await runFlow(await saveFlow(who, { kind: 'round', input: round }), flowDeps(seller, files))).state).toBe(
      'done',
    )

    const requests = seller.requests
    const strictIdea = requests.find((request) => instructionsOf(request).startsWith(STRICT_TWO))
    expect(instructionsOf(strictIdea as SellerRequest)).toBe(STRICT_TWO)
    expect(promptOf(strictIdea as SellerRequest)).toContain('\n\nA product photo is attached.\n\n')
    expect(promptOf(strictIdea as SellerRequest)).not.toContain("The reference ad's reading")
    expect(picturesOf(strictIdea as SellerRequest)[0]).toBe(reference)
    // The strict two are built on the brand's own designs, and the drafts that show the product are sent it.
    const strictPictures = requests.filter((request) => instructionsOf(request) === STRICT_PICTURE_PROMPT)
    expect(strictPictures.map((request) => promptOf(request).includes(STRICT_PICTURE_REFERENCE))).toEqual([
      false,
      false,
    ])
    const drafts = requests.filter((request) => request.input.kind === 'picture')
    const byHeadline = new Map(
      drafts.map((request) => [HEADLINES.find((words) => promptOf(request).includes(words)), request]),
    )
    expect(HEADLINES.map((words) => picturesOf(byHeadline.get(words) as SellerRequest))).toEqual([
      [reference],
      [],
      [reference],
      [],
    ])

    // Try again draws the first draft with the same photo.
    const frame = round.frames[0]
    if (!frame) throw new Error('no frame')
    const again = await saveFlow(who, {
      kind: 'try-again',
      input: { brandId: who.brand, designId: round.designId, briefId: round.briefId, draft: 0, frame },
    })
    const before = seller.requests.length
    expect((await runFlow(again, flowDeps(seller, files))).state).toBe('done')
    expect(seller.requests.slice(before).map(picturesOf)).toEqual([[reference]])
  })
})

describe('more like this for a brand whose kit has looks', () => {
  it('keeps the round plan of old', async () => {
    const { who, files, looks, blueprints } = await brandWithLooks()
    const seller = await plannersSeller('more-looks', looks, blueprints)
    const round = { ...(await roundOf(who, { looks: true })), likedKey: `workspaces/${who.workspace}/originals/liked` }
    const job = await saveFlow(who, { kind: 'more-like-this', input: round })
    expect((await runFlow(job, flowDeps(seller, files))).state).toBe('done')
    expect(seller.requests.map(instructionsOf).filter(Boolean)).toEqual([ROUND_DIRECTOR])
    expect(await chargedCalls(job)).toEqual([0, 1, 2, 3, 4])
  })
})
