// Consolidated pattern rendering & design-check suite: covers all 18 patterns across representative channel
// aspect ratios (full-res social/video + tight display banners), all 4 styles (with kit, kitless, custom brand fonts,
// and other stand-in brands), underlined highlight clearance, linked text syncing across all channel sizes,
// and brand-kit colour reactivity.
import { describe, expect, it } from 'vitest'

import { openSession, plainStore, runAgentBatch } from '@dazbee/doc'
import { testEditor } from '@dazbee/editor/test-editor'
import type { AgentBatchWarned } from '@dazbee/export'
import { buildPatterns, PATTERN_STYLES, PATTERNS, patternSteps, type PatternStyle } from '@dazbee/patterns'
import { renderDesign, resourceCache, textMeasure } from '@dazbee/renderer'
import { brandVariables, type Design, EMPTY_BRAND_KIT, framesOf } from '@dazbee/schema'

import { rgbaAt } from './pixels.ts'
import {
  builtPattern,
  CHANNEL_SIZES,
  ck,
  CONTENT,
  emptyDesign,
  OTHER_BRANDS,
  patternBytes,
  PICTURES,
  STRIDE_KIT,
} from './test-patterns.ts'

/** Compact channel aspect ratios covering box, tiny mobile banner, tall skyscraper, and wide leaderboard. */
const DISPLAY_PAIRS = [
  [
    { width: 300, height: 250 },
    { width: 320, height: 50 },
  ],
  [
    { width: 160, height: 600 },
    { width: 728, height: 90 },
  ],
] as const

/** Full-resolution social/video channel sizes checked across all 4 styles and key pattern categories. */
const SOCIAL_CHECKS: readonly [string, PatternStyle, readonly { width: number; height: number }[]][] = [
  ['split', PATTERN_STYLES[0] as PatternStyle, [{ width: 1080, height: 1080 }]],
  ['product-badge', PATTERN_STYLES[1] as PatternStyle, [{ width: 1080, height: 1920 }]],
  ['price-tag', PATTERN_STYLES[2] as PatternStyle, [{ width: 1280, height: 720 }]],
  ['words-only', PATTERN_STYLES[3] as PatternStyle, [{ width: 1080, height: 1080 }]],
]

const KITLESS_SIZES = [{ width: 1080, height: 1080 }] as const

const BRAND_SIZES = [
  { width: 300, height: 250 },
  { width: 320, height: 50 },
] as const

const FONTED_KIT = {
  ...STRIDE_KIT,
  fonts: [
    { token: 'heading', name: 'Heading', family: 'DM Serif Display' },
    { token: 'body', name: 'Body', family: 'Jost' },
  ],
}

function told(design: Design, result: AgentBatchWarned): string[] {
  const frameOf = (layerId: string) => {
    let at = design.nodes[layerId]?.parentId
    while (at && design.nodes[at]) at = design.nodes[at]?.parentId
    return at ? design.frames[at]?.name : '?'
  }
  return [
    ...result.steps.flatMap((step) => (step.ok ? [] : [`${step.command}: ${step.reason}`])),
    ...(result.warningsError === undefined ? [] : [result.warningsError]),
    ...result.warnings.map(
      ({ layerId, message }) => `${design.nodes[layerId]?.name ?? layerId} in ${frameOf(layerId)}: ${message}`,
    ),
  ]
}

describe('patterns across sizes, styles, and brand kits', () => {
  // Rotate all 4 styles and compact aspect-ratio pairs across all 18 patterns.
  const patternRows = PATTERNS.map(
    (pattern, i) =>
      [
        pattern.id,
        PATTERN_STYLES[i % PATTERN_STYLES.length] as PatternStyle,
        DISPLAY_PAIRS[i % 2] ?? DISPLAY_PAIRS[0],
      ] as const,
  )

  it.each(patternRows)(
    'pattern %s in %s style passes design checks at tight display sizes',
    async (id, style, sizes) => {
      const { session, result } = await builtPattern(id, style, sizes)
      const design = session.design()
      expect(framesOf(design, 'p1').map(([, f]) => [f.width, f.height])).toEqual(
        sizes.map(({ width, height }) => [width, height]),
      )
      expect(told(design, result)).toEqual([])
    },
    30_000,
  )

  it.each(SOCIAL_CHECKS)(
    'pattern %s in %s style passes design checks at full social/video resolution',
    async (id, style, sizes) => {
      const { session, result } = await builtPattern(id, style, sizes)
      expect(told(session.design(), result)).toEqual([])
    },
    30_000,
  )

  it('passes design checks with no brand kit and with custom brand fonts + minimal content across all styles', async () => {
    const sampleIds = ['split', 'product-badge', 'price-tag', 'words-only']
    for (const [i, style] of PATTERN_STYLES.entries()) {
      const id = sampleIds[i % sampleIds.length] as string
      const noKit = await builtPattern(id, style, KITLESS_SIZES, { kit: EMPTY_BRAND_KIT })
      expect(told(noKit.session.design(), noKit.result), `no-kit ${id}/${style}`).toEqual([])

      const pattern = PATTERNS.find((p) => p.id === id)
      const full = CONTENT[id] ?? { headline: '' }
      const needed = {
        headline: full.headline,
        ...Object.fromEntries(pattern?.needs.map((part) => [part, full[part]]) ?? []),
      }
      const fonted = await builtPattern(id, style, KITLESS_SIZES, { kit: FONTED_KIT, content: needed })
      expect(told(fonted.session.design(), fonted.result), `fonted ${id}/${style}`).toEqual([])
    }
  }, 60_000)

  it.each(OTHER_BRANDS.map((brand) => [brand.name, brand] as const))(
    'draws representative patterns with the %s brand logo and palette cleanly',
    async (_name, brand) => {
      for (const [id, style] of [
        ['photo-card', PATTERN_STYLES[0]],
        ['app-phone', PATTERN_STYLES[2]],
      ] as const) {
        if (!style) continue
        const content = { ...(CONTENT[id] ?? { headline: '' }), logo: PICTURES[brand.logo] }
        const { session, result } = await builtPattern(id, style, BRAND_SIZES, { kit: brand.kit, content })
        expect(told(session.design(), result), `${brand.name} ${id}/${style}`).toEqual([])
      }
    },
    60_000,
  )
})

