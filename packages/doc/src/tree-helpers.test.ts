import { describe, expect, it } from 'vitest'

import { type Design, type DesignInput, parseDesign } from '@dazbee/schema'

import { ancestorsOf, childrenOf, descendants, fitOf, fitsItsLayers, isInside, rowsOf } from './children.ts'
import { withFreshIds } from './fresh-ids.ts'
import { copiesOf, copyIn, framesWithout, linkedFrames } from './links.ts'
import { isMask, isMaskGroup, maskOf, maskSpans, shownAbove } from './masks.ts'
import { linkedDesign, sectionedDesign, testDesign } from './test-design.ts'

const mustParse = (input: DesignInput): Design => {
  const parsed = parseDesign(input)
  if (!parsed.success) throw new Error(parsed.errors.join('\n'))
  return parsed.design
}

const rect = { x: 0, y: 0, width: 10, height: 10, shape: { kind: 'rect' as const } }

const TREE_DESIGN = mustParse({
  meta: { designId: 'd1', name: 'Tree' },
  pages: { p1: { name: 'Page 1', order: 'a0' }, p2: { name: 'Page 2', order: 'a1' } },
  frames: {
    'p1-sq': { pageId: 'p1', name: 'Square', width: 1080, height: 1080, x: 0, y: 0, order: 'a0' },
    'p2-sq': { pageId: 'p2', name: 'Square', width: 1080, height: 1080, x: 0, y: 0, order: 'a0' },
  },
  nodes: {
    c: { type: 'graphic', parentId: 'p1-sq', link: 'c', index: 'a1', name: 'C', props: rect },
    f: { type: 'box', parentId: 'p1-sq', link: 'f', index: 'a0', name: 'F', props: rect },
    g: { type: 'group', parentId: 'f', link: 'g', index: 'a0', name: 'G', props: rect },
    b: { type: 'graphic', parentId: 'g', link: 'b', index: 'a1', name: 'B', props: rect },
    a: { type: 'graphic', parentId: 'g', link: 'a', index: 'a0', name: 'A', props: rect },
    d: { type: 'graphic', parentId: 'p2-sq', link: 'd', index: 'a0', name: 'D', props: rect },
  },
})

const LINKED = mustParse(linkedDesign())

const maskLayer = (parentId: string, index: string, extra: Record<string, unknown> = {}, type = 'graphic') => ({
  type,
  parentId,
  index,
  name: index,
  link: `${parentId}-${index}`,
  props: { x: 0, y: 0, width: 10, height: 10, ...(type === 'graphic' ? { shape: { kind: 'rect' } } : {}), ...extra },
})

const MASK_DESIGN = mustParse({
  meta: { designId: 'd', name: 'D' },
  pages: { p: { name: 'P', order: 'a0' } },
  frames: { f: { pageId: 'p', name: 'F', width: 100, height: 100, x: 0, y: 0, order: 'a0' } },
  nodes: {
    under: maskLayer('f', 'a0'),
    m1: maskLayer('f', 'a1', { mask: 'alpha' }),
    one: maskLayer('f', 'a2'),
    gone: maskLayer('f', 'a3', { visible: false }),
    m2: maskLayer('f', 'a4', { mask: 'alpha', visible: false }),
    two: maskLayer('f', 'a5'),
    m3: maskLayer('f', 'a6', { mask: 'alpha' }),
    g: maskLayer('f', 'a7', {}, 'group'),
    gm: maskLayer('g', 'a0', { mask: 'alpha' }),
    gp: maskLayer('g', 'a1'),
    twice: maskLayer('f', 'a8', {}, 'group'),
    tm1: maskLayer('twice', 'a0', { mask: 'alpha' }),
    tm2: maskLayer('twice', 'a1', { mask: 'alpha' }),
    boxed: maskLayer('f', 'a9', {}, 'box'),
    bm: maskLayer('boxed', 'a0', { mask: 'alpha' }),
    bp: maskLayer('boxed', 'a1'),
  },
} as unknown as DesignInput)

