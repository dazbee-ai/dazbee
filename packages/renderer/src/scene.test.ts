import { beforeAll, describe, expect, it } from 'vitest'

import type { CanvasKit } from '@dazbee/canvaskit'
import { type Design, type DesignInput, parseDesign } from '@dazbee/schema'

import { lru } from './lru.ts'
import { loadCanvasKit } from './node.ts'
import { layerPictures } from './pictures.ts'
import type { Resources } from './resources.ts'
import { render, type SceneLayer, sceneMemo } from './scene.ts'

let ck: CanvasKit

beforeAll(async () => {
  ck = await loadCanvasKit()
})

const white = [{ type: 'solid' as const, color: '#FFFFFFFF' }]
const card = { type: 'box', index: 'a1', name: 'Card', props: { x: 0, y: 0, width: 500, height: 500 } } as const
const box = {
  type: 'graphic' as const,
  index: 'a0',
  name: 'Box',
  props: {
    x: 100,
    y: 100,
    width: 200,
    height: 100,
    shape: { kind: 'rect' as const },
    fills: [{ type: 'solid' as const, color: '#FF5A36FF' }],
  },
}
const hidden = {
  type: 'graphic',
  index: 'a1',
  name: 'Hidden',
  props: { x: 0, y: 0, width: 10, height: 10, visible: false, shape: { kind: 'ellipse' } },
} as const
const headline = {
  type: 'text',
  index: 'a0',
  name: 'Headline',
  props: {
    x: 60,
    y: 600,
    width: 960,
    height: 100,
    text: 'Summer sale',
    style: { fontFamily: 'Noto Sans', fontSize: 84, color: '#111111FF' },
  },
} as const
const other = {
  type: 'graphic',
  index: 'a0',
  name: 'Other page',
  props: { x: 0, y: 0, width: 10, height: 10, shape: { kind: 'rect' } },
} as const

const input = (): DesignInput => ({
  meta: { designId: 'd1', name: 'Test' },
  pages: { p1: { name: 'Page 1', order: 'a0' }, p2: { name: 'Page 2', order: 'a1' } },
  frames: {
    'p1-sq': { pageId: 'p1', name: 'Square', width: 1080, height: 1080, x: 0, y: 0, fills: white, order: 'a0' },
    'p1-banner': { pageId: 'p1', name: 'Banner', width: 320, height: 50, x: 1280, y: 0, fills: white, order: 'a1' },
    'p2-sq': { pageId: 'p2', name: 'Square', width: 1080, height: 1080, x: 0, y: 0, order: 'a0' },
    'p2-banner': { pageId: 'p2', name: 'Banner', width: 320, height: 50, x: 1280, y: 0, order: 'a1' },
  },
  nodes: {
    card: { ...card, parentId: 'p1-sq', link: 'card' },
    box: { ...box, parentId: 'card', link: 'box' },
    hidden: { ...hidden, parentId: 'card', link: 'hidden' },
    headline: { ...headline, parentId: 'p1-sq', link: 'headline' },
    other: { ...other, parentId: 'p2-sq', link: 'other' },
    'banner-card': { ...card, parentId: 'p1-banner', link: 'card' },
    'banner-box': { ...box, parentId: 'banner-card', link: 'box' },
    'banner-hidden': { ...hidden, parentId: 'banner-card', link: 'hidden', props: { ...hidden.props, visible: true } },
    'banner-headline': {
      ...headline,
      parentId: 'p1-banner',
      link: 'headline',
      props: { ...headline.props, text: 'Sale', x: 4 },
    },
    'banner-other': { ...other, parentId: 'p2-banner', link: 'other' },
  },
})

const design = (): Design => {
  const parsed = parseDesign(input())
  if (!parsed.success) throw new Error(parsed.errors.join('\n'))
  return parsed.design
}

