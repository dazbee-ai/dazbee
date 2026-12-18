import { describe, expect, it } from 'vitest'

import { MAX_SECTION_TITLE } from './board.ts'
import { parseDesign } from './design.ts'
import {
  belowAll,
  blankDesign,
  coverFrame,
  FRAME_GAP,
  frameIdOf,
  framesOf,
  freeSpot,
  NEW_FRAME_FILLS,
  newFramePosition,
} from './frames.ts'
import {
  ALL_PLATFORMS,
  isNineBySixteen,
  SAFE_ZONES,
  SAFE_ZONES_OF_OTHER_RATIOS,
  safeZoneBands,
  type SafeZoneChoice,
  safeZoneOver,
  safeZonesOf,
} from './safe-zones.ts'
import {
  Connector,
  connectorsOf,
  connectorsTouching,
  framesInSection,
  Section,
  sectionBox,
  sectionOf,
  sectionsByPlace,
  sectionsOf,
} from './sections.ts'
import { BLANK_SIZE, presetOf, shapeOf, SIZE_CHANNELS, SIZE_PRESETS, sizeIssue, sizeProblem } from './sizes.ts'

const frame = (pageId: string, order: string, x = 0, y = 0, more: Record<string, unknown> = {}) => ({
  pageId,
  name: 'F',
  width: 100,
  height: 50,
  x,
  y,
  fills: [],
  order,
  ...more,
})

const sectionedDesign = () => ({
  frames: {
    a: frame('p1', 'a0', 500, 0, { sectionId: 'top' }),
    b: frame('p1', 'a1', 700, 100, { sectionId: 'top' }),
    c: frame('p1', 'a2', 0, 300, { sectionId: 'left' }),
    loose: frame('p1', 'a3', 0, 0),
    astray: frame('p1', 'a4', 900, 900, { sectionId: 'far' }),
    away: frame('p2', 'a0', 0, 0, { sectionId: 'far' }),
  },
  sections: {
    left: { pageId: 'p1', title: 'Left', order: 'a1' },
    top: { pageId: 'p1', title: 'Top', order: 'a2' },
    empty: { pageId: 'p1', title: 'Empty', order: 'a0' },
    far: { pageId: 'p2', title: 'Far', order: 'a0' },
  },
  connectors: {
    ab: { pageId: 'p1', from: 'a', to: 'b', order: 'a1' },
    toSection: { pageId: 'p1', from: 'loose', to: 'top', order: 'a0' },
    toEmpty: { pageId: 'p1', from: 'loose', to: 'empty', order: 'a2' },
    toGone: { pageId: 'p1', from: 'a', to: 'gone', order: 'a3' },
    acrossPages: { pageId: 'p1', from: 'a', to: 'away', order: 'a4' },
    onTwo: { pageId: 'p2', from: 'away', to: 'far', order: 'a0' },
  },
})

