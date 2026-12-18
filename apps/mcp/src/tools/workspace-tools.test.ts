import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'

import { GOOGLE_FONTS } from '@dazbee/fonts/google'
import { SIZE_CHANNELS, SIZE_PRESETS } from '@dazbee/schema'

import { AD_KINDS } from '../ad-kinds.ts'
import { CHECK } from '../plans.ts'
import { type TestClient, type TestServer, testServer, textOf } from '../test-client.ts'
import { TEST_NEXT_SCAN_AT, TEST_WAITING_SCAN } from '../test-scans-api.ts'

interface Source {
  url: string
  read: string
}
interface PairedFont {
  family: string
  weight: number
}
interface KeepClear {
  platform: string
  edges: { top: number; bottom: number; left: number; right: number }
  notches: { x: number; y: number; width: number; height: number }[]
  sources: Source[]
}
interface SizeRules {
  offered: string[]
  text: { smallest: number; body: number; headline: number }
  margin: number
  keepClear: KeepClear[]
  facts: { says: string; sources: Source[] }[]
  fonts: { heading: PairedFont; body: PairedFont }[]
  kind?: { name: string }
  plan?: string
}
interface ChannelRules {
  sizes: { name: string; size: string; keepClear: KeepClear[] }[]
  facts: { says: string; sources: Source[] }[]
}

let shared: TestServer
let sharedAgent: TestClient
let server: TestServer | undefined

beforeAll(async () => {
  shared = testServer({ limits: { callsBurst: 1000 } })
  sharedAgent = await shared.connect(shared.api.addAccess().token())
})

afterEach(async () => {
  await server?.endpoint.close()
  server = undefined
})

afterAll(async () => {
  await shared.endpoint.close()
})

async function fresh(options?: Parameters<TestServer['api']['addAccess']>[0]) {
  const srv = testServer()
  server = srv
  return { srv, agent: await srv.connect(srv.api.addAccess(options).token()) }
}

const notesOf = (result: CallToolResult) =>
  result.content.slice(1).flatMap((block) => (block.type === 'text' ? [block.text] : []))

const texts = (result: CallToolResult) => result.content.map((block) => (block.type === 'text' ? block.text : ''))

function sourcesIn(value: unknown): Source[] {
  if (Array.isArray(value)) return value.flatMap(sourcesIn)
  if (typeof value !== 'object' || value === null) return []
  const own = Object.hasOwn(value, 'sources') ? (Reflect.get(value, 'sources') as Source[]) : []
  return [...own, ...Object.values(value).flatMap(sourcesIn)]
}

function googleHas({ family, weight }: PairedFont): boolean {
  const google = GOOGLE_FONTS.find((each) => each.family === family)
  if (!google) return false
  const axis = google.axes.find(({ tag }) => tag === 'wght')
  return axis ? axis.min <= weight && weight <= axis.max : google.faces.some((face) => face.weight === weight)
}