describe('a pattern’s frames', () => {
  it('sets an underlined highlight clear of the next line', async () => {
    const grey = {
      ...STRIDE_KIT,
      colors: [
        { token: 'primary' as const, name: 'Primary', value: '#7A7A7AFF' },
        { token: 'accent' as const, name: 'Accent', value: '#8A8A8AFF' },
        { token: 'secondary' as const, name: 'Secondary', value: '#6F6F6FFF' },
        { token: 'text' as const, name: 'Text', value: '#000000FF' },
        { token: 'background' as const, name: 'Background', value: '#7F7F7FFF' },
      ],
    }
    const content = { headline: 'Free delivery on every single order', highlight: 'Free delivery' }
    const { session, bytes } = await builtPattern('words-only', 'bold', [{ width: 336, height: 280 }], {
      kit: grey,
      content,
    })
    const design = session.design()
    const [[frameId] = ['']] = framesOf(design, 'p1')
    const headline = Object.values(design.nodes).find((node) => node.name === 'Headline')
    if (headline?.type !== 'text') throw new Error('no headline')
    expect(headline.props.runs.some((run) => run.style.underline)).toBe(true)
    const image = renderDesign(ck, design, frameId, bytes)
    const { x, y, width, height } = headline.props
    const inked = (row: number) => {
      for (let col = Math.ceil(x); col < x + width; col++) if ((rgbaAt(image, col, row)[0] ?? 0) < 60) return true
      return false
    }
    let runs = 0
    let inRun = false
    for (let row = Math.floor(y); row < Math.ceil(y + height); row++) {
      const ink = inked(row)
      if (ink && !inRun) runs++
      inRun = ink
    }
    const lines = Math.round(height / (headline.props.style.fontSize * (headline.props.style.lineHeight ?? 1.2)))
    expect(runs).toBe(lines + 1)
  })

  it('syncs linked text edits across all channel sizes and updates ground colour when the brand kit changes', async () => {
    const bytes = patternBytes(STRIDE_KIT)
    const cache = resourceCache(ck)
    let sessionDesign: Design
    try {
      const measure = textMeasure(ck, cache.resources(bytes))
      const content = CONTENT['words-only'] ?? { headline: '' }
      const set = buildPatterns('words-only', { style: 'bold', kit: STRIDE_KIT, content, measure }, CHANNEL_SIZES)
      const layers = CHANNEL_SIZES.map((size, i) => ({ frame: size, layers: set[i] ?? { nodes: {}, roots: [] } }))
      let next = 0
      const session = openSession(plainStore(emptyDesign()))
      const batch = runAgentBatch(
        session,
        patternSteps('p1', layers, () => `id${(next++).toString(36)}`),
      )
      expect(batch.kept).toBe(true)
      sessionDesign = session.design()
      session.destroy()
    } finally {
      cache.delete()
    }

    const images = bytes.images
    const e = await testEditor(sessionDesign, {
      sources: { assetBytes: async (id) => images[id] ?? new Uint8Array() },
    })
    try {
      const headlines = () =>
        Object.entries(e.core.session.design().nodes).filter(([, node]) => node.name === 'Headline')
      expect(headlines()).toHaveLength(CHANNEL_SIZES.length)
      const [[first = ''] = []] = headlines()
      const length = CONTENT['words-only']?.headline.length ?? 0
      e.core.session.run('text.edit', { id: first, op: { kind: 'delete', at: 0, length } })
      e.core.session.run('text.edit', { id: first, op: { kind: 'insert', at: 0, text: 'Free returns, always' } })
      e.core.select([first])
      expect(e.core.perform('textToLinked')).toBe(true)
      expect(new Set(headlines().map(([, node]) => (node.type === 'text' ? node.props.text : '')))).toEqual(
        new Set(['Free returns, always']),
      )
    } finally {
      e.end()
    }

    const [[frameId] = ['']] = framesOf(sessionDesign, 'p1')
    const green = {
      ...STRIDE_KIT,
      colors: STRIDE_KIT.colors.map((c) => (c.token === 'primary' ? { ...c, value: '#0A7A3FFF' } : c)),
    }
    const before = renderDesign(ck, sessionDesign, frameId, bytes)
    const after = renderDesign(ck, sessionDesign, frameId, {
      ...bytes,
      variables: brandVariables(green, { id: 'logo', contentType: 'image/png' }),
    })
    expect(rgbaAt(before, 12, 540)).toEqual([255, 90, 54, 255])
    expect(rgbaAt(after, 12, 540)).toEqual([10, 122, 63, 255])
  })
})
