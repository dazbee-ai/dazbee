// Bound-property edit teardown (endingEditedBindings) and variants/feed/var:* commands.
import { describe, expect, it } from 'vitest'

import {
  BINDABLE_PROPERTIES,
  type BindableProperty,
  canBind,
  type Design,
  type DesignInput,
  type Layer,
  type Paint,
  styleOf,
  VALUE_KINDS,
} from '@dazbee/schema'

import { openSession } from '../session.ts'
import { type DesignStore, readDesign } from '../store.ts'
import { casesOf, COMMAND_INPUTS, type Path, sweepWorld } from '../test-commands.ts'
import { HEADLINE_LOOK, kindsDesign, openTestSession, testDesign } from '../test-design.ts'
import { forkTestStore, openTestStore } from '../test-store.ts'
import { seeded } from '../test-walk.ts'
import { COMMANDS } from './index.ts'

const PRIMARY = '#FF5A36FF'
const IMAGE: Paint = { type: 'image', assetId: 'photo', fit: 'fill', opacity: 1 }
const LOGO: Paint = { type: 'image', assetId: 'logo-1', fit: 'fit', opacity: 1 }
const MARK = { versionId: 'v1', kind: 'named', name: 'Sent to client', takenAt: '2026-11-16T14:30:00.000Z' } as const

function boundDesign(): DesignInput {
  const design = testDesign()
  Object.assign(design.nodes.box as object, { bindings: { fill: 'brand:primary' } })
  Object.assign(design.nodes.headline as object, { bindings: { textColor: 'brand:ink', fontFamily: 'brand:heading' } })
  return design
}

function styledDesign(): DesignInput {
  const design = testDesign()
  const headline = design.nodes.headline as { props: { style: object } }
  Object.assign(headline, {
    props: { ...headline.props, style: { ...headline.props.style, ...HEADLINE_LOOK } },
    bindings: { textColor: 'brand:ink', textStyle: 'brand:headline' },
  })
  return design
}

function logoDesign(): DesignInput {
  const design = testDesign()
  const box = design.nodes.box as { props: object }
  Object.assign(box, { props: { ...box.props, fills: [LOGO] }, bindings: { image: 'brand:logo' } })
  return design
}

function boundEverywhere(design: DesignInput): DesignInput {
  for (const node of Object.values(design.nodes)) {
    const props = node.props as Record<string, unknown>
    const bindings = Object.fromEntries(
      Object.entries(BINDABLE_PROPERTIES)
        .filter(([property, entry]) => canBind(node.type, property as BindableProperty) && entry.read(props))
        .map(([property]) => [property, `brand:${property.toLowerCase()}`]),
    )
    if (Object.keys(bindings).length > 0) Object.assign(node, { bindings })
  }
  return design
}

function inBroughtProps(path: Path | undefined) {
  if (!path) return false
  const [first, second, , fourth] = path
  return (first === 'layer' && second === 'props') || (first === 'tree' && second === 'nodes' && fourth === 'props')
}

function open(design = boundDesign()) {
  const store = openTestStore(design)
  const tab = openTestSession(store)
  const layer = (id: string) => readDesign(store).nodes[id] as Layer
  const style = (id: string) => (layer(id).props as { style: Record<string, unknown> }).style
  const fill = (fills: Paint[]) => tab.run('node.update', { ids: ['box'], patch: { fills } })
  return { store, tab, layer, style, fill, design: () => readDesign(store) }
}

function changedUnderBinding(before: Design, after: Design): string[] {
  return Object.entries(before.nodes).flatMap(([id, was]) => {
    const now = after.nodes[id]
    if (!now) return []
    return Object.entries(now.bindings ?? {}).flatMap(([property, ref]) => {
      const { read, kind } = BINDABLE_PROPERTIES[property as BindableProperty]
      if (
        was.bindings?.[property as BindableProperty] !== ref ||
        VALUE_KINDS[kind].same(read(was.props), read(now.props))
      )
        return []
      return [`${id}'s ${property} changed while still bound to ${ref}`]
    })
  })
}