describe('list_brands, list_designs and list_assets', () => {
  it('lists brands, designs and assets (with query filter) and enforces brandIds scoping', async () => {
    expect(await sharedAgent.json('list_brands')).toEqual([
      { id: 'brand-summer', name: 'Summer sale' },
      { id: 'brand-winter', name: 'Winter' },
    ])
    expect(await sharedAgent.json('list_designs', { brand: 'brand-summer' })).toEqual([
      { id: 'design-launch', name: 'Launch', updated: '2026-11-20T10:30:00.000Z' },
    ])
    expect(await sharedAgent.json('list_assets', { brand: 'brand-summer' })).toEqual([
      { id: 'asset-logo', name: 'Logo', tags: ['logo'], type: 'image/svg+xml', width: 400, height: 120 },
      { id: 'asset-bottle', name: 'Bottle', tags: ['product', 'summer'], type: 'image/png', width: 1600, height: 2400 },
      { id: 'asset-mark', name: 'Mark', tags: ['brand'], type: 'image/png', width: 400, height: 400 },
      { id: 'asset-card', name: 'Card', tags: ['card'], type: 'image/svg+xml', width: 400, height: 300 },
    ])
    const found = (await sharedAgent.json('list_assets', { brand: 'brand-summer', query: 'product' })) as {
      id: string
    }[]
    expect(found.map(({ id }) => id)).toEqual(['asset-bottle'])

    const scoped = await shared.connect(shared.api.addAccess({ brandIds: ['brand-winter'] }).token())
    expect(await scoped.json('list_brands')).toEqual([{ id: 'brand-winter', name: 'Winter' }])
    const outside = await scoped.call('list_designs', { brand: 'brand-summer' })
    expect(outside.isError).toBe(true)
    expect(textOf(outside)).toBe('No such brand.')
  })

  it('refuses unknown, missing and path-like arguments cleanly', async () => {
    const noArgs = await sharedAgent.call('list_brands', { brand: 'brand-summer' })
    expect(noArgs.isError).toBe(true)
    expect(textOf(noArgs)).toBe('Unknown argument `brand` (list_brands takes none).')
    expect(textOf(await sharedAgent.call('list_designs', { brand: 'brand-summer', page: 2, sort: 'name' }))).toBe(
      'Unknown arguments `page`, `sort` (list_designs takes brand).',
    )
    expect(textOf(await sharedAgent.call('list_designs'))).toBe('`brand` is required.')
    const traversal = await sharedAgent.call('list_designs', { brand: '../admin' })
    expect(traversal.isError).toBe(true)
    expect(textOf(traversal)).toContain('`brand`')
  })
})

describe('create_design', () => {
  it('makes a design with next-step guidance and rejects a blank name', async () => {
    const { srv, agent } = await fresh()
    const result = await agent.call('create_design', { brand: 'brand-winter', name: 'Holiday ad' })
    expect(result.isError).toBeFalsy()
    const made = JSON.parse(textOf(result)) as { id: string }
    expect(made).toEqual({ id: made.id, name: 'Holiday ad' })
    expect(srv.api.designsOf('brand-winter').map(({ id }) => id)).toContain(made.id)
    expect(notesOf(result)[0]).toMatch(/open_design.*ad_rules/)
    const blank = await agent.call('create_design', { brand: 'brand-winter', name: '   ' })
    expect(blank.isError).toBe(true)
    expect(textOf(blank)).toMatch(/^`name`: /)
  })

  it('tells a view access’s refusal (403) as a tool error without creating anything', async () => {
    const { srv, agent } = await fresh({ writes: false })
    const result = await agent.call('create_design', { brand: 'brand-winter', name: 'Holiday ad' })
    expect(result.isError).toBe(true)
    expect(textOf(result)).toMatch(/may only view designs/)
    expect(srv.api.designsOf('brand-winter')).toHaveLength(1)
  })
})

describe('add_image', () => {
  it('adds an image from a URL with or without name/tags and validates tag length', async () => {
    const { srv, agent } = await fresh()
    const added = await agent.json('add_image', {
      brand: 'brand-winter',
      link: 'https://shop.example/boots.png',
      name: 'Boots',
      tags: ['product'],
    })
    expect(added).toEqual({
      id: 'asset-from-url-1',
      name: 'Boots',
      tags: ['product'],
      type: 'image/png',
      width: 640,
      height: 480,
    })
    await agent.json('add_image', { brand: 'brand-winter', link: 'https://shop.example/boots.png' })
    expect(srv.api.addedFromUrl()).toEqual([
      { brandId: 'brand-winter', url: 'https://shop.example/boots.png', name: 'Boots', tags: ['product'] },
      { brandId: 'brand-winter', url: 'https://shop.example/boots.png' },
    ])
    const longTag = await agent.call('add_image', {
      brand: 'brand-winter',
      link: 'https://a.example/a.png',
      tags: ['x'.repeat(41)],
    })
    expect(longTag.isError).toBe(true)
    expect(textOf(longTag)).toMatch(/^`tags.0`: /)
  })

  it('relays private-link SSRF refusals and enforces view-only and brand-scope boundaries', async () => {
    const { srv, agent } = await fresh()
    const ssrf = await agent.call('add_image', { brand: 'brand-winter', link: 'https://inside.example/a.png' })
    expect(ssrf.isError).toBe(true)
    expect(textOf(ssrf)).toBe(
      'Dazbee fetches only from public websites, and inside.example is a private or local address.',
    )
    const viewOnly = await srv.connect(srv.api.addAccess({ writes: false }).token())
    const refused = await viewOnly.call('add_image', { brand: 'brand-winter', link: 'https://shop.example/boots.png' })
    expect(refused.isError).toBe(true)
    expect(textOf(refused)).toMatch(/may only view designs, so it can’t add an image/)
    const scoped = await srv.connect(srv.api.addAccess({ brandIds: ['brand-winter'] }).token())
    expect(
      textOf(await scoped.call('add_image', { brand: 'brand-summer', link: 'https://shop.example/boots.png' })),
    ).toBe('No such brand.')
    expect(srv.api.addedFromUrl()).toEqual([])
  })
})