describe('sections & connectors', () => {
  it('validates Section titles (trimmed, 1..MAX_SECTION_TITLE) and Connector endpoints', () => {
    expect(Section.parse({ pageId: 'p1', title: 'Feed ads', order: 'a0' }).title).toBe('Feed ads')
    expect(Section.safeParse({ pageId: 'p1', title: '  Feed ads ', order: 'a0' }).success).toBe(false)
    expect(Section.safeParse({ pageId: 'p1', title: '   ', order: 'a0' }).success).toBe(false)
    expect(Section.safeParse({ pageId: 'p1', title: 'x'.repeat(MAX_SECTION_TITLE), order: 'a0' }).success).toBe(true)
    expect(Section.safeParse({ pageId: 'p1', title: 'x'.repeat(MAX_SECTION_TITLE + 1), order: 'a0' }).success).toBe(
      false,
    )
    expect(Connector.parse({ pageId: 'p1', from: 'a', to: 'b', order: 'a0' })).toEqual({
      pageId: 'p1',
      from: 'a',
      to: 'b',
      order: 'a0',
    })
    expect(Connector.safeParse({ pageId: 'p1', from: 'a', order: 'a0' }).success).toBe(false)
  })

  it('queries sections, framesInSection, and sectionOf scoped to matching pages', () => {
    const d = sectionedDesign()
    expect(sectionsOf(d, 'p1').map(([id]) => id)).toEqual(['left', 'top'])
    expect(sectionsOf(d, 'p2').map(([id]) => id)).toEqual(['far'])
    expect(sectionsOf({ frames: {}, sections: {} }, 'p1')).toEqual([])

    expect(framesInSection(d, 'top').map(([id]) => id)).toEqual(['a', 'b'])
    expect(framesInSection(d, 'empty')).toEqual([])
    expect(framesInSection(d, 'gone')).toEqual([])

    expect(sectionOf(d, 'a')).toBe('top')
    expect(sectionOf(d, 'loose')).toBeUndefined()
    expect(sectionOf(d, 'astray')).toBeUndefined()
    expect(sectionOf(d, 'gone')).toBeUndefined()
  })

  it('filters drawn connectorsOf and lists all connectorsTouching an id', () => {
    const d = sectionedDesign()
    expect(connectorsOf(d, 'p1').map(([id]) => id)).toEqual(['toSection', 'ab'])
    expect(connectorsOf(d, 'p2').map(([id]) => id)).toEqual(['onTwo'])
    expect(connectorsTouching(d, 'a').map(([id]) => id)).toEqual(['ab', 'toGone', 'acrossPages'])
    expect(connectorsTouching(d, 'top').map(([id]) => id)).toEqual(['toSection'])
    expect(connectorsTouching(d, 'nothing')).toEqual([])
  })

  it('computes sectionBox union and orders sectionsByPlace by top then left', () => {
    const d = sectionedDesign()
    expect(sectionBox(d, 'top')).toEqual({ x: 500, y: 0, width: 300, height: 150 })
    expect(sectionBox(d, 'empty')).toBeUndefined()
    expect(sectionsByPlace(d, 'p1').map(([id]) => id)).toEqual(['top', 'left'])

    d.frames.c = { ...d.frames.c, y: 0 }
    expect(sectionsByPlace(d, 'p1').map(([id]) => id)).toEqual(['left', 'top'])
    d.frames.c = { ...d.frames.c, x: 500 + FRAME_GAP, y: 0 }
    expect(sectionsByPlace(d, 'p1').map(([id]) => id)).toEqual(['top', 'left'])
  })
})

