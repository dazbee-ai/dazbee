// Consolidated pure unit tests for brand text, call sizing, pacing, font matching, accounts, looks, and colour rules.
import { setTimeout as sleep } from 'node:timers/promises'

import { describe, expect, it } from 'vitest'

import { newId } from '@dazbee/db'
import type { BrandFacts, FontFamily, FullRead } from '@dazbee/schema'

import { matchFont } from './brand-kit/font-match.ts'
import { brandText } from './brand-text.ts'
import { callSize, pictureLimits, shapeOf } from './call-size.ts'
import { matchPage, scanAccounts, siteAccounts } from './features/brand-accounts.ts'
import { carriedOff } from './features/brand-kit-looks.ts'
import {
  backdropStrengths,
  type Design,
  designsOf,
  keptLooks,
  strengthOf,
  weightOf,
  whereUsed,
} from './features/brand-looks.ts'
import type { BuiltLook } from './features/brand-scan-looks.ts'
import { type ColourRule, freeColours, strictColours } from './features/look-colours.ts'
import type { PageResult } from './functions/ad-library.ts'
import { pace } from './pacing.ts'
import { testKit } from './test-kit.ts'

describe('brandText', () => {
  const FACTS: BrandFacts = { name: 'Sleepy Owl', colors: ['#1B1B1B', '#F2C94C'], fonts: ['Poppins'], voice: '' }

  it('orders facts, core, and looks by paid-ad share and respects custom voice override', () => {
    const text = brandText(FACTS, testKit())
    expect(text).toContain("The brand's facts:\n- Name: Sleepy Owl")
    expect(text).toContain('- Product lines: Cold brew packs (physical)')
    expect(text).toContain('- Pack studio (mostly ads, 80% of its paid ads): Pack studio: one pack on a flat colour.')
    expect(text.indexOf('Name:')).toBeLessThan(text.indexOf('In one line:'))
    expect(text.indexOf('- Pack studio')).toBeLessThan(text.indexOf('- Text cards'))

    const overridden = brandText({ ...FACTS, voice: 'Calm and dry.' }, testKit())
    expect(overridden).toContain('- Voice: Calm and dry.')
    expect(overridden).not.toMatch(/How it sounds|Its own lines|Wake up slow/)
  })

  it('omits empty/missing kit parts and truncates cleanly at whole-line bounds', () => {
    expect(brandText(FACTS, null)).not.toMatch(/What the brand is like|looks/)
    expect(brandText({ name: '', colors: [], fonts: [], voice: '' }, null)).toBe('')

    const summary = testKit()
    summary.core.offers_seen = []
    summary.core.audience = ''
    expect(brandText(FACTS, summary)).not.toMatch(/Offers seen|Audience/)

    summary.core.positioning = 'x'.repeat(900)
    const bounded = brandText(FACTS, summary, 400)
    expect(bounded.length).toBeLessThanOrEqual(400)
    expect(bounded).toContain('- Name: Sleepy Owl')
    expect(bounded).not.toContain('xxx')
    expect(bounded.endsWith('\n')).toBe(false)
  })
})

