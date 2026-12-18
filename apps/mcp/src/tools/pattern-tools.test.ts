import { afterEach, describe, expect, it } from 'vitest'

import { testDesign } from '@dazbee/doc/test-design'
import { findPattern, PATTERNS } from '@dazbee/patterns'
import { type DesignInput, EMPTY_BRAND_KIT } from '@dazbee/schema'

import { type TestServer, testServer, textOf } from '../test-client.ts'
import { patternSuggestions } from './pattern-suggestions.ts'

interface StoredLayer {
  type: string
  name: string
  parentId: string
  link: string
  bindings?: Record<string, unknown>
  props: Record<string, unknown>
}

interface Stored {
  frames: Readonly<Record<string, { name: string; width: number; height: number; pageId: string }>>
  nodes: Readonly<Record<string, StoredLayer>>
}

interface Applied {
  frames: { id: string; name: string; width: number; height: number; layers: Record<string, string> }[]
  leftOut?: string[]
  startingPoint: string
  suggestions: string[]
  warnings: unknown[]
}

let server: TestServer | undefined

afterEach(async () => {
  await server?.endpoint.close()
  server = undefined
})

const LAUNCH = { brand: 'brand-summer', design: 'design-launch' }
const WORDS = {
  kicker: 'Members only',
  headline: 'Free delivery on every order',
  highlight: 'Free delivery',
  subline: 'Join today.',
  button: 'Join free',
}
const WITH_EMPTY: DesignInput = {
  ...testDesign(),
  frames: {
    ...testDesign().frames,
    blank: { pageId: 'p1', name: 'Blank', width: 300, height: 250, x: 0, y: 1200, order: 'a2' },
  },
}

const PHOTO = {
  assetId: 'photo',
  width: 1600,
  height: 1000,
  look: { subject: { x: 300, y: 200, width: 900, height: 600 }, inks: [] },
}
const CUT_OUT = { ...PHOTO, look: { ...PHOTO.look, extent: { x: 280, y: 180, width: 940, height: 640 } } }

async function opened(design?: DesignInput) {
  server = testServer(design ? { designs: { 'design-launch': design } } : {})
  const agent = await server.connect(server.api.addAccess().token())
  expect((await agent.call('open_design', LAUNCH)).isError).toBeFalsy()
  return { agent, sync: server.sync('design-launch') }
}

function stored(sync: ReturnType<TestServer['sync']>): Stored {
  return sync.state() as unknown as Stored
}

describe('list_patterns and patternSuggestions', () => {
  it('lists every pattern and style, filters by ad kind, and handles no matches', async () => {
    server = testServer()
    const agent = await server.connect(server.api.addAccess().token())
    const listed = (await agent.json('list_patterns')) as {
      patterns: { id: string; needs: string[] }[]
      styles: string[]
    }
    expect(listed.patterns.map(({ id }) => id)).toEqual(PATTERNS.map(({ id }) => id))
    expect(listed.patterns.find(({ id }) => id === 'big-number')?.needs).toEqual(['headline', 'number'])
    expect(listed.styles).toEqual(['bold', 'minimal', 'playful', 'premium'])

    const quotes = (await agent.json('list_patterns', { kind: 'testimonial' })) as { patterns: { id: string }[] }
    expect(quotes.patterns.map(({ id }) => id)).toEqual(['quote'])
    expect(textOf(await agent.call('list_patterns', { kind: 'zzqq' }))).toContain('No pattern suits')
  })

  it('suggests tailored adaptations from what the pattern, kit and photo hold', () => {
    const photoBand = findPattern('photo-band')
    const arch = findPattern('arch')
    const wordsOnly = findPattern('words-only')
    if (!photoBand || !arch || !wordsOnly) throw new Error('no pattern')
    const headline = 'Free delivery on every order'
    const fontless = patternSuggestions(photoBand, 'bold', EMPTY_BRAND_KIT, { headline, photo: PHOTO })
    expect(fontless.length).toBeGreaterThanOrEqual(2)
    expect(fontless.length).toBeLessThanOrEqual(3)
    expect(fontless[0]).toMatch(/Anton/)
    expect(fontless.join(' ')).toMatch(/crop/)

    const kit = { ...EMPTY_BRAND_KIT, fonts: [{ token: 'heading' as const, name: 'Heading', family: 'Brand Serif' }] }
    const standing = patternSuggestions(arch, 'minimal', kit, { headline, photo: CUT_OUT })
    expect(standing.join(' ')).not.toMatch(/crop|list_fonts/)
    expect(standing.join(' ')).toMatch(/larger/)

    const words = patternSuggestions(wordsOnly, 'minimal', kit, { headline })
    expect(words.join(' ')).toMatch(/search_graphics/)
    expect(words.join(' ')).toMatch(/highlight/)
  })
})