describe('frames & placement', () => {
  const at = (pageId: string, x: number, y: number, width: number, height: number) => ({
    ...frame(pageId, 'a0', x, y),
    width,
    height,
  })

  it('lists framesOf by order/id tie-break and selects coverFrame across non-empty pages', () => {
    const frames = {
      c: frame('p1', 'a2'),
      other: frame('p2', 'a0'),
      b2: frame('p1', 'a1'),
      a: frame('p1', 'a0'),
      b1: frame('p1', 'a1'),
    }
    expect(framesOf({ frames }, 'p1').map(([id]) => id)).toEqual(['a', 'b1', 'b2', 'c'])
    expect(framesOf({ frames }, 'p3')).toEqual([])

    const pages = { p2: { name: 'Two', order: 'a1' }, p1: { name: 'One', order: 'a0' } }
    expect(
      coverFrame({ pages, frames: { late: frame('p1', 'a1'), first: frame('p1', 'a0'), two: frames.other } })?.[0],
    ).toBe('first')
    expect(coverFrame({ pages, frames: { two: frames.other } })?.[0]).toBe('two')
    expect(coverFrame({ pages, frames: {} })).toBeUndefined()
  })

  it('places newFramePosition right of rightmost frame and belowAll below lowest on page', () => {
    expect(FRAME_GAP).toBe(200)
    expect(newFramePosition([])).toEqual({ x: 0, y: 0 })
    expect(
      newFramePosition([
        { x: 0, y: 40, width: 1080 },
        { x: 600, y: -300, width: 728 },
        { x: 1200, y: 90, width: 100 },
      ]),
    ).toEqual({ x: 1528, y: -300 })
    expect(
      newFramePosition([
        { x: 0, y: 10, width: 500 },
        { x: 400, y: 20, width: 100 },
      ]),
    ).toEqual({ x: 700, y: 10 })

    expect(
      belowAll(
        {
          wide: { pageId: 'p1', x: -50, y: 0, width: 100, height: 100 },
          low: { pageId: 'p1', x: 300, y: 200, width: 100, height: 400 },
          other: { pageId: 'p2', x: -900, y: 5000, width: 100, height: 100 },
        },
        'p1',
      ),
    ).toEqual({ x: -50, y: 600 + FRAME_GAP })
    expect(belowAll({ low: { pageId: 'p1', x: 0, y: 100, width: 100, height: 50 } }, 'p1', 900)).toEqual({
      x: 0,
      y: 1050,
    })
    expect(belowAll({ other: { pageId: 'p2', x: 40, y: 40, width: 100, height: 100 } }, 'p1')).toEqual({ x: 0, y: 0 })
  })

  it('finds freeSpot around overlapping frames and section boxes (except target section) with touching edges allowed', () => {
    const from = { x: 0, y: 0, width: 100, height: 100 }
    const size = { width: 100, height: 100 }
    expect(freeSpot({ frames: { below: at('p1', 300, 100, 100, 100) } }, 'p1', size, from)).toEqual({ x: 300, y: 0 })

    const stacked = {
      src: at('p1', 0, 0, 100, 100),
      first: at('p1', 350, 50, 100, 100),
      second: at('p1', 250, 300, 100, 100),
      right: at('p1', 400, 360, 100, 100),
      other: at('p2', 300, 550, 100, 100),
    }
    expect(freeSpot({ frames: stacked }, 'p1', size, from)).toEqual({ x: 300, y: 400 + FRAME_GAP })
    expect(
      freeSpot({ frames: { src: stacked.src, first: at('p1', 600, 50, 100, 100) } }, 'p1', size, from, undefined, 500),
    ).toEqual({ x: 600, y: 650 })

    const secFrames = {
      src: at('p1', 0, 0, 100, 100),
      top: { ...at('p1', 300, 0, 100, 100), sectionId: 'row' },
      bottom: { ...at('p1', 300, 500, 100, 100), sectionId: 'row' },
    }
    const sections = { row: { pageId: 'p1', order: 'a0' }, empty: { pageId: 'p1', order: 'a1' } }
    expect(freeSpot({ frames: secFrames, sections }, 'p1', size, from)).toEqual({ x: 300, y: 600 + FRAME_GAP })
    expect(freeSpot({ frames: secFrames, sections }, 'p1', size, from, 'row')).toEqual({ x: 300, y: 100 + FRAME_GAP })
  })

  it('resolves frameIdOf through deep nesting, handles loops/prototype keys, and builds valid blankDesign', () => {
    const d = {
      frames: { sq: frame('p1', 'a0'), two: frame('p2', 'a0') },
      nodes: {
        f: { parentId: 'sq' },
        g: { parentId: 'f' },
        a: { parentId: 'g' },
        x: { parentId: 'y' },
        y: { parentId: 'x' },
      },
    }
    expect([
      frameIdOf(d, 'a'),
      frameIdOf(d, 'two'),
      frameIdOf(d, 'missing'),
      frameIdOf(d, 'constructor'),
      frameIdOf(d, 'x'),
    ]).toEqual(['sq', 'two', undefined, undefined, undefined])

    const blank = blankDesign({ designId: 'd1', name: 'Blank' }, [
      { name: 'Feed square', width: 1080, height: 1080 },
      { name: 'Story and Reel', width: 1080, height: 1920 },
    ])
    expect(NEW_FRAME_FILLS).toEqual([])
    expect(blank.frames.f2).toMatchObject({ x: 1280, y: 0, order: 'a1', fills: [] })
    expect(parseDesign(blank).success).toBe(true)
  })
})

