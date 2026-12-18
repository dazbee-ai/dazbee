import { beforeAll, describe, expect, it } from 'vitest'

import { type Layer, Layer as LayerSchema, readableTextSize, type Rect, SIZE_PRESETS } from '@dazbee/schema'

import { patternSteps } from './batch.ts'
import { buildPattern, findPattern, PATTERNS } from './catalog.ts'
import { PATTERN_STYLES, STYLES } from './styles.ts'
import { CONTENT, KIT, logo, measure, meets, texts } from './test-input.ts'
import type { PatternLayers } from './types.ts'

type PatternStyle = (typeof PATTERN_STYLES)[number]

interface Entry {
  id: string
  name: string
  style: PatternStyle
  width: number
  height: number
  built: PatternLayers
}

/** Pairwise matrix covering all 18 patterns, all 4 styles, and every shape class in a single shared pass. */
const entries: Entry[] = []
const byKey = new Map<string, PatternLayers>()
const keyOf = (id: string, style: PatternStyle, width: number, height: number) => `${id}|${style}|${width}x${height}`
const cached = (id: string, style: PatternStyle, width: number, height: number): PatternLayers => {
  const k = keyOf(id, style, width, height)
  const hit = byKey.get(k)
  if (hit) return hit
  const built = buildPattern(id, { style, kit: KIT, content: CONTENT, width, height, measure })
  byKey.set(k, built)
  return built
}

beforeAll(() => {
  const coreShapes = [
    [1080, 1080],
    [1080, 1920],
    [728, 90],
    [160, 600],
  ] as const
  for (const [i, pattern] of PATTERNS.entries()) {
    const style = PATTERN_STYLES[i % PATTERN_STYLES.length] ?? 'bold'
    for (const [width, height] of coreShapes) {
      const built = cached(pattern.id, style, width, height)
      entries.push({ id: pattern.id, name: pattern.name, style, width, height, built })
    }
  }
  const extraShapes = [
    [1280, 720],
    [970, 250],
    [300, 250],
    [320, 50],
  ] as const
  for (const id of ['words-only', 'photo-band', 'big-number']) {
    const pattern = findPattern(id)
    if (!pattern) continue
    for (const style of PATTERN_STYLES)
      for (const [width, height] of extraShapes) {
        const built = cached(id, style, width, height)
        entries.push({ id, name: pattern.name, style, width, height, built })
      }
  }
})

