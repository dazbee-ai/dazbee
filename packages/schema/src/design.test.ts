import { describe, expect, it } from 'vitest'

import { checkStructure, DesignMeta, hasGuides, imageAssetIds, MAX_GUIDES, parseDesign } from './design.ts'
import { parseLayer } from './parse-incremental.ts'
import { minimal, storedText } from './test-design.ts'

const errorsFor = (mutate: (d: ReturnType<typeof minimal>) => void) => {
  const d = minimal()
  mutate(d)
  const result = parseDesign(d)
  return result.success ? [] : result.errors
}

const white = [{ type: 'solid', color: '#FFFFFFFF' }]
const banner = { pageId: 'p1', name: 'Banner', width: 320, height: 50, x: 1280, y: 0, fills: white, order: 'a1' }

const group = (parentId: string, link: string) => ({
  type: 'group',
  parentId,
  link,
  index: 'a0',
  name: 'G',
  props: { x: 0, y: 0, width: 10, height: 10 },
})

describe('parseDesign', () => {
  it('fills defaults, carries over legacy text spacing, and keeps no schema version in DesignMeta', () => {
    expect(Object.keys(DesignMeta.shape)).toEqual(['designId', 'name', 'variants'])

    const d = minimal()
    delete (d.frames.sq as { fills?: unknown }).fills
    const result = parseDesign({ ...d, nodes: { ...d.nodes, t1: storedText() } })
    if (!result.success) throw new Error(result.errors.join('\n'))
    expect(result.design.frames.sq?.fills).toEqual([])
    expect(result.design.sections).toEqual({})
    expect(result.design.connectors).toEqual({})
    expect(result.design.frames.sq).not.toHaveProperty('sectionId')
    expect(result.design.frames.sq).not.toHaveProperty('starred')
    expect(result.design.nodes.r1?.props).toMatchObject({ opacity: 1, rotation: 0, visible: true })
    expect(result.design.nodes.t1).toMatchObject({
      props: { runs: [{ style: { letterSpacing: { unit: 'px', value: -1 }, fontSize: 30 } }] },
    })
  })

  it('keeps sections, connectors, frame sectionId/starred, and validates frame/colour/link constraints', () => {
    const d = {
      ...minimal(),
      sections: { s1: { pageId: 'p1', title: 'Feed', order: 'a0' } },
      connectors: { c1: { pageId: 'p1', from: 'sq', to: 's1', order: 'a0' } },
    }
    Object.assign(d.frames.sq, { sectionId: 's1', starred: true })
    const result = parseDesign(d)
    if (!result.success) throw new Error(result.errors.join('\n'))
    expect(result.design.sections).toEqual(d.sections)
    expect(result.design.connectors).toEqual(d.connectors)
    expect(result.design.frames.sq).toMatchObject({ sectionId: 's1', starred: true })

    expect(errorsFor((m) => Object.assign(m.frames.sq, { starred: false }))).toHaveLength(1)
    expect(
      errorsFor((m) => {
        m.frames.sq.width = 100.5
      }),
    ).toEqual(['frames.sq.width: Invalid input: expected int, received number'])
    expect(
      errorsFor((m) => {
        m.nodes.r1.props.fills = [{ type: 'solid', color: '#FF5A36' }]
      }),
    ).toEqual(['nodes.r1.props.fills.0.color: colours are #RRGGBBAA'])
    expect(
      errorsFor((m) => {
        delete (m.nodes.r1 as { link?: string }).link
      }),
    ).toEqual(['nodes.r1.link: Invalid input: expected string, received undefined'])
  })

  it('validates frame guides, caps at MAX_GUIDES, and reports hasGuides', () => {
    const guides = [
      { axis: 'x', at: 540 },
      { axis: 'y', at: 0 },
    ]
    const d = minimal()
    const parsed = parseDesign({ ...d, frames: { sq: { ...d.frames.sq, guides }, banner } })
    if (!parsed.success) throw new Error(parsed.errors.join('\n'))
    expect(parsed.design.frames.sq?.guides).toEqual(guides)
    expect(parsed.design.frames.banner).not.toHaveProperty('guides')

    expect([
      hasGuides({ guides: [{ axis: 'x', at: 2000 }] }),
      hasGuides({}),
      hasGuides({ guides: [] }),
      hasGuides(undefined),
    ]).toEqual([true, false, false, false])

    const withGuides = (list: unknown[]) => errorsFor((m) => Object.assign(m.frames.sq, { guides: list }))
    expect(withGuides([{ axis: 'x', at: 10.5 }])).toEqual([
      'frames.sq.guides.0.at: Invalid input: expected int, received number',
    ])
    for (const bad of [
      { axis: 'y', at: Infinity },
      { axis: 'y', at: Number.NaN },
      { axis: 'z', at: 10 },
      { axis: 'x' },
    ])
      expect(withGuides([bad])).toHaveLength(1)
    const many = Array.from({ length: MAX_GUIDES + 1 }, (_, at) => ({ axis: 'x', at }))
    expect(withGuides(many.slice(0, MAX_GUIDES))).toEqual([])
    expect(withGuides(many)).toEqual([`frames.sq.guides: Too big: expected array to have <=${MAX_GUIDES} items`])
  })

  it('keeps sparse text run styles and rejects runs ending past the text length', () => {
    const makeText = (end: number) => ({
      type: 'text',
      parentId: 'sq',
      link: 't1',
      index: 'a1',
      name: 'Headline',
      props: {
        x: 0,
        y: 0,
        width: 500,
        height: 80,
        text: 'Sale',
        style: { fontFamily: 'Noto Sans', fontSize: 64, color: '#000000FF', fontWeight: 700 },
        runs: [{ start: 0, end, style: { color: '#FF0000FF' } }],
      },
    })
    const ok = parseDesign({ ...minimal(), nodes: { ...minimal().nodes, t1: makeText(2) } })
    if (!ok.success) throw new Error(ok.errors.join('\n'))
    const t1 = ok.design.nodes.t1
    expect(t1?.type === 'text' && t1.props.runs).toEqual([{ start: 0, end: 2, style: { color: '#FF0000FF' } }])
    expect(errorsFor((m) => Object.assign(m.nodes, { t1: makeText(9) }))).toEqual([
      'nodes.t1.props.runs.0.end: run ends at 9 but the text is 4 UTF-16 units long',
    ])
  })
})