describe('sizes', () => {
  it('validates SIZE_PRESETS uniqueness, channel order, exact channel roster, and BLANK_SIZE', () => {
    expect(BLANK_SIZE).toMatchObject({ id: 'feed-square', width: 1080, height: 1080 })
    const ids = SIZE_PRESETS.map((p) => p.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const preset of SIZE_PRESETS) expect(sizeIssue(preset.width, preset.height), preset.id).toBeUndefined()

    const channels = SIZE_PRESETS.map((p) => p.channel)
    expect([...new Set(channels)]).toEqual([...SIZE_CHANNELS])
    expect(channels).toEqual([...channels].sort((a, b) => SIZE_CHANNELS.indexOf(a) - SIZE_CHANNELS.indexOf(b)))

    const byChannel = Object.fromEntries(
      SIZE_CHANNELS.map((ch) => [
        ch,
        SIZE_PRESETS.filter((p) => p.channel === ch).map((p) => `${p.id} ${p.width}×${p.height}`),
      ]),
    )
    expect(byChannel).toEqual({
      meta: ['feed-square 1080×1080', 'feed-portrait 1080×1350', 'story 1080×1920'],
      'tiktok-youtube': ['tiktok-video 1080×1920', 'youtube-thumbnail 1280×720', 'youtube-shorts 1080×1920'],
      'linkedin-x': ['link-image 1200×628', 'linkedin-square 1200×1200', 'linkedin-vertical 720×900'],
      pinterest: ['pin 1000×1500'],
      google: [
        'medium-rectangle 300×250',
        'leaderboard 728×90',
        'half-page 300×600',
        'large-rectangle 336×280',
        'large-mobile-banner 320×100',
        'mobile-leaderboard 320×50',
        'wide-skyscraper 160×600',
        'billboard 970×250',
      ],
    })
  })

  it('enforces sizeIssue and sizeProblem boundaries (50..8000 px, 12:1 ratio, whole pixels)', () => {
    expect([sizeIssue(50, 50), sizeIssue(8000, 8000), sizeIssue(600, 50), sizeIssue(50, 600)]).toEqual([
      undefined,
      undefined,
      undefined,
      undefined,
    ])
    expect([sizeIssue(49, 100), sizeIssue(100, 8001), sizeIssue(601, 50), sizeIssue(100.5, 200)]).toEqual([
      'short',
      'long',
      'ratio',
      'whole',
    ])
    expect(sizeProblem(1080, 1080)).toBeUndefined()
    expect(sizeProblem(100.5, 200)).toBe('a frame is a whole number of pixels')
    expect(sizeProblem(49, 100)).toBe("a frame's sides are at least 50 px")
    expect(sizeProblem(8001, 100)).toBe("a frame's sides are at most 8000 px")
    expect(sizeProblem(601, 50)).toBe('a frame is at most 12 times as long as it is wide')
  })

  it('matches presetOf precedence and draws exact shapeOf aspect-ratio boundaries', () => {
    expect([presetOf(728, 90)?.id, presetOf(1080, 1920)?.id, presetOf(90, 728), presetOf(1000, 1000)]).toEqual([
      'leaderboard',
      'story',
      undefined,
      undefined,
    ])
    expect([
      shapeOf(1750, 1000),
      shapeOf(1749, 1000),
      shapeOf(1051, 1000),
      shapeOf(1050, 1000),
      shapeOf(950, 1000),
      shapeOf(949, 1000),
      shapeOf(621, 1000),
      shapeOf(620, 1000),
    ]).toEqual(['wide', 'landscape', 'landscape', 'square', 'square', 'portrait', 'portrait', 'tall'])
  })
})