describe('buildPattern matrix invariants', () => {
  it('keeps texts inside every frame at readable sizes, with logo present and pattern-neutral layer names', () => {
    for (const { id, name, style, width, height, built } of entries) {
      const { nodes, roots } = built
      const at = `${id} ${style} ${width}×${height}`
      expect(roots.length, at).toBeGreaterThan(0)
      expect(nodes.logo?.role, at).toBe('logo')
      for (const [key, node] of texts(nodes)) {
        const { x, y, width: w, height: h, style: look } = node.props
        expect({ at, key, x: x >= 0, y: y >= 0, right: x + w <= width, bottom: y + h <= height }).toEqual({
          at,
          key,
          x: true,
          y: true,
          right: true,
          bottom: true,
        })
        expect(look.fontSize, `${at} ${key}`).toBeGreaterThanOrEqual(Math.floor(readableTextSize(width, height)))
      }
      if (width === 1080 && height === 1080) {
        const kept = JSON.stringify(Object.values(nodes).map(({ name: layerName, role }) => [layerName, role]))
        expect(kept).not.toContain(id)
        expect(kept).not.toContain(name)
      }
    }
  })

  it('maintains typography hierarchy: lead over button, number over headline, display dominance and social restraint', () => {
    for (const { id, style, width, height, built } of entries) {
      const { nodes } = built
      const over = style === 'premium' ? 1.3 : 1.5
      const quiet = style === 'minimal' || style === 'premium'
      const size = (key: string) => {
        const node = nodes[key]
        return node?.type === 'text' ? node.props.style.fontSize : 0
      }
      const label = size('button-label')
      const lead = Math.max(size('headline'), size('number'))
      const at = `${id} ${style} ${width}×${height}`
      if (label > 0 && width > 320) expect({ at, ok: lead >= label * over - 1 }).toEqual({ at, ok: true })
      if (nodes.number && height > 100)
        expect({ at, ok: size('number') >= size('headline') * 2 }).toEqual({ at, ok: true })

      const leadNode = nodes.number ?? nodes.headline
      const labelNode = nodes['button-label']
      const button = nodes.button?.props
      if (
        width < 1000 &&
        height < 1000 &&
        height > 100 &&
        leadNode?.type === 'text' &&
        labelNode?.type === 'text' &&
        button
      ) {
        expect(leadNode.props.style.fontSize, at).toBeGreaterThanOrEqual(labelNode.props.style.fontSize * 1.6 - 1)
        const block = Math.min(leadNode.props.width, measure(leadNode.props, null).width) * leadNode.props.height
        expect(block, at).toBeGreaterThan(button.width * button.height)
      }

      if (
        ((width === 1080 && height === 1080) ||
          (width === 1080 && height === 1920) ||
          (width === 1280 && height === 720)) &&
        leadNode?.type === 'text' &&
        labelNode?.type === 'text'
      ) {
        const tracked = labelNode.props.style.textCase === 'upper' && labelNode.props.style.letterSpacing.value > 0
        const weight = labelNode.props.style.fontSize * (tracked ? 1.15 : 1)
        const floor = labelNode.props.style.fontSize <= Math.ceil(readableTextSize(width, height))
        expect(floor || leadNode.props.style.fontSize >= weight * (quiet ? 2.6 : 2.2) - 1, at).toBe(true)
      }
    }
  })

  it('enforces short-banner wrapping/clearance, 9:16 subline scale, and display tower grouping', () => {
    for (const { id, style, width, height, built } of entries) {
      const { nodes } = built
      if (height <= 100) {
        for (const [key, node] of texts(nodes)) {
          if (node.role === 'decoration' || key === 'button-label' || key === 'badge') continue
          const { y, height: h, style: look } = node.props
          const lines = Math.round(h / (look.fontSize * (look.lineHeight ?? 1.2)))
          expect(lines, `${id} ${style} ${key}`).toBeLessThanOrEqual(2)
          expect(y >= height * 0.1 - 0.5 && y + h <= height * 0.9 + 0.5, `${id} ${style} ${key}`).toBe(true)
        }
      }

      if (width === 1080 && height === 1920) {
        const ratio = style === 'minimal' || style === 'premium' ? 2.5 : 2
        const storyLead = nodes.number ?? nodes.headline
        if (storyLead?.type === 'text' && nodes.subline?.type === 'text') {
          const over = nodes.number ? nodes.subline.props.style.fontSize : nodes.subline.props.style.fontSize * ratio
          expect(storyLead.props.style.fontSize, `${id} ${style}`).toBeGreaterThanOrEqual(over - 1)
        }
      }

      if (width === 160 && height === 600) {
        const towerLead = nodes.number ?? nodes.headline
        if (towerLead?.type !== 'text') continue
        const headline = nodes.headline
        const headlineSize = headline?.type === 'text' ? headline.props.style.fontSize : towerLead.props.style.fontSize
        const parts = ['kicker', 'number', 'headline', 'subline', 'attribution', 'button']
          .flatMap((key) => (nodes[key] ? [{ key, ...nodes[key].props }] : []))
          .sort((a, b) => a.y - b.y)
        const pictures = Object.values(nodes).filter((node) => node.name === 'Photo' || node.name === 'Product')
        const box = (key: string) => {
          let at = key
          while (nodes[at] && nodes[nodes[at]?.parentId ?? '']) at = nodes[at]?.parentId ?? ''
          return at
        }
        for (const [i, part] of parts.entries()) {
          const next = parts[i + 1]
          if (!next) break
          const foot = part.y + part.height
          if (box(part.key) !== box(next.key)) continue
          const number = nodes.number
          const numbered = number?.type === 'text' && box('number') === box(part.key)
          const base = numbered ? number.props.style.fontSize * 0.25 : headlineSize
          const most = Math.ceil(base * STYLES[style].gap) + 1
          if (pictures.some(({ props }) => props.y >= foot - 1 && props.y + props.height <= next.y + 1)) continue
          expect(next.y - foot, `${id} ${style} ${part.key}->${next.key}`).toBeLessThanOrEqual(most)
        }
      }
    }
  })

  it('builds billboard, quote, 9:16 story foot, visual/words orientation, and SIZE_PRESETS smoke', () => {
    for (const style of PATTERN_STYLES) {
      for (const id of ['words-only', 'big-number']) {
        const { nodes } = cached(id, style, 970, 250)
        const mark = nodes.logo?.props
        const lead = nodes.number ?? nodes.headline
        const button = nodes.button?.props
        if (!mark || lead?.type !== 'text' || !button) throw new Error(`no billboard of ${id} in ${style}`)
        expect(lead.props.style.fontSize).toBeGreaterThanOrEqual(250 * 0.2)
        expect(mark.x + mark.width).toBeLessThanOrEqual(lead.props.x)
        expect(button.x).toBeGreaterThanOrEqual(
          lead.props.x + Math.min(lead.props.width, measure(lead.props, null).width),
        )
      }

      const { nodes: storyNodes, roots } = cached('words-only', style, 1080, 1920)
      const foot = storyNodes.foot?.props
      const button = storyNodes.button?.props
      if (!foot || !button) throw new Error(`no foot in ${style}`)
      expect(foot.y).toBeGreaterThanOrEqual(button.y + button.height - 1)
      expect(foot.y + foot.height >= 1920 && foot.width >= 1080).toBe(true)
      expect(roots.indexOf('foot')).toBe(roots.indexOf(storyNodes.ground ? 'ground' : 'background') + 1)
    }

    for (const [width, height] of [
      [1080, 1080],
      [728, 90],
    ] as const) {
      const { nodes } = cached('quote', 'premium', width, height)
      expect(texts(nodes).some(([, node]) => node.props.text.includes('“'))).toBe(true)
    }

    const across = (box: Rect) => ({ ...box, y: 0, height: 1 })
    for (const style of ['bold', 'minimal'] as const) {
      const arch = cached('arch', style, 1080, 1080).nodes
      const shape = (arch.arch ?? arch.photo ?? arch['arch-line'])?.props
      if (!shape || !arch.headline) throw new Error(`no arch in ${style}`)
      expect(meets(across(shape), across(arch.headline.props))).toBe(false)

      const poster = cached('poster', style, 1080, 1080).nodes
      expect(poster.photo?.props.y ?? 0).toBeGreaterThanOrEqual(
        (poster.headline?.props.y ?? 0) + (poster.headline?.props.height ?? 0),
      )
    }

    const fullPhoto = cached('full-photo', 'bold', 1080, 1920).nodes
    expect(fullPhoto.photo?.props.height).toBe(1920)
    expect(fullPhoto.foot).toBeUndefined()

    const squareBand = cached('photo-band', 'minimal', 1080, 1080).nodes
    const wideBand = cached('photo-band', 'minimal', 1280, 720).nodes
    expect(squareBand.photo?.props).toMatchObject({ x: 0, y: 0, width: 1080 })
    expect((squareBand.photo?.props.height ?? 0) < 1080).toBe(true)
    expect(wideBand.photo?.props).toMatchObject({ y: 0, height: 720 })
    expect((wideBand.photo?.props.x ?? 0) > 0).toBe(true)

    const uniquePresets = SIZE_PRESETS.filter(
      (preset, i, all) => all.findIndex((o) => o.width === preset.width && o.height === preset.height) === i,
    )
    for (const { width, height } of uniquePresets)
      expect(() =>
        buildPattern('split', { style: 'premium', kit: KIT, content: CONTENT, width, height, measure }),
      ).not.toThrow()
  })
})