describe('children helpers', () => {
  it('orders children back-to-front, rows top-to-bottom, descendants depth-first, and ancestors upward', () => {
    expect(childrenOf(TREE_DESIGN, 'p1-sq').map(([id]) => id)).toEqual(['f', 'c'])
    expect(rowsOf(TREE_DESIGN, 'p1-sq').map(([id]) => id)).toEqual(['c', 'f'])
    expect(descendants(TREE_DESIGN, 'p1-sq')).toEqual(['f', 'g', 'a', 'b', 'c'])
    expect(descendants(TREE_DESIGN, 'missing')).toEqual([])
    expect(ancestorsOf(TREE_DESIGN, 'g')).toEqual(['g', 'f'])
    expect(ancestorsOf(TREE_DESIGN, 'p1-sq')).toEqual([])
  })

  it('checks containment, fitsItsLayers, and fitOf with rotated children and exclusions', () => {
    expect([isInside(TREE_DESIGN, 'a', 'a'), isInside(TREE_DESIGN, 'a', 'p1-sq')]).toEqual([true, true])
    expect([isInside(TREE_DESIGN, 'a', 'b'), isInside(TREE_DESIGN, 'a', 'p2-sq')]).toEqual([false, false])
    expect([
      fitsItsLayers({ type: 'group' }),
      fitsItsLayers({ type: 'boolean' }),
      fitsItsLayers({ type: 'box' }),
    ]).toEqual([true, true, false])
    const boxes: Record<string, { x: number; y: number; width: number; height: number; rotation: number }> = {
      a: { x: 0, y: 0, width: 10, height: 10, rotation: 0 },
      b: { x: 40, y: 20, width: 20, height: 10, rotation: 90 },
    }
    const boxOf = (id: string) => boxes[id]
    expect(fitOf(TREE_DESIGN, 'g', boxOf)).toEqual({ x: 0, y: 0, width: 55, height: 35, rotation: 0 })
    expect(fitOf(TREE_DESIGN, 'g', boxOf, ['b'])).toEqual({ x: 0, y: 0, width: 10, height: 10, rotation: 0 })
    expect(fitOf(TREE_DESIGN, 'g', boxOf, ['a', 'b'])).toBeNull()
  })
})

describe('links helpers', () => {
  it('resolves copiesOf, copyIn, linkedFrames, and framesWithout on a page only', () => {
    expect(copiesOf(LINKED, 'bg')).toEqual(['story-bg', 'wide-bg', 'tall-bg'])
    expect(copiesOf(LINKED, 'badge')).toEqual([])
    expect(copiesOf(LINKED, 'far-bg')).toEqual([])
    expect([copyIn(LINKED, 'wide', 'price'), copyIn(LINKED, 'tall', 'price')]).toEqual(['wide-price', undefined])
    expect(linkedFrames(LINKED, 'sq')).toEqual(['story', 'wide', 'tall'])
    expect(linkedFrames(LINKED, 'other')).toEqual([])
    expect(framesWithout(LINKED, 'price')).toEqual(['story', 'tall'])
    expect(framesWithout(LINKED, 'bg')).toEqual([])
  })
})

describe('masks helpers', () => {
  it('identifies masks, mask groups, active maskOf, shownAbove, and maskSpans', () => {
    const { m1, m2, under } = MASK_DESIGN.nodes
    if (!m1 || !m2 || !under) throw new Error('missing mask fixture layers')
    expect([isMask(m1), isMask(m2), isMask(under)]).toEqual([true, true, false])
    expect([
      isMaskGroup(MASK_DESIGN, 'g'),
      isMaskGroup(MASK_DESIGN, 'twice'),
      isMaskGroup(MASK_DESIGN, 'boxed'),
    ]).toEqual([true, false, false])
    expect([
      maskOf(MASK_DESIGN, 'one'),
      maskOf(MASK_DESIGN, 'two'),
      maskOf(MASK_DESIGN, 'g'),
      maskOf(MASK_DESIGN, 'gp'),
      maskOf(MASK_DESIGN, 'gone'),
      maskOf(MASK_DESIGN, 'under'),
    ]).toEqual(['m1', 'm1', 'm3', 'gm', null, null])
    expect([shownAbove(MASK_DESIGN, 'one'), shownAbove(MASK_DESIGN, 'boxed')]).toEqual(['two', null])
    expect(maskSpans(MASK_DESIGN, 'f')).toEqual([
      { mask: 'm1', masked: ['one', 'two'] },
      { mask: 'm3', masked: ['g', 'twice', 'boxed'] },
    ])
  })
})

describe('withFreshIds', () => {
  it('re-keys all pages, frames, layers, links, sections, and connectors while preserving relationships', () => {
    const before = mustParse(testDesign())
    const after = withFreshIds(before)
    const allIds = (d: Design) => [...Object.keys(d.pages), ...Object.keys(d.frames), ...Object.keys(d.nodes)]
    expect(allIds(after).filter((id) => allIds(before).includes(id))).toEqual([])
    expect(parseDesign(after).success).toBe(true)
    const linkOf = (name: string, frame: string) =>
      Object.values(after.nodes).find((n) => n.name === name && after.frames[n.parentId]?.name === frame)?.link
    expect(linkOf('Headline', 'Square')).toBe(linkOf('Headline', 'Banner'))
    expect(linkOf('Box', 'Square')).not.toBe(linkOf('Headline', 'Square'))

    const secBefore = mustParse(sectionedDesign())
    const secAfter = withFreshIds(secBefore)
    expect(parseDesign(secAfter).success).toBe(true)
    const frameId = (name: string) =>
      Object.keys(secAfter.frames).find((id) => secAfter.frames[id]?.name === name) ?? ''
    const secId = (title: string) =>
      Object.keys(secAfter.sections).find((id) => secAfter.sections[id]?.title === title) ?? ''
    expect(secAfter.frames[frameId('Story')]).toMatchObject({ sectionId: secId('Ads'), starred: true })
    expect(Object.values(secAfter.connectors).map(({ from, to }) => [from, to])).toEqual([
      [frameId('Square'), frameId('Story')],
      [secId('Ads'), frameId('Wide')],
    ])
  })
})
