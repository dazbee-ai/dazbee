// The free planner's calls, built from the looks a recorded scan of Rocketlane wrote, against Postgres.
import { describe, expect, it } from 'vitest'

import type { StrictIdeaAnswer } from '@dazbee/schema'

import { plannerLooks } from '../features/planner-looks.ts'
import { runOf, scan } from '../features/test-brand-scan.ts'
import { flowWorkspace } from '../features/test-features.ts'
import { memoryFiles } from '../test-ai.ts'
import { lookNamed, percent, type PlannerBrief } from './planner-calls.ts'
import { freeIdeaCall, freePictureCall, shownDesigns } from './round-free.ts'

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

const STRICT: StrictIdeaAnswer = {
  idea: 'Every consultant’s week, planned in one view',
  ads: [
    {
      style: 'Studio objects',
      kind: 'Headline over object',
      blueprint: 'a',
      why: '',
      angle: 'calm planning',
      shows_product: true,
      texts: [{ role: 'headline', words: 'Plan the week' }],
    },
    {
      style: 'Text cards',
      kind: 'Quote card',
      blueprint: 'b',
      why: '',
      angle: 'a customer’s words',
      shows_product: false,
      texts: [{ role: 'headline', words: 'No more spreadsheets' }],
    },
  ],
}

/** The planner's looks of a brand that a recorded scan of Rocketlane wrote. */
async function looks() {
  const who = await flowWorkspace()
  const files = memoryFiles()
  await scan(who, 'rocketlane', {}, { files })
  const kit = await plannerLooks({ ...runOf(who), files }, who.brand)
  if (!kit || kit.looks.length < 2) throw new Error('no looks')
  return kit
}

describe('the free idea call', () => {
  it('reads the core, the looks with their shares and copy, and the brief, is told the strict two, and is sent the photo then every sheet', async () => {
    const kit = await looks()
    const call = freeIdeaCall(kit, BRIEF, STRICT, 'the free prompt', 2)
    if (call.kind !== 'text') throw new Error('a text call')

    expect(call.instructions).toMatch(/^the free prompt\n\nThis round already has two ads, /)
    expect(call.instructions).toContain(`for this idea: ${STRICT.idea}\n`)
    // Each strict ad is named by the look and layout of the design it is built on, the first design's for an id the
    // looks don't place, whatever names the strict idea call wrote.
    const first = kit.looks[0]
    const named = `${first?.name} / ${first?.layouts[0]?.name}`
    expect(call.instructions).toContain(`- ${named}: "Plan the week", calm planning\n`)
    expect(call.instructions).toContain(`- ${named}: "No more spreadsheets", a customer’s words\n`)
    expect(call.instructions).not.toContain('Studio objects')
    expect(call.prompt).toContain(`Brand core:\n${JSON.stringify(kit.core, null, 1)}`)
    const look = kit.looks[0]
    if (!look) throw new Error('no look')
    expect(call.prompt).toContain(`The brand's styles:\n[\n {\n  "style": ${JSON.stringify(look.name)},`)
    expect(call.prompt).toContain(`"share_of_its_paid_ads": "${percent(look.adShare)}"`)
    expect(call.prompt).toContain(`"share_of_its_posts": "${percent(look.postShare)}"`)
    expect(call.prompt).toMatch(
      /A product photo is attached\.\n\nThe canvas: square, 1024 × 1024 px\. Lay every ad out for it\.\n\nThe brief:\nLaunch week for the new resource planner$/,
    )
    expect(call.pictures).toEqual([PHOTO, ...kit.looks.map((each) => each.sheet)])
  })

  it('is told no strict ads when the strict planner gave none', async () => {
    const kit = await looks()
    const call = freeIdeaCall(kit, BRIEF, null, 'the free prompt', 2)
    expect(call.kind === 'text' && call.instructions).toBe('the free prompt')
  })

  it('is worded for the four ads of a round with no strict ad, and told of one strict ad as one', async () => {
    const kit = await looks()
    const four = freeIdeaCall(kit, BRIEF, null, 'Make {n} ad{s}. {N} in all.', 4)
    expect(four.kind === 'text' && four.instructions).toBe('Make four ads. Four in all.')
    const first = STRICT.ads[0]
    if (!first) throw new Error('no strict ad')
    const three = freeIdeaCall(kit, BRIEF, { ...STRICT, ads: [first] }, 'Make {n} ad{s}.', 3)
    expect(three.kind === 'text' && three.instructions).toMatch(/^Make three ads\.\n\nThis round already has one ad, /)
  })
})

describe('a free picture call', () => {
  it('reads its look’s whole card, its direction and texts, and is sent three of the look’s designs, ads that ran longest first, then the photo it shows', async () => {
    const kit = await looks()
    const look = kit.looks[0]
    if (!look) throw new Error('no look')
    const shown = shownDesigns(kit, look)
    expect(shown.length).toBe(Math.min(3, look.leads.length))
    const weights = shown.map((id) => kit.designs.get(id))
    for (const [a, b] of weights.slice(0, -1).map((each, n) => [each, weights[n + 1]] as const)) {
      const ad = (d: typeof a) => (d?.source === 'instagram' ? 0 : 1)
      expect(ad(a) > ad(b) || (ad(a) === ad(b) && (a?.daysRunning ?? 0) >= (b?.daysRunning ?? 0))).toBe(true)
    }

    const ad = {
      style: look.name.toUpperCase(),
      why: '',
      angle: '',
      direction: 'A wide desk at dawn, the planner open on it',
      shows_product: true,
      texts: [{ role: 'headline', words: 'Your week, sorted' }],
    }
    const call = freePictureCall(kit, BRIEF, ad, 'the picture prompt')
    if (call?.kind !== 'text') throw new Error('a text call')
    expect(call.prompt).toContain(`Style card:\n{\n "name": ${JSON.stringify(look.name)},\n "look": `)
    expect(call.prompt).toMatch(/\n\nColours: /)
    expect(call.prompt).toContain('The canvas: square, 1024 × 1024 px.')
    expect(call.prompt).toContain("This ad's direction: A wide desk at dawn, the planner open on it")
    expect(call.prompt).toMatch(
      /- headline: "Your week, sorted"\n\nThe product's real photo is attached and this ad shows it\.$/,
    )
    expect(call.pictures).toEqual([...shown.map((id) => kit.designs.get(id)?.pictureKey), PHOTO])
    expect(call.labels).toEqual([...shown.map(() => 'A real design in this style.'), "The product's real photo."])
    expect(call.views).toEqual([...shown.map(() => ({ side: 512, detail: 'high' })), { side: 768, detail: 'high' }])

    const without = freePictureCall(kit, { ...BRIEF, photo: null }, ad, '')
    expect(without?.kind === 'text' && without.pictures).toEqual(shown.map((id) => kit.designs.get(id)?.pictureKey))
    expect(without?.kind === 'text' && without.prompt).toMatch(/This ad does not show the product\.$/)
  })

  it('takes the first look for a style name the looks don’t have', async () => {
    const kit = await looks()
    expect(lookNamed(kit, 'made-up')).toBe(kit.looks[0])
  })
})