describe('brand bindings, catalog lookup and errors', () => {
  it('binds colours, fonts and kit logo to brand roles, and omits logo binding for non-kit logos', () => {
    const { nodes } = cached('words-only', 'bold', 1080, 1080)
    expect(nodes.ground?.bindings).toEqual({ fill: 'brand:primary' })
    expect(nodes.ground?.props).toMatchObject({ fills: [{ type: 'solid', color: '#0A7A3FFF' }] })
    expect(nodes.headline?.bindings).toMatchObject({ fontFamily: 'brand:heading' })
    expect(nodes.headline?.props).toMatchObject({ style: { fontFamily: 'Brand Sans' } })
    expect(nodes.subline?.bindings).toMatchObject({ fontFamily: 'brand:body' })
    expect(nodes.subline?.props).toMatchObject({ style: { fontFamily: 'Outfit' } })
    expect(nodes.logo).toMatchObject({ role: 'logo', bindings: { image: 'brand:logo' } })

    const other = buildPattern('words-only', {
      style: 'bold',
      kit: KIT,
      content: { ...CONTENT, logo: { ...logo, assetId: 'other' } },
      width: 1080,
      height: 1080,
      measure,
    }).nodes
    expect(other.logo?.role).toBe('logo')
    expect(other.logo?.bindings).toBeUndefined()
  })

  it('finds patterns by id and refuses unknown patterns or missing required content', () => {
    expect(findPattern('quote')?.name).toBe('Quote')
    expect(findPattern('nope')).toBeUndefined()
    const input = { style: 'bold' as const, kit: KIT, width: 1080, height: 1080, measure }
    expect(() => buildPattern('nope', { ...input, content: CONTENT })).toThrow('no pattern "nope"')
    expect(() => buildPattern('big-number', { ...input, content: { headline: 'Sale' } })).toThrow('needs number')
  })

  it('patternSteps adds frames as needed and assigns one shared link id per part across sizes', () => {
    const makeLayers = (): PatternLayers => {
      const node = (key: string, type: 'graphic' | 'text', index: string): Layer =>
        LayerSchema.parse({
          type,
          name: key,
          parentId: 'frame',
          link: key,
          index,
          props:
            type === 'text'
              ? {
                  x: 0,
                  y: 0,
                  width: 10,
                  height: 10,
                  text: 'Hi',
                  style: { fontFamily: 'Outfit', fontSize: 40, color: '#000000FF' },
                }
              : { x: 0, y: 0, width: 10, height: 10, shape: { kind: 'rect' } },
        })
      return {
        nodes: { background: node('background', 'graphic', 'a0'), headline: node('headline', 'text', 'a1') },
        roots: ['background', 'headline'],
      }
    }
    let next = 0
    const steps = patternSteps(
      'p1',
      [
        { frame: { width: 300, height: 250, frameId: 'empty' }, layers: makeLayers() },
        { frame: { width: 1080, height: 1920 }, layers: makeLayers() },
      ],
      () => `new${next++}`,
    )
    expect(steps.map(({ command, as }) => [command, as])).toEqual([
      ['design.place', 'layers-1'],
      ['frame.add', 'frame-2'],
      ['design.place', 'layers-2'],
    ])
    expect(steps[1]?.input).toEqual({ pageId: 'p1', name: '1080 × 1920', width: 1080, height: 1920 })
    const placed = (i: number) =>
      steps[i]?.input as { parentId: unknown; keepLinksFrom: string; tree: PatternLayers; withIds: true }
    expect(placed(0).parentId).toBe('empty')
    expect(placed(2).parentId).toEqual({ $ref: 'frame-2' })
    expect(placed(0).keepLinksFrom).toBe('p1')
    const links = (i: number) =>
      Object.fromEntries(Object.entries(placed(i).tree.nodes).map(([part, n]) => [part, n.link]))
    expect(links(0)).toEqual({ background: 'new0', headline: 'new1' })
    expect(links(2)).toEqual(links(0))
  })
})