describe('lru and layerPictures caches', () => {
  it('memoizes hits, promotes on access, evicts LRU past limit, and clears oldest first', () => {
    const made: string[] = []
    const freed: string[] = []
    const kept = lru<string, string>(2, (value) => freed.push(value))
    const get = (key: string) =>
      kept.get(key, () => {
        made.push(key.toUpperCase())
        return key.toUpperCase()
      })
    expect([get('a'), get('a')]).toEqual(['A', 'A'])
    expect(made).toEqual(['A'])
    get('b')
    get('a')
    get('c')
    expect(freed).toEqual(['B'])
    kept.clear()
    expect(freed).toEqual(['B', 'A', 'C'])
    get('a')
    expect(made).toEqual(['A', 'B', 'C', 'A'])
  })

  it('records SkPictures once, frees evicted LRU pictures, and invalidates on resource change or delete', () => {
    const resources = (): Resources => ({ fonts: ck.FontCollection.Make(), fallbackFamilies: [], images: new Map() })
    const layer = (id: string) => ({ id }) as unknown as SceneLayer
    const pictures = layerPictures(2)
    const drawn = resources()
    const [a, b, c] = [layer('a'), layer('b'), layer('c')]
    let recordings = 0
    const pa = pictures.picture(ck, a, drawn, () => recordings++)
    expect(pictures.picture(ck, a, drawn, () => recordings++)).toBe(pa)
    expect(recordings).toBe(1)

    const pb = pictures.picture(ck, b, drawn, () => {})
    pictures.picture(ck, a, drawn, () => {})
    const pc = pictures.picture(ck, c, drawn, () => {})
    expect([pa.isDeleted(), pb.isDeleted(), pc.isDeleted()]).toEqual([false, true, false])

    const after = pictures.picture(ck, a, resources(), () => {})
    expect([pa.isDeleted(), pc.isDeleted()]).toEqual([true, true])
    pictures.delete()
    expect(after.isDeleted()).toBe(true)
  })
})