describe('upload_image', () => {
  it('returns one-time upload links with raster and SVG byte caps, rejecting bad types and missing names', async () => {
    const { srv, agent } = await fresh()
    const result = await agent.call('upload_image', {
      brand: 'brand-winter',
      name: 'Studio shot',
      type: 'image/jpeg',
      tags: ['product'],
    })
    expect(JSON.parse(textOf(result))).toEqual({
      link: 'https://app.test/uploads/test-token-1',
      expires: '2026-11-21T00:10:00.000Z',
      maxBytes: 31_457_280,
      send: "curl -sS -T '<path of the file>' 'https://app.test/uploads/test-token-1'",
    })
    expect(notesOf(result)[0]).toMatch(/^Send the file once, within 10 minutes: its answer is the image/)
    expect(
      await agent.json('upload_image', { brand: 'brand-winter', name: 'Logo', type: 'image/svg+xml' }),
    ).toMatchObject({ maxBytes: 5_000_000 })
    expect(srv.api.uploadLinks()).toEqual([
      { brandId: 'brand-winter', contentType: 'image/jpeg', name: 'Studio shot', tags: ['product'] },
      { brandId: 'brand-winter', contentType: 'image/svg+xml', name: 'Logo' },
    ])
    const gif = await agent.call('upload_image', { brand: 'brand-winter', name: 'Shot', type: 'image/gif' })
    expect(gif.isError).toBe(true)
    expect(textOf(gif)).toMatch(/^`type`: /)
    expect(textOf(await agent.call('upload_image', { brand: 'brand-winter', type: 'image/png' }))).toBe(
      '`name` is required.',
    )
  })

  it('enforces view-only refusal and brand-scope isolation without creating upload links', async () => {
    const { srv, agent: viewOnly } = await fresh({ writes: false })
    const refused = await viewOnly.call('upload_image', { brand: 'brand-winter', name: 'Shot', type: 'image/png' })
    expect(refused.isError).toBe(true)
    expect(textOf(refused)).toMatch(/may only view designs, so it can’t upload an image/)
    const scoped = await srv.connect(srv.api.addAccess({ brandIds: ['brand-winter'] }).token())
    expect(textOf(await scoped.call('upload_image', { brand: 'brand-summer', name: 'Shot', type: 'image/png' }))).toBe(
      'No such brand.',
    )
    expect(srv.api.uploadLinks()).toEqual([])
  })
})

