// Layers panel tree model: topmost-first rows, linked-frame onlyHere marks, mask arrows, keyboard navigation (LTR/RTL), and range click selection.
import { describe, expect, it } from 'vitest'

import { Design, type DesignInput } from '@dazbee/schema'

import { arrowStep, opensFor, rowClick, treeRows } from './layer-tree.ts'

type Input = DesignInput['nodes'][string]

const shape = (parentId: string, index: string, name: string, link: string): Input => ({
  type: 'graphic',
  parentId,
  index,
  name,
  link,
  props: { x: 0, y: 0, width: 10, height: 10, shape: { kind: 'rect' } },
})
const group = (parentId: string, index: string, name: string, link: string): Input => ({
  type: 'group',
  parentId,
  index,
  name,
  link,
  props: { x: 0, y: 0, width: 10, height: 10 },
})
const mask = (input: Input): Input => ({ ...input, props: { ...input.props, mask: 'alpha' } }) as Input
const hidden = (input: Input): Input => ({ ...input, props: { ...input.props, visible: false } }) as Input
const frame = (pageId: string, name: string, width: number, height: number, order: string) => ({
  pageId,
  name,
  width,
  height,
  x: 0,
  y: 0,
  order,
})

const DESIGN: Design = Design.parse({
  meta: { designId: 'd', name: 'Summer sale' },
  pages: { p1: { name: 'Page 1', order: 'a0' }, p2: { name: 'Page 2', order: 'a1' } },
  frames: {
    story: frame('p1', 'Sale story', 1080, 1920, 'a1'),
    square: frame('p1', 'Sale square', 1080, 1080, 'a0'),
    fresh: frame('p1', 'Fresh square', 1080, 1080, 'a2'),
    other: frame('p2', 'Other', 300, 250, 'a0'),
  },
  nodes: {
    photo: group('square', 'a0', 'Photo', 'L-photo'),
    picture: shape('photo', 'a0', 'Picture', 'L-picture'),
    head: shape('square', 'a1', 'Headline', 'L-head'),
    badge: shape('square', 'a2', 'Badge', 'L-badge'),
    sPhoto: group('story', 'a0', 'Photo', 'L-photo'),
    sPicture: shape('sPhoto', 'a0', 'Picture', 'L-picture'),
    sHead: shape('story', 'a1', 'Headline', 'L-head'),
    fHead: shape('fresh', 'a0', 'Headline', 'L-fresh-head'),
    oHead: shape('other', 'a0', 'Headline', 'L-head'),
  },
})

const MASKED: Design = Design.parse({
  meta: { designId: 'm', name: 'Masks' },
  pages: { p1: { name: 'Page 1', order: 'a0' } },
  frames: { masks: frame('p1', 'Masks', 1080, 1080, 'a0') },
  nodes: {
    base: shape('masks', 'a0', 'Base', 'L-base'),
    mg: group('masks', 'a1', 'Mask group', 'L-mg'),
    ellipse: mask(shape('mg', 'a0', 'Ellipse', 'L-ellipse')),
    photo: shape('mg', 'a1', 'Photo', 'L-photo'),
    card: group('mg', 'a2', 'Card', 'L-card'),
    back: shape('card', 'a0', 'Back', 'L-back'),
    title: shape('mg', 'a3', 'Title', 'L-title'),
    loose: mask(shape('masks', 'a2', 'Loose', 'L-loose')),
    badge: shape('masks', 'a3', 'Badge', 'L-badge'),
  },
})

const changed = (design: Design, id: string, change: (input: Input) => Input): Design =>
  Design.parse({ ...design, nodes: { ...design.nodes, [id]: change(design.nodes[id] as Input) } })
const listed = (rows: ReturnType<typeof treeRows>['rows']) => rows.map((r) => `${'  '.repeat(r.depth)}${r.node.name}`)