describe('render and sceneMemo', () => {
  it('builds frame tree in index order, omits hidden layers, isolates frames, and never mutates input', () => {
    const d = design()
    const before = structuredClone(d)
    const sq = render(d, 'p1-sq')
    expect(sq).toMatchObject({ frameId: 'p1-sq', width: 1080, height: 1080, fills: white })
    expect(sq.layers.map((l) => l.id)).toEqual(['headline', 'card'])
    expect(sq.layers[1]?.children.map((l) => l.id)).toEqual(['box'])

    const banner = render(d, 'p1-banner')
    expect(banner.layers[0]).toMatchObject({ id: 'banner-headline', props: { text: 'Sale', x: 4, y: 600 } })
    expect(banner.layers[1]?.children.map((l) => l.id)).toEqual(['banner-box', 'banner-hidden'])
    expect(render(d, 'p2-sq').layers.map((l) => l.id)).toEqual(['other'])
    expect(d).toEqual(before)

    for (const id of ['nope', 'p1', 'card', 'constructor']) {
      expect(() => render(d, id)).toThrow(`no frame "${id}"`)
    }
  })

  it('reuses unchanged SceneLayer references with sceneMemo and invalidates modified branches', () => {
    const memo = sceneMemo()
    const d = design()
    const first = render(d, 'p1-sq', memo)
    const [kept, changed] = first.layers
    const moved = d.nodes['box']
    if (moved?.type !== 'graphic') throw new Error('no box')
    const next: Design = { ...d, nodes: { ...d.nodes, box: { ...moved, props: { ...moved.props, x: 140 } } } }
    const second = render(next, 'p1-sq', memo)
    expect(second.layers[0]).toBe(kept)
    expect(second.layers[1]).not.toBe(changed)
    expect(second.layers[1]?.children[0]?.props.x).toBe(140)

    const copy = next.nodes['banner-headline']
    if (copy?.type !== 'text') throw new Error('no copy')
    const third = render(
      { ...next, nodes: { ...next.nodes, 'banner-headline': { ...copy, props: { ...copy.props, x: 1 } } } },
      'p1-sq',
      memo,
    )
    expect(third.layers[0]).toBe(kept)
    expect(third.layers[1]).toBe(second.layers[1])
    expect(render(next, 'p1-banner', memo).layers[0]).not.toBe(kept)
  })

  it('supports hiddenOpacity without altering layout or boolean shapes, invalidates memo, and binds variables', () => {
    const shape = (parentId: string, index: string, props: Record<string, unknown> = {}) => ({
      type: 'graphic' as const,
      parentId,
      link: `${parentId}-${index}`,
      index,
      name: index,
      props: { x: 400, y: 400, width: 50, height: 50, shape: { kind: 'rect' as const }, ...props },
    })
    const parsed = parseDesign({
      meta: { designId: 'd', name: 'Hidden' },
      pages: { p: { name: 'P', order: 'a0' } },
      frames: { sq: { pageId: 'p', name: 'Square', width: 1080, height: 1080, x: 0, y: 0, order: 'a0' } },
      nodes: {
        row: {
          type: 'box',
          parentId: 'sq',
          link: 'row',
          index: 'a0',
          name: 'Row',
          props: { x: 0, y: 0, width: 600, height: 100, layout: { direction: 'row', gap: 10 } },
        },
        a: shape('row', 'a0', { width: 100 }),
        b: shape('row', 'a1', { width: 100, visible: false }),
        c: shape('row', 'a2', { width: 100 }),
        group: {
          type: 'group',
          parentId: 'sq',
          link: 'group',
          index: 'a1',
          name: 'Group',
          props: { x: 400, y: 400, width: 50, height: 50, opacity: 0.8, visible: false },
        },
        inner: shape('group', 'a0', { visible: false }),
        shown: shape('group', 'a1'),
        mask: shape('sq', 'a2', { mask: 'alpha', visible: false }),
        bool: {
          type: 'boolean',
          parentId: 'sq',
          link: 'bool',
          index: 'a3',
          name: 'Boolean',
          props: { x: 400, y: 400, width: 50, height: 50 },
        },
        left: shape('bool', 'a0'),
        right: shape('bool', 'a1', { visible: false }),
      } as DesignInput['nodes'],
    })
    if (!parsed.success) throw new Error(parsed.errors.join('\n'))
    const byId = (layers: SceneLayer[], into = new Map<string, SceneLayer>()) => {
      for (const l of layers) {
        into.set(l.id, l)
        byId(l.children, into)
      }
      return into
    }

    const memo = sceneMemo()
    const without = byId(render(parsed.design, 'sq').layers)
    const withHidden = byId(render(parsed.design, 'sq', memo, undefined, undefined, { hiddenOpacity: 0.25 }).layers)
    expect(withHidden.get('b')?.props).toMatchObject({ visible: false, opacity: 0.25, x: 400 })
    expect(withHidden.get('group')?.props).toMatchObject({ visible: false, opacity: 0.2 })
    expect(withHidden.get('inner')?.props).toMatchObject({ visible: false, opacity: 1 })
    expect(withHidden.get('mask')?.props.mask).toBeUndefined()
    expect(withHidden.get('c')?.props).toEqual(without.get('c')?.props)
    expect(withHidden.get('bool')?.children.map((l) => l.id)).toEqual(['left'])

    // Showing ancestor group causes hidden child to become outermost hidden layer in memoized render
    const grp = parsed.design.nodes['group']
    if (grp?.type !== 'group') throw new Error('no group')
    const shownGroup: Design = {
      ...parsed.design,
      nodes: { ...parsed.design.nodes, group: { ...grp, props: { ...grp.props, visible: true } } },
    }
    expect(
      byId(render(shownGroup, 'sq', memo, undefined, undefined, { hiddenOpacity: 0.25 }).layers).get('inner')?.props
        .opacity,
    ).toBe(0.25)

    // Variable bindings for frame fills and node visibility
    const base = input()
    Object.assign(base.frames['p1-sq'] as object, { bindings: { fill: 'var:bg' } })
    Object.assign(base.nodes.box as object, { bindings: { visible: 'var:sale' } })
    Object.assign(base.nodes.hidden as object, { bindings: { visible: 'var:sale' } })
    const bound = parseDesign(base)
    if (!bound.success) throw new Error(bound.errors.join('\n'))
    const off = render(bound.design, 'p1-sq', undefined, undefined, { 'var:bg': '#0E1A16FF', 'var:sale': false })
    expect(off.fills).toEqual([{ type: 'solid', color: '#0E1A16FF' }])
    expect(off.layers.flatMap((l) => [l.id, ...l.children.map((c) => c.id)])).not.toContain('box')
    const on = render(bound.design, 'p1-sq', undefined, undefined, { 'var:bg': '#181A17FF', 'var:sale': true })
    expect(on.fills).toEqual([{ type: 'solid', color: '#181A17FF' }])
    expect(on.layers.flatMap((l) => [l.id, ...l.children.map((c) => c.id)])).toEqual(
      expect.arrayContaining(['box', 'hidden']),
    )
  })
})