describe('endingEditedBindings', () => {
  it('ends fill, textColor, and fontFamily bindings on hand edits with undo/redo, leaving linked copies bound', () => {
    const { tab, layer, style, fill } = open()
    fill([{ type: 'solid', color: '#00FF00FF' }])
    expect(layer('box').bindings).toBeUndefined()
    tab.undo()
    expect(layer('box').bindings).toEqual({ fill: 'brand:primary' })
    tab.redo()
    expect(layer('box').bindings).toBeUndefined()

    tab.run('node.update', { ids: ['headline'], patch: { style: { ...style('headline'), color: '#00AA00FF' } } })
    expect(layer('headline').bindings).toEqual({ fontFamily: 'brand:heading' })
    tab.run('node.update', { ids: ['headline'], patch: { style: { ...style('headline'), fontFamily: 'Inter' } } })
    expect(layer('headline').bindings).toBeUndefined()
    tab.undo()
    expect(layer('headline').bindings).toEqual({ fontFamily: 'brand:heading' })

    const s2 = open(boundEverywhere(testDesign()))
    s2.fill([{ type: 'solid', color: '#00FF00FF' }])
    expect(s2.layer('box').bindings).toBeUndefined()
    expect(s2.layer('banner-box').bindings).toEqual({ fill: 'brand:fill' })
  })

  it('keeps bindings on non-value edits (paint opacity, stacking, case, fontSize, run style, duplicate) and ends on value changes', () => {
    const keptFills: Paint[][] = [
      [{ type: 'solid', color: PRIMARY, opacity: 0.5 }],
      [IMAGE, { type: 'solid', color: PRIMARY }],
      [{ type: 'solid', color: PRIMARY.toLowerCase() }],
    ]
    for (const fills of keptFills) {
      const { layer, fill } = open()
      fill(fills)
      expect(layer('box').bindings).toEqual({ fill: 'brand:primary' })
    }

    const endedFills: Paint[][] = [
      [{ type: 'solid', color: PRIMARY, visible: false }],
      [],
      [IMAGE],
      [{ type: 'solid', color: '#FF5A3680' }],
    ]
    for (const fills of endedFills) {
      const { layer, fill } = open()
      fill(fills)
      expect(layer('box').bindings).toBeUndefined()
    }

    const { tab, layer, style, store } = open()
    tab.run('node.update', {
      ids: ['headline'],
      patch: { width: 1920, style: { ...style('headline'), fontSize: 168 } },
    })
    tab.run('text.edit', { id: 'headline', op: { kind: 'style', at: 0, length: 6, style: { color: '#00AA00FF' } } })
    expect(layer('headline').bindings).toEqual({ textColor: 'brand:ink', fontFamily: 'brand:heading' })
    const [copy] = tab.run('node.duplicate', { ids: ['box'] }) as string[]
    expect(readDesign(store).nodes[copy ?? '']?.bindings).toEqual({ fill: 'brand:primary' })
  })

  it('handles brand:logo and brand:textStyle bindings on hand edits, keeping non-bound tweaks and ending on bound changes', () => {
    const logo = open(logoDesign())
    logo.fill([{ ...LOGO, fit: 'crop', crop: { x: 0, y: 0, width: 10, height: 10 }, opacity: 0.5 }])
    expect(logo.layer('box').bindings).toEqual({ image: 'brand:logo' })
    logo.fill([{ ...LOGO, assetId: 'photo' }])
    expect(logo.layer('box').bindings).toBeUndefined()
    logo.tab.undo()
    expect(logo.layer('box').bindings).toEqual({ image: 'brand:logo' })
    logo.fill([{ ...LOGO, visible: false }])
    expect(logo.layer('box').bindings).toBeUndefined()

    const styled = open(styledDesign())
    styled.tab.run('node.update', {
      ids: ['headline'],
      patch: { style: { ...styled.style('headline'), fontSize: 168, underline: true } },
    })
    expect(styled.layer('headline').bindings).toEqual({ textColor: 'brand:ink', textStyle: 'brand:headline' })
    styled.tab.run('node.update', {
      ids: ['headline'],
      patch: { style: { ...styled.style('headline'), fontWeight: 900 } },
    })
    expect(styled.layer('headline').bindings).toEqual({ textColor: 'brand:ink' })
    styled.tab.undo()
    expect(styled.layer('headline').bindings).toEqual({ textColor: 'brand:ink', textStyle: 'brand:headline' })
  })

  it('enforces binding teardown inside batches/gestures and lets binding-setting commands write new bindings', () => {
    const b = open(testDesign())
    b.tab.batch(() => {
      b.tab.run('node.bind', { ids: ['headline'], property: 'textColor', ref: 'brand:ink', value: '#222222FF' })
      b.tab.run('node.update', { ids: ['headline'], patch: { style: { ...b.style('headline'), color: '#00AA00FF' } } })
    })
    expect(b.layer('headline').bindings).toBeUndefined()
    b.tab.undo()
    expect(b.style('headline').color).toBe('#111111FF')

    const g = open()
    g.tab.gesture(() => {
      g.tab.run('node.update', { ids: ['box'], patch: { x: 120 } })
      g.tab.run('node.update', { ids: ['box'], patch: { fills: [{ type: 'solid', color: '#00FF00FF' }] } })
    })
    expect(g.layer('box').bindings).toBeUndefined()
    g.tab.undo()
    expect(g.layer('box').bindings).toEqual({ fill: 'brand:primary' })

    // Commands that set bindings preserve them
    const s = open()
    s.tab.run('node.bind', { ids: ['box'], property: 'fill', ref: 'brand:accent', value: '#00AA00FF' })
    expect(s.layer('box').bindings).toEqual({ fill: 'brand:accent' })
    const st = { ...styleOf(s.layer('box')), fills: [{ type: 'solid' as const, color: '#14213DFF' }] }
    s.tab.run('node.style', { ids: ['box'], style: st })
    expect(s.layer('box').bindings).toEqual({ fill: 'brand:accent' })
    const version = structuredClone(readDesign(s.store))
    Object.assign(version.nodes.box as object, {
      props: { ...version.nodes.box?.props, fills: [{ type: 'solid', color: '#111111FF' }] },
    })
    s.tab.run('design.restore', { design: version, mark: MARK })
    expect(s.layer('box').bindings).toEqual({ fill: 'brand:accent' })
  })

  it('every command that sets no bindings leaves every bound property unbound or unchanged', () => {
    const worlds = (
      [
        ['kinds', kindsDesign],
        ['linked', testDesign],
      ] as const
    ).map(([title, make]) => {
      const store = openTestStore(boundEverywhere(make()))
      const session = openSession(store)
      const world = sweepWorld(session, seeded(1))
      session.destroy()
      return { title, store, world, before: readDesign(store) }
    })
    const names = Object.keys(COMMANDS).filter(
      (name) => !(COMMANDS as Record<string, { setsBindings?: true }>)[name]?.setsBindings,
    )
    const problems: string[] = []
    for (const name of names) {
      for (const { title, store, world, before } of worlds) {
        let fork: DesignStore = forkTestStore(store)
        let tab = openSession(fork)
        for (const input of COMMAND_INPUTS[name]?.(world) ?? []) {
          for (const one of casesOf(input, world).filter((v) => !v.refused && !inBroughtProps(v.path))) {
            try {
              tab.run(name as never, one.input as never)
            } catch {
              continue
            }
            for (const p of changedUnderBinding(before, readDesign(fork)))
              problems.push(`${name} on ${title} (${one.label}): ${p}`)
            tab.destroy()
            fork = forkTestStore(store)
            tab = openSession(fork)
          }
        }
        tab.destroy()
      }
    }
    expect(problems.slice(0, 10)).toEqual([])
  })
})