describe('apply_pattern', () => {
  it('builds linked multi-size frames with bound kit roles, suggestions and single-step undo', async () => {
    const { agent, sync } = await opened()
    const before = stored(sync)
    const answer = (await agent.json('apply_pattern', {
      pattern: 'words-only',
      style: 'bold',
      sizes: [
        { width: 1080, height: 1080 },
        { width: 1080, height: 1920 },
      ],
      content: { ...WORDS, highlight: undefined },
    })) as Applied
    expect(answer.frames.map(({ name, width, height }) => [name, width, height])).toEqual([
      ['1080 × 1080', 1080, 1080],
      ['1080 × 1920', 1080, 1920],
    ])
    expect(answer.startingPoint).toMatch(/first draft/)
    expect(answer.suggestions.length).toBeGreaterThanOrEqual(2)
    expect(answer.suggestions.join(' ')).toMatch(/search_graphics/)
    expect(answer.suggestions.join(' ')).toMatch(/highlight/)

    const design = stored(sync)
    const [square, story] = answer.frames.map(({ layers }) => layers)
    const layer = (id: string | undefined) => design.nodes[id ?? ''] as StoredLayer
    for (const part of ['headline', 'subline', 'kicker', 'button-label', 'background', 'logo'])
      expect(layer(square?.[part]).link).toBe(layer(story?.[part]).link)
    expect(String(layer(square?.headline).props.text).replaceAll('\u00a0', ' ')).toBe(WORDS.headline)
    expect(layer(square?.headline).bindings).toMatchObject({ fontFamily: 'brand:heading' })
    expect(layer(square?.subline).bindings).toMatchObject({ fontFamily: 'brand:body' })
    expect(layer(square?.ground).bindings).toEqual({ fill: 'brand:primary' })
    expect(layer(square?.logo).bindings).toEqual({ image: 'brand:logo' })
    expect(layer(square?.headline).props.style).toMatchObject({ fontFamily: 'Brand Serif' })
    expect(layer(square?.ground).props.fills).toEqual([{ type: 'solid', color: '#FF5A36FF' }])
    expect(JSON.stringify(design)).not.toMatch(/words-only|Words only|pattern/i)

    expect(textOf(await agent.call('undo'))).toMatch(/^Undid /)
    expect(Object.keys(stored(sync).frames)).toEqual(Object.keys(before.frames))
    expect(Object.keys(stored(sync).nodes)).toEqual(Object.keys(before.nodes))
  })

  it('builds into an empty named frame first, crops photos to the scaled subject, and respects logo: false', async () => {
    const { agent, sync } = await opened(WITH_EMPTY)
    const answer = (await agent.json('apply_pattern', {
      pattern: 'photo-band',
      style: 'minimal',
      frame: 'blank',
      sizes: [{ width: 728, height: 90 }],
      content: { headline: 'Run further', photo: 'asset-bottle', logo: false },
    })) as Applied
    expect(answer.frames.map(({ id, width, height }) => [id === 'blank', width, height])).toEqual([
      [true, 300, 250],
      [false, 728, 90],
    ])
    expect(answer.suggestions.join(' ')).toMatch(/crop/)
    const design = stored(sync)
    expect(design.frames[answer.frames[1]?.id ?? '']?.pageId).toBe('p1')
    const photo = design.nodes[answer.frames[0]?.layers.photo ?? '']
    const fills = (photo?.type === 'graphic' ? photo.props.fills : []) as {
      type: string
      assetId?: string
      crop?: { x: number; y: number; width: number; height: number }
    }[]
    expect(fills[0]).toMatchObject({ type: 'image', assetId: 'asset-bottle' })
    const crop = fills[0]?.crop
    expect(crop && crop.x + crop.width / 2).toBeGreaterThan(400)
    expect(crop && crop.y + crop.height / 2).toBeGreaterThan(600)
    expect(answer.frames[0]?.layers).not.toHaveProperty('logo')
  })

  it('leaves non-kit logos unbound and reports unused content in leftOut', async () => {
    const { agent, sync } = await opened()
    const answer = (await agent.json('apply_pattern', {
      pattern: 'words-only',
      style: 'minimal',
      sizes: [{ width: 1080, height: 1080 }],
      content: { ...WORDS, highlight: 'nowhere', attribution: 'Priya', logo: 'asset-bottle' },
    })) as Applied
    const logo = stored(sync).nodes[answer.frames[0]?.layers.logo ?? '']
    expect(logo?.props.fills).toMatchObject([{ type: 'image', assetId: 'asset-bottle' }])
    expect(logo?.bindings).toBeUndefined()
    expect(answer.leftOut).toEqual(['attribution: the pattern doesn’t use it', 'highlight: the pattern doesn’t use it'])
  })

  it('refuses invalid pattern, missing required content, non-empty frame, SVG photo, missing sizes, and missing logo', async () => {
    const { agent, sync } = await opened()
    const before = stored(sync)
    const size = [{ width: 1080, height: 1080 }]
    const refusals = [
      [{ pattern: 'nope', style: 'bold', sizes: size, content: WORDS }, 'list_patterns'],
      [{ pattern: 'big-number', style: 'bold', sizes: size, content: WORDS }, 'needs number'],
      [{ pattern: 'words-only', style: 'bold', frame: 'sq', content: WORDS }, 'isn’t empty'],
      [{ pattern: 'split', style: 'bold', sizes: size, content: { ...WORDS, photo: 'asset-card' } }, 'SVG file'],
      [{ pattern: 'words-only', style: 'bold', content: WORDS }, 'Give the sizes'],
      [{ pattern: 'app-icon', style: 'bold', sizes: size, content: { ...WORDS, logo: false } }, 'needs a logo'],
    ] as const
    for (const [args, says] of refusals) {
      const result = await agent.call('apply_pattern', { ...args })
      expect(result.isError).toBe(true)
      expect(textOf(result)).toContain(says)
    }
    expect(stored(sync)).toEqual(before)
  })
})