describe('brand_from_website', () => {
  it('starts a scan with a link or existing website, returns completed status, and refuses same-day re-scan', async () => {
    const { srv, agent } = await fresh()
    const started = await agent.call('brand_from_website', { brand: 'brand-summer', link: 'summer.example' })
    expect(started.isError).toBeFalsy()
    expect(JSON.parse(textOf(started))).toEqual({
      state: 'waiting',
      stages: { site: 'waiting', core: 'waiting' },
      failure: null,
      startedAt: '2026-11-22T10:00:00.000Z',
      endedAt: null,
      nextScanAt: TEST_NEXT_SCAN_AT,
    })
    expect(notesOf(started)[0]).toContain('Call brand_from_website again for this brand')
    expect((await agent.call('brand_from_website', { brand: 'brand-winter' })).isError).toBeFalsy()
    expect(srv.api.scans.started).toEqual([
      { brandId: 'brand-summer', website: 'summer.example' },
      { brandId: 'brand-winter' },
    ])

    srv.api.scans.latest.set('brand-winter', {
      ...TEST_WAITING_SCAN,
      state: 'done',
      stages: [
        { stage: 'site', state: 'done' },
        { stage: 'core', state: 'done' },
      ],
      endedAt: '2026-11-22T10:01:00.000Z',
    })
    const done = await agent.call('brand_from_website', { brand: 'brand-winter' })
    expect(JSON.parse(textOf(done))).toMatchObject({ state: 'done', stages: { site: 'done', core: 'done' } })
    expect(notesOf(done)[0]).toContain('The scan is done')
    const again = await agent.call('brand_from_website', { brand: 'brand-winter', link: 'winter.example' })
    expect(again.isError).toBe(true)
    expect(textOf(again)).toContain(`next scan may start at ${TEST_NEXT_SCAN_AT}`)
    expect(srv.api.scans.started).toHaveLength(2)
  })

  it('handles failed scan retry, missing website, scans-off state, and view-only refusal', async () => {
    const { srv, agent } = await fresh()
    await agent.call('brand_from_website', { brand: 'brand-winter' })
    srv.api.scans.latest.set('brand-winter', {
      ...TEST_WAITING_SCAN,
      state: 'failed',
      stages: [
        { stage: 'site', state: 'failed' },
        { stage: 'core', state: 'failed' },
      ],
      failure: 'site',
    })
    const failed = await agent.call('brand_from_website', { brand: 'brand-winter' })
    expect(JSON.parse(textOf(failed))).toMatchObject({ state: 'failed', failure: 'site' })
    expect(notesOf(failed)[0]).toContain('Dazbee couldn’t read the site')
    const retried = await agent.call('brand_from_website', { brand: 'brand-winter', link: 'winter.example' })
    expect(JSON.parse(textOf(retried))).toMatchObject({ state: 'waiting' })
    expect(srv.api.scans.started).toHaveLength(2)

    expect(textOf(await agent.call('brand_from_website', { brand: 'brand-summer' }))).toBe(
      'Give the brand’s website, such as example.com.',
    )
    srv.api.scans.latest.set('brand-winter', { ...TEST_WAITING_SCAN, state: 'off', job: null, stages: [] })
    const off = await agent.call('brand_from_website', { brand: 'brand-winter' })
    expect(JSON.parse(textOf(off))).toMatchObject({ state: 'off' })
    expect(notesOf(off)[0]).toContain('Website scans are off')

    const viewOnly = await srv.connect(srv.api.addAccess({ writes: false }).token())
    const refused = await viewOnly.call('brand_from_website', { brand: 'brand-winter', link: 'northwind.example' })
    expect(refused.isError).toBe(true)
    expect(textOf(refused)).toMatch(/^This agent may only view designs, so it can’t scan the brand’s website/)
    expect(srv.api.scans.started).toHaveLength(2)
  })
})