describe('variants commands & var:* bindings', () => {
  it('manages feeds, 3-tier Design/Frame overrides (set/promote/reset), and local variables/rows with undo', () => {
    const { tab, design } = open(testDesign())
    tab.run('variants.attachFeed', { feedId: 'feed_drinks' })
    expect(design().meta.variants).toEqual({ feedId: 'feed_drinks' })
    tab.run('variants.detachFeed', {})
    expect(design().meta.variants).toBeUndefined()
    tab.undo()
    expect(design().meta.variants).toEqual({ feedId: 'feed_drinks' })

    tab.run('variants.setOverride', { variantId: 'r2', variableId: 'price', value: '$4.99' })
    tab.run('variants.setOverride', { variantId: 'r2', frameId: 'banner', variableId: 'photo', value: 'asset_matcha' })
    tab.run('variants.setOverride', { variantId: 'r2', frameId: 'sq', variableId: 'photo', value: 'asset_square' })
    tab.run('variants.promoteOverride', { variantId: 'r2', frameId: 'banner', variableId: 'photo' })
    expect(design().meta.variants?.designOverrides).toEqual({ r2: { price: '$4.99', photo: 'asset_matcha' } })
    expect(design().meta.variants?.frameOverrides).toBeUndefined()

    tab.run('variants.resetOverride', { variantId: 'r2', variableId: 'photo' })
    expect(design().meta.variants?.designOverrides).toEqual({ r2: { price: '$4.99' } })
    tab.undo()
    expect(design().meta.variants?.designOverrides?.r2?.photo).toBe('asset_matcha')

    const local = open(testDesign())
    local.tab.run('variants.upsertLocalVariable', { id: 'name', name: 'Product Name', type: 'text' })
    local.tab.run('variants.upsertLocalRow', { id: 'r1', values: { name: 'Yuzu Tonic' } })
    expect(local.design().meta.variants?.localRows).toEqual([{ id: 'r1', values: { name: 'Yuzu Tonic' } }])
    local.tab.run('variants.removeLocalRow', { id: 'r1' })
    local.tab.run('variants.removeLocalVariable', { id: 'name' })
    expect(local.design().meta.variants).toBeUndefined()
  })

  it('syncs var:* bindings across linked copies (single-layer unbind), keeps var:* on hand edits, supports frame.bind, and checks per-property locks', () => {
    const { tab, design } = open(testDesign())
    tab.run('node.bind', { ids: ['headline'], property: 'text', ref: 'var:product_name', value: 'Matcha Latte' })
    expect(design().nodes.headline?.bindings?.text).toBe('var:product_name')
    expect(design().nodes['banner-headline']?.bindings?.text).toBe('var:product_name')
    tab.run('node.bind', { ids: ['headline'], property: 'text', ref: null })
    expect(design().nodes.headline?.bindings?.text).toBeUndefined()
    expect(design().nodes['banner-headline']?.bindings?.text).toBe('var:product_name')

    // var:* survives hand edit while brand:* auto-detaches
    tab.run('node.bind', { ids: ['box'], property: 'fill', ref: 'var:brand_color', value: '#3BD188FF' })
    tab.run('node.update', { ids: ['box'], patch: { fills: [{ type: 'solid', color: '#FF0000FF' }] } })
    expect(design().nodes.box?.bindings?.fill).toBe('var:brand_color')
    tab.run('node.bind', { ids: ['box'], property: 'fill', ref: 'brand:primary', value: '#3355FFFF' })
    tab.run('node.update', { ids: ['box'], patch: { fills: [{ type: 'solid', color: '#00FF00FF' }] } })
    expect(design().nodes.box?.bindings?.fill).toBeUndefined()

    // frame.bind per-property split + auto-detach brand:* while keeping var:*
    tab.run('frame.bind', { frameId: 'sq', property: 'fill', ref: 'brand:primary', value: '#112233FF' })
    tab.run('frame.bind', { frameId: 'sq', property: 'image', ref: 'var:bg_img', value: 'asset_bg' })
    tab.run('frame.update', {
      frameId: 'sq',
      fills: [
        { type: 'solid', color: '#445566FF' },
        { type: 'image', assetId: 'asset_bg', fit: 'fill' },
      ],
    })
    expect(design().frames.sq?.bindings).toEqual({ image: 'var:bg_img' })
    tab.run('frame.bind', { frameId: 'sq', property: 'image', ref: null })
    expect(design().frames.sq?.bindings).toBeUndefined()

    // Per-property locks: text requires content lock; visible requires none
    tab.run('node.lock', { ids: ['headline'], lock: { content: true } })
    expect(() => tab.run('node.bind', { ids: ['headline'], property: 'text', ref: 'var:title', value: 'Hi' })).toThrow(
      /locked \(content\)/,
    )
    tab.run('node.lock', { ids: ['headline'], lock: { content: false, style: true } })
    tab.run('node.bind', { ids: ['headline'], property: 'text', ref: 'var:title', value: 'Hi' })
    expect(design().nodes.headline?.bindings?.text).toBe('var:title')
    tab.run('node.lock', { ids: ['box'], lock: { style: true } })
    tab.run('node.bind', { ids: ['box'], property: 'visible', ref: 'var:show_box', value: false })
    expect(design().nodes.box?.props.visible).toBe(false)
  })
})