describe('safe-zones', () => {
  it('keeps official platform source URLs and read dates on all published safe zones', () => {
    const own: Record<string, RegExp> = {
      Meta: /^https:\/\/www\.facebook\.com\/business\//,
      YouTube: /^https:\/\/(support|services)\.google\.com\//,
      TikTok: /^https:\/\/(ads\.tiktok\.com|lf-tt4b\.tiktokcdn\.com)\//,
    }
    expect(SAFE_ZONES.map((z) => z.platform)).toEqual(['Meta', 'YouTube', 'TikTok'])
    for (const zone of [...SAFE_ZONES, ...SAFE_ZONES_OF_OTHER_RATIOS]) {
      expect(zone.sources.length).toBeGreaterThan(0)
      for (const src of zone.sources) {
        expect(src.url).toMatch(own[zone.platform] ?? /^$/)
        expect(src.read).toMatch(/^(by )?\d{4}-\d{2}-\d{2}$/)
      }
    }
  })

  it('detects 9:16 frames and lists matching safeZonesOf by aspect ratio', () => {
    expect([
      isNineBySixteen(1080, 1920),
      isNineBySixteen(750, 1334),
      isNineBySixteen(1080, 1350),
      isNineBySixteen(0, 0),
    ]).toEqual([true, true, false, false])

    const platforms = (w: number, h: number) =>
      safeZonesOf(w, h).map((z) => `${z.platform} ${z.size.width}x${z.size.height}`)
    expect(platforms(1080, 1920)).toEqual(['Meta 1440x2560', 'YouTube 1080x1920', 'TikTok 720x1280'])
    expect(platforms(300, 300)).toEqual(['YouTube 1080x1080'])
    expect(platforms(1280, 720)).toEqual(['YouTube 1920x1080'])
    expect(platforms(1080, 1350)).toEqual([])
  })

  it('projects safeZoneOver notches/edges for 1:1 and 16:9 and matches safeZoneBands for 9:16', () => {
    const [ytSquare] = safeZonesOf(1080, 1080)
    if (!ytSquare) throw new Error('expected YouTube 1:1')
    expect(safeZoneOver(ytSquare, 1080, 1080)).toEqual({
      top: 48,
      bottom: 390,
      left: 48,
      right: 192,
      notches: [{ x: 534, y: 0, width: 546, height: 105 }],
    })
    expect(safeZoneOver(ytSquare, 540, 540).bottom).toBe(195)

    const [ytWide] = safeZonesOf(1920, 1080)
    if (!ytWide) throw new Error('expected YouTube 16:9')
    const { notches, ...edges } = safeZoneOver(ytWide, 1920, 1080)
    expect(Object.values(edges).map((n) => Math.round(n))).toEqual([38, 143, 38, 152])
    expect(notches).toHaveLength(5)

    for (const zone of safeZonesOf(1080, 1920)) {
      const [top, bottom, left, right] = safeZoneBands(1080, 1920, zone.platform as SafeZoneChoice)
      const over = safeZoneOver(zone, 1080, 1920)
      expect([over.top, over.bottom, over.left, over.right]).toEqual([
        top?.height,
        bottom?.height,
        left?.width,
        right?.width,
      ])
    }
  })

  it('computes safeZoneBands union for ALL_PLATFORMS, per-platform bands, scaling, and non-9:16 empty', () => {
    const [top, bottom, left, right] = safeZoneBands(1080, 1920, ALL_PLATFORMS)
    expect(top).toEqual({ x: 0, y: 0, width: 1080, height: 288 })
    expect(bottom).toEqual({ x: 0, y: 1248, width: 1080, height: 672 })
    expect(left?.width).toBeCloseTo(120)
    expect(right).toEqual({ x: 888, y: 288, width: 192, height: 960 })

    const rounded = (platform: SafeZoneChoice) =>
      safeZoneBands(1080, 1920, platform).map((b) => [b.x, b.y, b.width, b.height].map((n) => Math.round(n)))
    expect(rounded('Meta')[0]).toEqual([0, 0, 1080, 269])
    expect(rounded('TikTok')[2]).toEqual([0, 240, 120, 1020])
    expect(safeZoneBands(1440, 2560, ALL_PLATFORMS)[0]).toEqual({ x: 0, y: 0, width: 1440, height: 384 })
    expect(safeZoneBands(1080, 1080, ALL_PLATFORMS)).toEqual([])
  })
})