describe('search_stock and add_stock', () => {
  it('searches Pixabay with/without filters, handles empty results, and validates query/colour', async () => {
    const { srv, agent } = await fresh()
    const result = await agent.call('search_stock', { query: 'red shoe', orientation: 'landscape', colour: 'red' })
    expect(result.isError).toBeFalsy()
    expect(JSON.parse(texts(result)[0] ?? '')).toEqual({
      source: 'Pixabay',
      photos: [
        {
          id: 101,
          preview: 'https://cdn.pixabay.com/photo/101_150.jpg',
          width: 1280,
          height: 853,
          photographer: 'Anna_K',
          tags: ['red shoe', 'sneaker'],
          page: 'https://pixabay.com/photos/101/',
        },
      ],
    })
    expect(texts(result)[1]).toMatch(/^Photos from Pixabay \(pixabay\.com\)\. add_stock saves one/)
    await agent.call('search_stock', { query: 'shoe' })
    expect(srv.api.stock.searches).toEqual([{ q: 'red shoe', orientation: 'landscape', colour: 'red' }, { q: 'shoe' }])
    expect(textOf(await agent.call('search_stock', { query: 'nothing' }))).toBe(
      'Pixabay has no photo for “nothing”; try fewer or other words, in English',
    )
    expect((await agent.call('search_stock', { query: 'shoe', colour: 'mauve' })).isError).toBe(true)
    expect((await agent.call('search_stock', { query: 'x'.repeat(101) })).isError).toBe(true)
  })

  it('saves stock photos, relays download failures, and enforces view-only, rate-limit and stock-off states', async () => {
    const { srv, agent } = await fresh()
    const saved = await agent.call('add_stock', { brand: 'brand-winter', id: 101 })
    expect(saved.isError).toBeFalsy()
    expect(JSON.parse(texts(saved)[0] ?? '')).toEqual({
      id: 'asset-stock-101',
      name: 'Red shoe, sneaker',
      tags: ['stock', 'pixabay', 'anna_k'],
      type: 'image/jpeg',
      width: 1280,
      height: 853,
    })
    expect(texts(saved)[1]).toMatch(/^Saved from Pixabay\b.*place_asset/)
    expect(srv.api.stock.saved).toEqual([{ brandId: 'brand-winter', id: 101 }])
    expect(textOf(await agent.call('add_stock', { brand: 'brand-winter', id: 500 }))).toBe(
      'Dazbee couldn’t download Pixabay’s photo 500; try again in a moment, or pick another photo.',
    )
    expect(textOf(await agent.call('add_stock', { brand: 'brand-winter', id: '101' }))).toMatch(/^`id`: /)
    expect(textOf(await agent.call('search_stock', { query: 'busy' }))).toMatch(
      /^Dazbee has searched Pixabay as often as it may for now/,
    )

    const viewOnly = await srv.connect(srv.api.addAccess({ writes: false }).token())
    expect(textOf(await viewOnly.call('search_stock', { query: 'shoe' }))).toMatch(/may only view designs/)
    expect(textOf(await viewOnly.call('add_stock', { brand: 'brand-winter', id: 101 }))).toMatch(
      /may only view designs/,
    )
    expect(srv.api.stock.saved).toHaveLength(1)

    srv.api.stock.off = true
    expect(textOf(await agent.call('search_stock', { query: 'shoe' }))).toMatch(/^Stock photo search is off/)
    expect(textOf(await agent.call('add_stock', { brand: 'brand-winter', id: 101 }))).toMatch(
      /^Stock photo search is off/,
    )
  })
})