describe('imageAssetIds', () => {
  it('collects deduplicated image assets from frames, fills, strokes, text styles/runs, and bound brand variables', () => {
    const img = (assetId: string) => ({ type: 'image', assetId })
    const parsed = parseDesign({
      meta: { designId: 'd', name: 'D' },
      pages: { p1: { name: 'P', order: 'a0' } },
      frames: {
        sq: { pageId: 'p1', name: 'Square', width: 100, height: 100, x: 0, y: 0, fills: [img('sq-bg')], order: 'a0' },
        st: { pageId: 'p1', name: 'Story', width: 100, height: 200, x: 300, y: 0, fills: [img('st-bg')], order: 'a1' },
      },
      nodes: {
        g: {
          type: 'graphic',
          parentId: 'sq',
          link: 'g',
          index: 'a0',
          name: 'G',
          props: {
            x: 0,
            y: 0,
            width: 10,
            height: 10,
            shape: { kind: 'rect' },
            fills: [{ type: 'solid', color: '#000000FF' }, img('photo')],
            strokes: [{ paint: img('edge'), width: 4 }],
          },
        },
        h: {
          type: 'graphic',
          parentId: 'sq',
          link: 'h',
          index: 'a1',
          name: 'H',
          role: 'logo',
          bindings: { image: 'brand:logo' },
          props: { x: 0, y: 0, width: 10, height: 10, shape: { kind: 'rect' }, fills: [img('old-logo')] },
        },
        t: {
          type: 'text',
          parentId: 'sq',
          link: 't',
          index: 'a2',
          name: 'T',
          props: {
            x: 0,
            y: 0,
            width: 100,
            height: 40,
            text: 'Big sale',
            style: { fontFamily: 'Inter', fontSize: 20, color: '#000000FF', image: img('marble') },
            runs: [{ start: 0, end: 3, style: { image: img('wood') } }],
          },
        },
        'st-g': {
          type: 'graphic',
          parentId: 'st',
          link: 'g',
          index: 'a0',
          name: 'G',
          props: { x: 0, y: 0, width: 10, height: 20, shape: { kind: 'rect' }, fills: [img('story-photo')] },
        },
      },
    })
    if (!parsed.success) throw new Error(parsed.errors.join('\n'))
    expect(imageAssetIds(parsed.design)).toEqual([
      'edge',
      'marble',
      'old-logo',
      'photo',
      'sq-bg',
      'st-bg',
      'story-photo',
      'wood',
    ])
    expect(imageAssetIds(parsed.design, ['st'])).toEqual(['st-bg', 'story-photo'])
    expect(imageAssetIds(parsed.design, [])).toEqual([])
    expect(imageAssetIds(parsed.design, ['sq'], { 'brand:logo': 'new-logo' })).toEqual([
      'edge',
      'marble',
      'new-logo',
      'photo',
      'sq-bg',
      'wood',
    ])
    expect(imageAssetIds(parsed.design, ['sq'], { 'brand:primary': '#000000FF' })).toContain('old-logo')
  })
})