describe('callSize & pictureLimits & shapeOf', () => {
  it('computes canonical aspect sizes, clamps extreme ratios, and keeps bounds multiples of 16', () => {
    expect(callSize({ width: 1080, height: 1080 })).toEqual({ width: 1024, height: 1024 })
    expect(callSize({ width: 1080, height: 1920 })).toEqual({ width: 768, height: 1360 })
    expect(callSize({ width: 1500, height: 500 })).toEqual({ width: 1776, height: 592 })
    expect(callSize({ width: 728, height: 90 })).toEqual({ width: 1776, height: 592 })

    const limits = pictureLimits('seedream-5.5')
    for (const [width, height] of [
      [100, 100],
      [100, 2400],
      [1080, 1350],
      [3000, 333],
      [2400, 2400],
    ] as const) {
      const size = callSize({ width, height }, limits)
      const ratio = Math.min(3, Math.max(1 / 3, width / height))
      expect(size.width % 16).toBe(0)
      expect(size.height % 16).toBe(0)
      expect(size.width * size.height).toBeGreaterThanOrEqual(limits.minPixels)
      expect(size.width * size.height).toBeLessThanOrEqual(limits.maxPixels)
      expect(Math.max(size.width, size.height)).toBeLessThanOrEqual(limits.maxSide)
      expect(Math.abs(size.width / size.height / ratio - 1)).toBeLessThan(0.03)
    }

    const raised = callSize(
      { width: 1000, height: 1000 },
      { minPixels: 2_000_000, maxPixels: 4_000_000, maxSide: 3840 },
    )
    expect(raised.width * raised.height).toBeGreaterThanOrEqual(2_000_000)
    expect(raised.width).toBe(raised.height)
  })

  it('gives unknown models the safe intersection of listed limits and formats shape labels', () => {
    expect(pictureLimits('gpt-image-2.5-sunburst')).toEqual({ minPixels: 655_360, maxPixels: 8_294_400, maxSide: 3840 })
    const unknown = pictureLimits('a-new-model')
    for (const model of ['gpt-image-2.5-sunburst', 'seedream-5.5', 'muse-image-1.0']) {
      expect(unknown.minPixels).toBeGreaterThanOrEqual(pictureLimits(model).minPixels)
      expect(unknown.maxPixels).toBeLessThanOrEqual(pictureLimits(model).maxPixels)
    }
    expect(shapeOf({ width: 1080, height: 1080 })).toBe('square')
    expect(shapeOf({ width: 1080, height: 1350 })).toBe('portrait 4:5')
    expect(shapeOf({ width: 1920, height: 1080 })).toBe('landscape 16:9')
    expect(shapeOf({ width: 1200, height: 628 })).toBe('landscape 1.91:1')
  })
})

describe('pace', () => {
  it('enforces per-minute limits with abort support and never blocks when unlimited', async () => {
    const key = `seller-${newId()}`
    const signal = new AbortController().signal
    await pace(key, 2, signal)
    await pace(key, 2, signal)
    const controller = new AbortController()
    let started = false
    const third = pace(key, 2, controller.signal).then(() => (started = true))
    await sleep(25)
    expect(started).toBe(false)
    controller.abort(new Error('cancelled'))
    await expect(third).rejects.toThrow('cancelled')
    await pace(`seller-${newId()}`, undefined, signal)
  })
})

describe('matchFont', () => {
  const google = (
    family: string,
    category: string,
    rank: number,
    min: number,
    max: number,
    scripts = ['Latn'],
  ): FontFamily => ({
    family,
    source: 'google',
    category,
    rank,
    scripts,
    faces: [
      { id: `${family}-n`, family, weight: 400, weights: { min, max }, style: 'normal', source: 'google', byteSize: 1 },
    ],
  })

  const CATALOG: FontFamily[] = [
    google('Noto Sans Arabic', 'sans-serif', 1, 100, 900, ['Arab']),
    google('Roboto', 'sans-serif', 2, 100, 900),
    google('Inter', 'sans-serif', 5, 100, 900),
    google('Roboto Mono', 'monospace', 20, 100, 700),
    google('Merriweather', 'serif', 25, 300, 900),
    google('Space Grotesk', 'sans-serif', 150, 300, 700),
    google('Hanken Grotesk', 'sans-serif', 200, 100, 900),
    {
      family: 'Proxima Nova',
      source: 'upload',
      category: null,
      faces: [{ id: 'own', family: 'Proxima Nova', weight: 400, style: 'normal', source: 'upload', byteSize: 1 }],
    },
  ]

  it('matches exact catalog/uploaded families and explicit fallbacks', () => {
    expect(matchFont(['Inter var', 'sans-serif'], [], CATALOG)).toEqual({
      site: 'Inter var',
      family: 'Inter',
      match: 'same',
    })
    expect(matchFont(['proxima nova', 'sans-serif'], [], CATALOG)).toEqual({
      site: 'proxima nova',
      family: 'Proxima Nova',
      match: 'same',
    })
    expect(matchFont(['Graphik', 'Helvetica Neue', 'Roboto', 'sans-serif'], [], CATALOG)).toEqual({
      site: 'Graphik',
      family: 'Roboto',
      match: 'fallback',
    })
  })

  it('picks closest by shared design word, weights, and category, excluding non-Latin and empty stacks', () => {
    expect(matchFont(['Aperture Grotesk', 'sans-serif'], [300, 700], CATALOG)).toMatchObject({
      family: 'Space Grotesk',
      match: 'closest',
    })
    expect(matchFont(['Aperture Grotesk', 'sans-serif'], [200, 800], CATALOG)).toMatchObject({
      family: 'Hanken Grotesk',
    })
    expect(matchFont(['GT America Mono'], [], CATALOG)).toMatchObject({ family: 'Roboto Mono', match: 'closest' })
    expect(matchFont(['Circular Std', 'sans-serif'], [], CATALOG)).toMatchObject({ family: 'Roboto' })
    expect(matchFont([], [], CATALOG)).toBeNull()
    expect(matchFont(['emoji'], [], CATALOG)).toBeNull()
    expect(matchFont(['Inter'], [], [])).toBeNull()
  })
})

