// The strict planner's calls, built from the looks a recorded scan of Rocketlane wrote, against Postgres.
import { describe, expect, it } from 'vitest'

import { plannerLooks } from '../features/planner-looks.ts'
import { runOf, scan } from '../features/test-brand-scan.ts'
import { flowWorkspace } from '../features/test-features.ts'
import { memoryFiles } from '../test-ai.ts'
import { percent, type PlannerBrief } from './planner-calls.ts'
import { strictIdeaCall, strictPictureCall } from './round-strict.ts'

const PHOTO = 'workspaces/w/originals/product-photo'
const BRIEF: PlannerBrief = {
  brand: 'Rocketlane',
  words: 'Launch week for the new resource planner',
  facts: ['Name: Resource planner', 'Plans every consultant’s week in one view'],
  photo: PHOTO,
  size: { width: 1024, height: 1024 },
  projectBrief: null,
  idea: null,
  pictures: [],
  voice: '',
  reference: null,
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

describe('the strict idea call', () => {
  it('reads the core, a menu of every design by its label and id, and the brief, and is sent the photo then every sheet', async () => {
    const kit = await looks()
    const call = strictIdeaCall(kit, BRIEF, 'the idea prompt', 2)
    if (call.kind !== 'text') throw new Error('a text call')

    expect(call.instructions).toBe('the idea prompt')
    expect(call.prompt).toContain(`Brand core:\n${JSON.stringify(kit.core, null, 1)}`)
    const [id] = kit.looks[0]?.layouts[0]?.pastAds ?? []
    const design = id ? kit.designs.get(id) : undefined
    if (!id || !design) throw new Error('no design')
    expect(call.prompt).toContain(`"${kit.labels.get(id)} = ${id} · `)
    expect(call.prompt).toContain(`· ${design.fullRead.purpose} · `)
    expect(call.prompt).toContain(`"share_of_its_paid_ads": "${percent(kit.looks[0]?.adShare ?? 0)}"`)
    expect(call.prompt).toMatch(
      /Picked product:\n- Name: Resource planner\n- Plans every consultant’s week in one view\n\nA product photo is attached\.\n\nThe canvas: square, 1024 × 1024 px\. Lay every ad out for it\.\n\nThe brief:\nLaunch week for the new resource planner$/,
    )

    expect(call.pictures).toEqual([PHOTO, ...kit.looks.map((look) => look.sheet)])
    expect(call.labels?.[1]).toBe(
      `Sheet of the style "${kit.looks[0]?.name}": each row is one kind, each tile one design with its label.`,
    )
    expect(call.views).toEqual([
      { side: 768, detail: 'high' },
      ...kit.looks.map(() => ({ side: 1536, detail: 'high' })),
    ])
  })

  it('is worded for the ads it plans: the count in words and the plural ending', async () => {
    const kit = await looks()
    const worded = (count: number) => {
      const call = strictIdeaCall(kit, BRIEF, 'Plan {n} ad{s}. {N} in all.', count)
      return call.kind === 'text' ? call.instructions : ''
    }
    expect([1, 2, 3].map(worded)).toEqual([
      'Plan one ad. One in all.',
      'Plan two ads. Two in all.',
      'Plan three ads. Three in all.',
    ])
  })

  it('says no photo is attached, and sends only the sheets, for a brief without one', async () => {
    const kit = await looks()
    const call = strictIdeaCall(kit, { ...BRIEF, photo: null, facts: [] }, '', 2)
    if (call.kind !== 'text') throw new Error('a text call')
    expect(call.prompt).toMatch(/\n\nNo product photo is attached\.\n\nThe canvas: /)
    expect(call.prompt).not.toContain('Picked product:')
    expect(call.pictures).toEqual(kit.looks.map((look) => look.sheet))
  })
})

describe('what the planner reads from the stored kit', () => {
  it('shows the brand core, a blueprint’s read and a look’s card with their keys in the answer’s order, not the database’s', async () => {
    const kit = await looks()
    const call = strictIdeaCall(kit, BRIEF, '', 2)
    expect(call.kind === 'text' && call.prompt).toContain('Brand core:\n{\n "one_line": ')
    const look = kit.looks[0]
    const id = look?.layouts[0]?.pastAds[0]
    if (!look || !id) throw new Error('no design')
    const picture = strictPictureCall(
      kit,
      BRIEF,
      { style: look.name, kind: '', blueprint: id, why: '', angle: '', shows_product: false, texts: [] },
      '',
    )
    const prompt = picture?.kind === 'text' ? picture.prompt : ''
    expect(prompt).toMatch(/"texts": \[\n {2}\{\n {3}"role": [^\n]*\n {3}"words": [^\n]*\n {3}"lettering": /)
  })
})

describe('a strict picture call', () => {
  it('reads its blueprint, its look’s card and colours line, and is sent the blueprint, then the photo it shows', async () => {
    const kit = await looks()
    const look = kit.looks[1]
    const id = look?.layouts[0]?.pastAds[0]
    const design = id ? kit.designs.get(id) : undefined
    if (!look || !id || !design) throw new Error('no design')
    const ad = {
      style: look.name,
      kind: look.layouts[0]?.name ?? '',
      blueprint: id,
      why: '',
      angle: '',
      shows_product: true,
      texts: [{ role: 'headline', words: 'Plan the week in one view' }],
    }
    const call = strictPictureCall(kit, { ...BRIEF, size: { width: 1080, height: 1350 } }, ad, 'the picture prompt')
    if (call?.kind !== 'text') throw new Error('a text call')

    expect(call.instructions).toBe('the picture prompt')
    expect(call.prompt).toContain(`The blueprint's reading:\n{\n "picture_kind": "${design.fullRead.picture_kind}",`)
    expect(call.prompt).toContain(`Style card:\n{\n "name": "${look.name}",\n "look": `)
    expect(call.prompt).toMatch(/\n\nColours: /)
    expect(call.prompt).toContain('The brand: Rocketlane.')
    expect(call.prompt).toContain('The canvas: portrait 4:5, 1080 × 1350 px.')
    expect(call.prompt).toContain(
      'The ad\'s texts, in reading order:\n- headline: "Plan the week in one view"\n\nThe product\'s real photo is attached and this ad shows it.',
    )
    expect(call.pictures).toEqual([design.pictureKey, PHOTO])
    expect(call.labels).toEqual(["The blueprint: the brand's own design to rebuild.", "The product's real photo."])

    const without = strictPictureCall(kit, BRIEF, { ...ad, shows_product: false }, '')
    expect(without?.kind === 'text' && without.pictures).toEqual([design.pictureKey])
    expect(without?.kind === 'text' && without.prompt).toMatch(/This ad does not show the product\.$/)
  })

  it('builds on the first design of the first look when the idea call names a design the looks don’t place', async () => {
    const kit = await looks()
    const first = kit.looks[0]?.layouts[0]?.pastAds[0]
    const call = strictPictureCall(
      kit,
      BRIEF,
      { style: '', kind: '', blueprint: 'made-up', why: '', angle: '', shows_product: false, texts: [] },
      '',
    )
    expect(call?.kind === 'text' && call.pictures).toEqual([first ? kit.designs.get(first)?.pictureKey : undefined])
  })
})