describe('list_fonts and ad_rules', () => {
  it('lists and filters brand/catalog fonts, refusing invalid categories and out-of-scope brands', async () => {
    expect(await sharedAgent.json('list_fonts', { brand: 'brand-summer' })).toEqual({
      families: [
        { family: 'Brand Serif', category: null, own: true, styles: { normal: '400, 700' } },
        { family: 'Inter', category: 'sans-serif', styles: { normal: '100–900', italic: '100–900' } },
        { family: 'Playfair Display', category: 'serif', styles: { normal: '400–900', italic: '400–900' } },
        { family: 'Bebas Neue', category: 'display', styles: { normal: '400' } },
      ],
      more: 0,
    })
    const byQuery = (await sharedAgent.json('list_fonts', { brand: 'brand-summer', query: 'PLAY' })) as {
      families: { family: string }[]
    }
    expect(byQuery.families.map(({ family }) => family)).toEqual(['Playfair Display'])
    const byCat = (await sharedAgent.json('list_fonts', { brand: 'brand-summer', category: 'display' })) as {
      families: { family: string }[]
    }
    expect(byCat.families.map(({ family }) => family)).toEqual(['Bebas Neue'])

    const scoped = await shared.connect(shared.api.addAccess({ brandIds: ['brand-winter'] }).token())
    expect(textOf(await scoped.call('list_fonts', { brand: 'brand-winter', category: 'script' }))).toMatch(
      /^`category`: /,
    )
    expect(textOf(await scoped.call('list_fonts', { brand: 'brand-summer' }))).toBe('No such brand.')
  })

  it('advises representative ad sizes with text scales, margins and platform keep-clear zones', async () => {
    const story = (await sharedAgent.json('ad_rules', { size: '1080x1920' })) as SizeRules
    expect(story.offered).toEqual(['meta: story', 'tiktok-youtube: tiktok-video', 'tiktok-youtube: youtube-shorts'])
    expect(story.text).toEqual({ smallest: 33, body: 50, headline: 99 })
    expect(story.margin).toBe(65)
    expect(story.keepClear.map(({ platform }) => platform)).toEqual(['Meta', 'YouTube', 'TikTok'])
    expect(story.keepClear[0]?.edges).toEqual({ top: 269, bottom: 672, left: 65, right: 65 })

    const square = (await sharedAgent.json('ad_rules', { size: '1080×1080' })) as SizeRules
    expect(square.keepClear[0]?.notches).toEqual([{ x: 534, y: 0, width: 546, height: 105 }])
    const link = (await sharedAgent.json('ad_rules', { size: '1200x628' })) as SizeRules
    expect(link.text).toEqual({ smallest: 37, body: 55, headline: 110 })
    expect(link.keepClear).toEqual([])
    const banner = (await sharedAgent.json('ad_rules', { size: '300x250' })) as SizeRules
    expect(banner.keepClear[0]?.notches).toEqual([{ x: 224, y: 0, width: 76, height: 15 }])
    const thin = (await sharedAgent.json('ad_rules', { size: '320x50' })) as SizeRules
    expect(thin.text).toEqual({ smallest: 11, body: 17, headline: 22 })
  })

  it('advises channels, cites https sources for all presets, validates Google Fonts pairings, plans, and bad args', async () => {
    const google = (await sharedAgent.json('ad_rules', { channel: 'google' })) as ChannelRules
    expect(google.sizes.map(({ name, size }) => `${name} ${size}`)).toEqual(
      SIZE_PRESETS.filter((p) => p.channel === 'google').map(({ id, width, height }) => `${id} ${width}x${height}`),
    )
    const answers = [
      ...(await Promise.all(SIZE_CHANNELS.map((channel) => sharedAgent.json('ad_rules', { channel })))),
      ...(await Promise.all(
        SIZE_PRESETS.map(({ width, height }) => sharedAgent.json('ad_rules', { size: `${width}x${height}` })),
      )),
    ] as (SizeRules | ChannelRules)[]
    for (const answer of answers) {
      for (const figure of [...answer.facts, ...('keepClear' in answer ? answer.keepClear : [])])
        expect(figure.sources.length).toBeGreaterThan(0)
      for (const source of sourcesIn(answer)) {
        expect(source.url).toMatch(/^https:\/\//)
        expect(source.read).toMatch(/^(by )?\d{4}-\d{2}-\d{2}$/)
      }
    }

    for (const kind of AD_KINDS) {
      const rules = (await sharedAgent.json('ad_rules', { size: '300x250', kind })) as SizeRules
      expect(rules.fonts.length).toBeGreaterThan(0)
      for (const { heading, body } of rules.fonts) {
        expect(googleHas(heading), `${kind}: ${heading.family} ${heading.weight}`).toBe(true)
        expect(googleHas(body), `${kind}: ${body.family} ${body.weight}`).toBe(true)
      }
    }
    const alone = (await sharedAgent.json('ad_rules', { plan: 'make_ad' })) as { plan: string }
    expect(alone.plan).toContain('create_design')
    expect(alone.plan.endsWith(CHECK)).toBe(true)
    const withSize = (await sharedAgent.json('ad_rules', { size: '1080x1080', plan: 'review_frames' })) as SizeRules
    expect(withSize.plan).toContain('check_frame')

    expect(textOf(await sharedAgent.call('ad_rules', { size: '1080x1080', channel: 'meta' }))).toMatch(
      /size or a channel, not both/,
    )
    expect(textOf(await sharedAgent.call('ad_rules', { kind: 'sale' }))).toMatch(/size, a channel or a plan/)
    expect(textOf(await sharedAgent.call('ad_rules', { size: 'story' }))).toMatch(/`size`/)
    expect(textOf(await sharedAgent.call('ad_rules', { size: '9000x9000' }))).toMatch(/at most 8000 px/)
  })
})