describe('brand-accounts', () => {
  const SLEEPY_OWL_PAGES: PageResult[] = [
    { pageId: '104760719103292', name: 'Sleepy Owl', igUsername: null, alias: 'dontsleepbroke', likes: 31 },
    { pageId: '1444121005849860', name: 'Sleepy owl', igUsername: null, alias: 'sleepyowlforbaby', likes: 1082 },
    {
      pageId: '631432006996993',
      name: 'Sleepy Owl Coffee',
      igUsername: 'sleepyowlcoffee',
      alias: 'sleepyowlcoffee',
      likes: 15757,
    },
    {
      pageId: '106877842131437',
      name: 'Sleepy Owl Devon',
      igUsername: 'sleepyowldevon',
      alias: 'sleepyowldevon',
      likes: 32728,
    },
  ]
  const ROCKETLANE_PAGES: PageResult[] = [
    { pageId: '100773121957190', name: 'Rocketlane', igUsername: 'rocketlanehq', alias: 'RocketlaneHQ', likes: 139 },
    { pageId: '160244567170404', name: 'Rocketlane PSA', igUsername: null, alias: 'RocketlanePSA', likes: 2 },
  ]

  it('extracts social accounts ignoring posts/sharers and resolves pages by IG, alias, or numeric id', () => {
    expect(
      siteAccounts([
        'https://www.instagram.com/p/DgcpEFRo4ri/',
        'https://www.facebook.com/sharer/sharer.php?u=https://brand.example',
        'https://instagram.com/brand.co/',
        'https://m.facebook.com/brandco',
        'https://www.linkedin.com/showcase/brand-co/',
        'not a link',
      ]),
    ).toEqual({
      instagram: { link: 'https://www.instagram.com/brand.co/', name: 'brand.co' },
      facebook: { link: 'https://www.facebook.com/brandco' },
      linkedin: { link: 'https://www.linkedin.com/showcase/brand-co/', name: 'brand-co' },
    })

    const matched = scanAccounts({
      links: ['https://www.instagram.com/sleepyowlcoffee', 'https://www.facebook.com/sleepyowlcoffee'],
      names: ['Sleepy Owl'],
      pages: SLEEPY_OWL_PAGES,
      corrected: {},
    })
    expect(matched).toMatchObject({ instagram: 'sleepyowlcoffee', pageId: '631432006996993', searchPage: true })

    const numeric = scanAccounts({
      links: ['https://www.facebook.com/profile.php?id=61550000000000'],
      names: ['Sleepy Owl'],
      pages: SLEEPY_OWL_PAGES,
      corrected: {},
    })
    expect(numeric).toMatchObject({ pageId: '61550000000000', searchPage: false })
  })

  it('honours user corrections, refuses namesake matching for corrected pages, and ranks page matches', () => {
    const corrected = scanAccounts({
      links: ['https://www.instagram.com/sleepyowlcoffee', 'https://www.facebook.com/sleepyowlcoffee'],
      names: ['Sleepy Owl'],
      pages: SLEEPY_OWL_PAGES,
      corrected: { instagram: null, facebook: { link: 'https://www.facebook.com/sleepyowlindia' } },
    })
    expect(corrected).toMatchObject({ instagram: null, pageId: null, searchPage: true })

    expect(
      matchPage(SLEEPY_OWL_PAGES, { instagram: 'SleepyOwlCoffee', facebook: null, names: ['Sleepy Owl'] })?.pageId,
    ).toBe('631432006996993')
    expect(
      matchPage(ROCKETLANE_PAGES, { instagram: null, facebook: 'RocketlanePSA', names: ['Rocketlane'] })?.pageId,
    ).toBe('160244567170404')
    expect(matchPage(SLEEPY_OWL_PAGES, { instagram: null, facebook: null, names: ['Sleepy Owl'] })?.pageId).toBe(
      '1444121005849860',
    )
    expect(
      matchPage([{ pageId: '1', name: '…', igUsername: '_', alias: '-', likes: 5 }], {
        instagram: '.',
        facebook: '!',
        names: ['—'],
      }),
    ).toBeNull()
  })
})