describe('checkStructure', () => {
  it('passes linked copies across two frames on a page', () => {
    const d = minimal()
    Object.assign(d.frames, { banner })
    Object.assign(d.nodes, { 'banner-r1': { ...d.nodes.r1, parentId: 'banner', link: 'r1' } })
    const result = parseDesign(d)
    if (!result.success) throw new Error(result.errors.join('\n'))
    const errors: string[] = []
    checkStructure(result.design, (path, message) => errors.push(`${path.join('.')}: ${message}`))
    expect(errors).toEqual([])
  })

  it('rejects designs with no pages or frames/sections/connectors referencing a missing page', () => {
    expect(errorsFor((d) => Object.assign(d, { pages: {}, frames: {}, nodes: {} }))).toEqual([
      'pages: a design needs a page',
    ])
    expect(errorsFor((d) => Object.assign(d.frames, { banner: { ...banner, pageId: 'ghost' } }))).toEqual([
      'frames.banner.pageId: no page "ghost"',
    ])
    expect(
      errorsFor((d) => {
        Object.assign(d, {
          sections: {
            s1: { pageId: 'ghost', title: 'Lost', order: 'a0' },
            s2: { pageId: 'p1', title: 'Kept', order: 'a1' },
          },
          connectors: {
            c1: { pageId: 'ghost', from: 'sq', to: 's1', order: 'a0' },
            c2: { pageId: 'p1', from: 'gone', to: 'also-gone', order: 'a1' },
          },
        })
        Object.assign(d.frames.sq, { sectionId: 'missing' })
      }),
    ).toEqual(['sections.s1.pageId: no page "ghost"', 'connectors.c1.pageId: no page "ghost"'])
  })

  it('rejects record id collisions across frames, layers, sections, and connectors', () => {
    expect(
      errorsFor((d) => {
        Object.assign(d, {
          sections: {
            sq: { pageId: 'p1', title: 'Clash', order: 'a0' },
            s1: { pageId: 'p1', title: 'S', order: 'a1' },
          },
          connectors: { s1: { pageId: 'p1', from: 'sq', to: 'r1', order: 'a0' } },
        })
      }),
    ).toEqual([
      'sections.sq: "sq" is a section and another record',
      'sections.s1: "s1" is a section and another record',
      'connectors.s1: "s1" is a connector and another record',
    ])
    expect(
      errorsFor((d) => {
        Object.assign(d.frames, { banner })
        Object.assign(d.nodes, { banner: { ...d.nodes.r1, link: 'banner' } })
      }),
    ).toEqual(['nodes.banner: "banner" is both a frame and a layer'])
  })

  it('rejects layers whose parent is missing, a page, or a non-container graphic', () => {
    expect(
      errorsFor((d) => {
        d.nodes.r1.parentId = 'ghost'
      }),
    ).toEqual(['nodes.r1.parentId: parent "ghost" is neither a frame nor a layer'])
    expect(
      errorsFor((d) => {
        d.nodes.r1.parentId = 'p1'
      }),
    ).toEqual(['nodes.r1.parentId: parent "p1" is neither a frame nor a layer'])
    expect(
      errorsFor((d) => {
        Object.assign(d.nodes, { r2: { ...d.nodes.r1, parentId: 'r1', link: 'r2' } })
      }),
    ).toEqual(['nodes.r2.parentId: parent "r1" is a graphic, which can\'t hold layers'])
  })

  it('rejects group parent cycles, naming only layers in the cycle regardless of descendant traversal order', () => {
    expect(errorsFor((d) => Object.assign(d.nodes, { g1: group('g2', 'g'), g2: group('g1', 'g') }))).toEqual([
      'nodes.g1.parentId: "g1" is inside itself',
      'nodes.g2.parentId: "g2" is inside itself',
    ])
    expect(
      errorsFor((d) => Object.assign(d.nodes, { g0: group('g1', 'g0'), g1: group('g2', 'g1'), g2: group('g1', 'g2') })),
    ).toEqual(['nodes.g1.parentId: "g1" is inside itself', 'nodes.g2.parentId: "g2" is inside itself'])
    expect(
      errorsFor((d) => Object.assign(d.nodes, { g1: group('g2', 'g1'), g2: group('g1', 'g2'), g3: group('g1', 'g3') })),
    ).toEqual(['nodes.g1.parentId: "g1" is inside itself', 'nodes.g2.parentId: "g2" is inside itself'])
  })

  it('rejects duplicate link ids within one frame, naming second and later holders', () => {
    expect(
      errorsFor((d) => {
        Object.assign(d.nodes, {
          g: group('sq', 'g'),
          r2: { ...d.nodes.r1, parentId: 'g', link: 'r1' },
          r3: { ...d.nodes.r1, index: 'a1', link: 'r1' },
        })
      }),
    ).toEqual([
      'nodes.r2.link: frame "sq" holds link "r1" twice, also on "r1"',
      'nodes.r3.link: frame "sq" holds link "r1" twice, also on "r1"',
    ])
  })
})

describe('parseLayer', () => {
  it('caches parsed frozen output by object identity, re-validates replacements, and carries over legacy spacing', () => {
    const raw = minimal().nodes.r1
    const first = parseLayer(raw)
    const again = parseLayer(raw)
    const replaced = parseLayer({ ...raw, props: { ...raw.props, x: 5 } })
    if (!first.success || !again.success || !replaced.success) throw new Error('expected each to parse')
    expect(again.layer).toBe(first.layer)
    expect(replaced.layer).not.toBe(first.layer)
    expect(replaced.layer.props.x).toBe(5)
    expect(parseLayer(first.layer)).toEqual({ success: true, layer: first.layer })
    expect(Object.isFrozen(first.layer.props)).toBe(true)

    const carried = parseLayer(storedText())
    expect(carried.success && carried.layer.type === 'text' && carried.layer.props.style.letterSpacing).toEqual({
      unit: 'px',
      value: 2,
    })
  })

  it('formats schema errors as path: message', () => {
    const raw = minimal().nodes.r1
    expect(parseLayer({ ...raw, props: { ...raw.props, width: -1 } })).toEqual({
      success: false,
      errors: ['props.width: Too small: expected number to be >=0'],
    })
  })
})