describe('layer-tree', () => {
  it('lists frame layers topmost-first with nested open groups and marks onlyHere on linked frames', () => {
    expect(listed(treeRows(DESIGN, 'square', new Set(['photo', 'sPhoto'])).rows)).toEqual([
      'Badge',
      'Headline',
      'Photo',
      '  Picture',
    ])
    expect(treeRows(DESIGN, 'gone', new Set()).rows).toEqual([])
    expect(treeRows(DESIGN, 'square', new Set(['photo'])).rows.flatMap((r) => (r.onlyHere ? [r.id] : []))).toEqual([
      'badge',
    ])
    expect(treeRows(DESIGN, 'fresh', new Set()).rows.flatMap((r) => (r.onlyHere ? [r.id] : []))).toEqual([])
  })

  it('computes mask arrows across open nested groups while skipping hidden or empty masks', () => {
    const arrowsOf = (design: Design, open: string[]) => {
      const { rows, arrows } = treeRows(design, 'masks', new Set(open))
      return arrows.map(({ from, to, depth }) => `${rows[from]?.node.name} → ${rows[to]?.node.name} at ${depth}`)
    }
    expect(arrowsOf(MASKED, ['mg'])).toEqual(['Title → Ellipse at 1', 'Badge → Loose at 0'])
    expect(arrowsOf(MASKED, [])).toEqual(['Badge → Loose at 0'])
    expect(arrowsOf(changed(MASKED, 'ellipse', hidden), ['mg'])).toEqual(['Badge → Loose at 0'])
    expect(arrowsOf(changed(MASKED, 'title', hidden), ['mg'])).toEqual(['Card → Ellipse at 1', 'Badge → Loose at 0'])
    expect(arrowsOf(changed(MASKED, 'badge', mask), ['mg'])).toEqual(['Title → Ellipse at 1'])
  })

  it('opens ancestor groups and Mask groups themselves in opensFor', () => {
    expect(opensFor(DESIGN, ['picture'])).toEqual(['photo'])
    expect(opensFor(DESIGN, ['gone'])).toEqual([])
    expect(opensFor(MASKED, ['mg'])).toEqual(['mg'])
    expect(opensFor(MASKED, ['card'])).toEqual(['mg'])
  })

  it('steps keyboard focus up/down/in/out across groups and swaps left/right in RTL', () => {
    const open = new Set(['photo'])
    const { rows } = treeRows(DESIGN, 'square', open)
    const at = (id: string) => rows.findIndex((r) => r.id === id)
    const step = (from: string, key: string, rtl = false) => {
      const to = arrowStep(rows, at(from), key, open, rtl)
      return to === null ? null : 'go' in to ? to.go.id : `${to.open ? 'open' : 'close'} ${to.toggle}`
    }
    expect([step('badge', 'ArrowDown'), step('badge', 'ArrowUp'), step('head', 'End')]).toEqual([
      'head',
      null,
      'picture',
    ])
    expect(arrowStep(treeRows(DESIGN, 'square', new Set()).rows, 2, 'ArrowRight', new Set(), false)).toEqual({
      toggle: 'photo',
      open: true,
    })
    expect([step('photo', 'ArrowRight'), step('photo', 'ArrowLeft'), step('picture', 'ArrowLeft')]).toEqual([
      'picture',
      'close photo',
      'photo',
    ])
    expect([step('photo', 'ArrowLeft', true), step('picture', 'ArrowRight', true)]).toEqual(['picture', 'photo'])
  })

  it('handles plain, mod, shift range, shift+mod additive, and stale/fallback anchor clicks', () => {
    const { rows } = treeRows(DESIGN, 'square', new Set(['photo']))
    const plain = { shift: false, mod: false }
    const shift = { shift: true, mod: false }
    const mod = { shift: false, mod: true }
    const both = { shift: true, mod: true }
    expect(rowClick(rows, 'head', plain, ['badge'], 'badge')).toEqual({ select: ['head'], anchor: 'head' })
    expect(rowClick(rows, 'head', mod, ['badge'], 'badge')).toEqual({ toggle: 'head', anchor: 'head' })
    expect(rowClick(rows, 'picture', shift, ['badge'], 'badge')).toEqual({
      select: ['badge', 'head', 'photo', 'picture'],
      anchor: 'badge',
    })
    expect(rowClick(rows, 'photo', both, ['sPhoto', 'badge'], 'badge')).toEqual({
      select: ['sPhoto', 'badge', 'head', 'photo'],
      anchor: 'badge',
    })
    expect(rowClick(rows, 'head', shift, ['badge'], null)).toEqual({ toggle: 'head', anchor: 'head' })
    expect(rowClick(rows, 'photo', shift, ['picture'], 'badge', 'head')).toEqual({
      select: ['head', 'photo'],
      anchor: 'head',
    })
  })
})