describe('brand-looks, carriedOff & look-colours', () => {
  const ad = (name: string, source: 'meta' | 'instagram' | 'linkedin', daysRunning: number | null = null) => ({
    name,
    source,
    daysRunning,
  })

  const readOf = (backdrop: string, hex?: string): FullRead => ({
    picture_kind: 'flat graphic',
    purpose: 'offer',
    backdrop,
    colours: hex ? [{ hex, role: 'Backdrop' }] : [],
    colour_scheme: 'brand colours only',
    texts: [],
    layout: '',
    devices: [],
    ad_parts: [],
    product: '',
    imagery: '',
    mood: '',
    slides: { each: [], same_across: '' },
  })

  const lead = (name: string, source: 'meta' | 'instagram', days: number) => ({
    name,
    source,
    daysRunning: days,
    fullRead: readOf('a pale cream', '#FAF5EB'),
  })
  const design = (
    name: string,
    source: 'meta' | 'instagram',
    days: number,
    repeats = 0,
  ): Design<ReturnType<typeof lead>> => {
    const leadAd = lead(name, source, days)
    return { lead: leadAd, repeats: Array.from({ length: repeats }, () => leadAd), varies: [] }
  }
  const grouped = (name: string) => ({ name, what_makes_it: '', tells_apart: '', examples: [], members: [] })

  it('weighs ads, deduplicates families by heaviest version, and filters looks >= 3 with banker rounding', () => {
    expect([
      weightOf(ad('a', 'meta', 0)),
      weightOf(ad('b', 'meta', 90)),
      weightOf(ad('c', 'meta', 365)),
      weightOf(ad('d', 'instagram', 400)),
    ]).toEqual([1, 3, 5, 1])

    const ads = [ad('post', 'instagram'), ad('short', 'meta', 10), ad('long', 'meta', 200), ad('alone', 'meta', 50)]
    expect(
      designsOf(ads, [{ members: [1, 2, 3], varies: ['colours'], note: 'one' }]).map((d) => [
        d.lead.name,
        d.repeats.map((r) => r.name),
      ]),
    ).toEqual([
      ['long', ['short', 'post']],
      ['alone', []],
    ])

    const designs = [
      design('a1', 'meta', 180, 2),
      design('a2', 'meta', 0),
      design('a3', 'instagram', 0),
      design('a4', 'meta', 90),
      design('b1', 'instagram', 0),
      design('b2', 'instagram', 0),
      design('b3', 'instagram', 0),
      design('c1', 'meta', 45),
      design('c2', 'meta', 45),
    ]
    const placed = new Map([
      [0, { look: 'A', fit: 2 }],
      [1, { look: 'A', fit: 3 }],
      [2, { look: 'A', fit: 3 }],
      [3, { look: 'A', fit: 3 }],
      [4, { look: 'B', fit: 1 }],
      [5, { look: 'B', fit: 1 }],
      [6, { look: 'B', fit: 1 }],
      [7, { look: 'C', fit: 3 }],
      [8, { look: 'C', fit: 3 }],
    ])
    const looks = keptLooks([grouped('A'), grouped('B'), grouped('C')], designs, placed)
    expect(looks.map((l) => l.grouped.name)).toEqual(['A', 'B'])
    expect(looks[0]?.members.map((m) => m.lead.name)).toEqual(['a1', 'a4', 'a2', 'a3'])
    expect([looks[0]?.share, looks[0]?.whereUsed, looks[1]?.whereUsed]).toEqual([0.77, 'mostly ads', 'posts only'])

    // Banker's rounding on 3/24 = 0.125 -> 0.12
    const posts24 = Array.from({ length: 24 }, (_, i) => design(`p${i}`, 'instagram', 0))
    const rounded = keptLooks(
      [grouped('A'), grouped('B')],
      posts24,
      new Map(posts24.map((_, i) => [i, { look: i < 3 ? 'A' : 'B', fit: 3 }])),
    )
    expect(rounded.map((l) => l.share)).toEqual([0.12, 0.88])
    expect([whereUsed(0.5, 0.5, 3, 0), whereUsed(0.2, 0.4, 3, 3), whereUsed(0.3, 0.2, 3, 3)]).toEqual([
      'ads only',
      'mostly posts',
      'ads and posts',
    ])
    expect([strengthOf('#FAF5EB'), strengthOf('#111111'), strengthOf('#E53935'), strengthOf('#8A8A8A')]).toEqual([
      'pale tint',
      'deep',
      'saturated',
      'mid tone',
    ])
    expect(backdropStrengths([readOf('a photo of a kitchen'), readOf('deep navy #0B1A3A')])).toEqual({
      'a photo': 1,
      deep: 1,
    })
  })

  it('carries switched-off looks over only when majority of surviving ads stay together, and formats colour lines', () => {
    const built = (id: string, designs: string[][]): Pick<BuiltLook, 'look' | 'stored'> => {
      const members = designs.map(([l = '', ...r]) => ({
        lead: { pastAdId: l },
        repeats: r.map((pastAdId) => ({ pastAdId })),
      }))
      return { look: { members }, stored: { id } } as unknown as Pick<BuiltLook, 'look' | 'stored'>
    }
    const off = ['a', 'b', 'c'].map((id) => ({ id, lookId: 'old' }))
    expect(carriedOff(off, [built('new', [['c', 'a'], ['b']])])).toEqual({ off: ['new'], backOn: [] })
    const split = ['a', 'b', 'c', 'd'].map((id) => ({ id, lookId: 'old' }))
    expect(carriedOff(split, [built('one', [['a'], ['b']]), built('two', [['c'], ['d']])])).toEqual({
      off: [],
      backOn: ['old'],
    })

    const rule = (colour_source: ColourRule['colour_source']): ColourRule => ({
      colour_source,
      colour_recipe: { most_common: 'backdrop in pack colour', items: 9, other_ways: [] },
      colour_sets: [
        { backdrop: '#FFE14D', second_tone: '#F2C200', headline: '#1A1A1A', body_text: '#1A1A1A', accent: '#E8412C' },
      ],
    })
    const READ = { colours: [{ hex: '#7A1F3D', role: 'backdrop' }] }
    expect(strictColours(rule('the product'), READ, true)).toContain("takes this product's main colour")
    expect(strictColours(rule('the product'), READ, false)).toContain("the brand's fixed colours")
    expect(strictColours(rule('a set the brand rotates'), READ, true)).toContain('#FFE14D')
    expect(strictColours(rule("the photo's scene"), READ, true)).toContain("new scene's own colours")
    expect(freeColours(rule('the product'), true)).toMatch(/by the style's recipe: backdrop in pack colour$/)
    expect(freeColours(rule('a set the brand rotates'), true)).toContain('#FFE14D')
  })
})
