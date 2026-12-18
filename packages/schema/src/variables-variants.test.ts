import { describe, expect, it } from 'vitest'

import { mediaAssetIds, parseDesign, SCHEMA_VERSION } from './design.ts'
import { fontUses } from './font-uses.ts'
import {
  BINDABLE_PROPERTIES,
  bindablePropertyOf,
  bindFrameFills,
  Bindings,
  bindProps,
  boundValueOf,
  BrandToken,
  canBind,
  fitsProperty,
  FrameBindings,
  isBrandRef,
  isVariantRef,
  overlappingBindings,
  type TextLook,
  VALUE_KINDS,
  valueKindOf,
  VariableRef,
  variantVariableIdOf,
  varRef,
} from './variables.ts'
import {
  DesignVariants,
  type FeedRow,
  type FeedVariable,
  mergedVariantRows,
  mergedVariantVariables,
  resolveVariantVariables,
  variantFrameProvenance,
  variantLabel,
} from './variants.ts'

const RED = '#E0262BFF'
const NAVY = '#14213DFF'
const WHITE = '#FFFFFFFF'
const TYPES = ['graphic', 'box', 'boolean', 'text', 'group']

const HEADLINE: TextLook = {
  fontFamily: 'Playfair Display',
  fontWeight: 700,
  fontStyle: 'italic',
  lineHeight: 1.1,
  letterSpacing: { unit: 'percent', value: -1 },
  textCase: 'upper',
}

const LOOK_PROPS = {
  style: {
    fontFamily: 'Noto Sans',
    fontWeight: 400,
    fontStyle: 'normal',
    fontSize: 40,
    color: NAVY,
    lineHeight: 1.4,
    letterSpacing: { unit: 'percent', value: 0 },
    underline: true,
  },
  runs: [{ start: 0, end: 2, style: { fontWeight: 900 } }],
}

const FEED_VARS: FeedVariable[] = [
  { id: 'name', name: 'Product Name', type: 'text' },
  { id: 'price', name: 'Price', type: 'text' },
  { id: 'photo', name: 'Product Photo', type: 'image' },
  { id: 'accent', name: 'Brand Color', type: 'color' },
  { id: 'sale', name: 'Sale Badge', type: 'boolean' },
]

const FEED_ROWS: FeedRow[] = [
  { id: 'r1', values: { name: 'Yuzu Tonic', price: '$4.50', photo: 'asset_yuzu', accent: '#F4B844FF', sale: false } },
  {
    id: 'r2',
    values: { name: 'Matcha Latte', price: '$5.20', photo: 'asset_matcha', accent: '#3BD188FF', sale: true },
  },
]

function without(look: TextLook, key: 'fontFamily' | 'lineHeight' | 'textCase'): TextLook {
  return Object.fromEntries(Object.entries(look).filter(([k]) => k !== key)) as TextLook
}

describe('variables & bindings', () => {
  it('validates BrandToken, VariableRef, ref helpers, and VALUE_KINDS equality', () => {
    expect(BrandToken.safeParse('sale-red').success).toBe(true)
    expect(BrandToken.safeParse('Sale Red').success).toBe(false)
    for (const ok of ['brand:primary', 'var:product_name', 'var:v1'])
      expect(VariableRef.safeParse(ok).success).toBe(true)
    for (const bad of ['brand:', 'theme:primary', 'var:', 'var:bad space'])
      expect(VariableRef.safeParse(bad).success).toBe(false)
    expect([
      varRef('price'),
      isBrandRef('brand:primary'),
      isBrandRef('var:price'),
      isVariantRef('var:price'),
      variantVariableIdOf('var:price'),
      variantVariableIdOf('brand:primary'),
    ]).toEqual(['var:price', true, false, true, 'price', undefined])

    expect([VALUE_KINDS.color.same(RED, RED.toLowerCase()), VALUE_KINDS.font.same('Inter', 'inter')]).toEqual([
      true,
      false,
    ])
    const { textLook } = VALUE_KINDS
    expect(textLook.same(HEADLINE, without(HEADLINE, 'fontFamily'))).toBe(true)
    expect(textLook.same({ ...HEADLINE, textCase: 'none' }, without(HEADLINE, 'textCase'))).toBe(true)
    expect(textLook.same(HEADLINE, without(HEADLINE, 'lineHeight'))).toBe(false)
    expect(textLook.same(HEADLINE, { ...HEADLINE, fontWeight: 600 })).toBe(false)
  })

  it('reads and writes fill, image (dropping crop only on asset change), textColor (clearing gradient/image), and textStyle', () => {
    const fillProps = {
      fills: [
        { type: 'solid', color: NAVY },
        { type: 'solid', color: WHITE, opacity: 0.5 },
        { type: 'solid', color: RED, visible: false },
      ],
    }
    expect(BINDABLE_PROPERTIES.fill.read(fillProps)).toBe(WHITE)
    expect(BINDABLE_PROPERTIES.fill.write(fillProps, RED).fills[1]).toEqual({ type: 'solid', color: RED, opacity: 0.5 })
    const noSolid = { fills: [{ type: 'image', imageId: 'i' }] }
    expect(BINDABLE_PROPERTIES.fill.write(noSolid, NAVY)).toBe(noSolid)

    const crop = { x: 4, y: 4, width: 20, height: 10 }
    const imgProps = {
      fills: [
        { type: 'image', assetId: 'old-logo', fit: 'crop', crop, opacity: 0.8, filter: 'mono' },
        { type: 'image', assetId: 'hidden', fit: 'fill', opacity: 1, visible: false },
      ],
    }
    expect(BINDABLE_PROPERTIES.image.read(imgProps)).toBe('old-logo')
    expect(BINDABLE_PROPERTIES.image.write(imgProps, 'old-logo')).toBe(imgProps)
    expect(BINDABLE_PROPERTIES.image.write(imgProps, 'new-logo').fills[0]).toEqual({
      type: 'image',
      assetId: 'new-logo',
      fit: 'fit',
      opacity: 0.8,
      filter: 'mono',
    })

    const gradient = {
      type: 'linear',
      from: { x: 0, y: 0 },
      to: { x: 1, y: 0 },
      stops: [
        { offset: 0, color: RED },
        { offset: 1, color: WHITE },
      ],
    }
    const swept = { style: { fontFamily: 'Noto Sans', color: NAVY, fontSize: 40, gradient }, runs: LOOK_PROPS.runs }
    expect(BINDABLE_PROPERTIES.textColor.read(swept)).toBeUndefined()
    expect(BINDABLE_PROPERTIES.textColor.write(swept, RED).style).toEqual({
      fontFamily: 'Noto Sans',
      color: RED,
      fontSize: 40,
    })
    const imgText = {
      style: {
        fontFamily: 'Noto Sans',
        color: NAVY,
        fontSize: 40,
        image: { type: 'image', assetId: 'm', fit: 'fill', opacity: 1 },
      },
    }
    expect(BINDABLE_PROPERTIES.textColor.read(imgText)).toBeUndefined()
    expect(BINDABLE_PROPERTIES.textColor.write(imgText, RED).style).not.toHaveProperty('image')

    const written = BINDABLE_PROPERTIES.textStyle.write(LOOK_PROPS, HEADLINE)
    expect(written.style).toEqual({ ...LOOK_PROPS.style, ...HEADLINE })
    expect(written.runs).toBe(LOOK_PROPS.runs)
    expect(BINDABLE_PROPERTIES.textStyle.write(written, HEADLINE)).toBe(written)
    expect(BINDABLE_PROPERTIES.textStyle.write(written, without(HEADLINE, 'fontFamily'))).toBe(written)
    const plain: TextLook = { fontWeight: 300, fontStyle: 'normal', letterSpacing: { unit: 'px', value: 2 } }
    expect(
      BINDABLE_PROPERTIES.textStyle.write({ style: { ...LOOK_PROPS.style, textCase: 'title' } }, plain).style,
    ).not.toHaveProperty('textCase')
  })

  it('enforces Bindings schema keys, compatibility helpers, and fontUses brand resolution', () => {
    expect(Object.keys(Bindings.shape)).toEqual(Object.keys(BINDABLE_PROPERTIES))
    expect(
      Bindings.parse({ fill: 'brand:primary', text: 'var:name', visible: 'var:sale', stroke: 'brand:accent' }),
    ).toEqual({
      fill: 'brand:primary',
      text: 'var:name',
      visible: 'var:sale',
    })

    expect(TYPES.filter((t) => canBind(t, 'fill'))).toEqual(['graphic', 'box', 'boolean'])
    expect(TYPES.filter((t) => canBind(t, 'image'))).toEqual(['graphic', 'box'])
    expect(TYPES.filter((t) => canBind(t, 'textStyle'))).toEqual(['text'])
    expect(TYPES.filter((t) => canBind(t, 'visible'))).toEqual(TYPES)

    expect([
      fitsProperty('fill', RED),
      fitsProperty('fill', 'red'),
      fitsProperty('fontFamily', ' '),
      fitsProperty('image', 'logo-1'),
      fitsProperty('image', 'a logo'),
      fitsProperty('textStyle', HEADLINE),
      fitsProperty('textStyle', { ...HEADLINE, fontWeight: 950 }),
    ]).toEqual([true, false, false, true, false, true, false])
    expect([overlappingBindings('textStyle'), overlappingBindings('fontFamily'), overlappingBindings('fill')]).toEqual([
      ['fontFamily'],
      ['textStyle'],
      [],
    ])
    expect([
      bindablePropertyOf('text', 'color'),
      bindablePropertyOf('text', 'textLook'),
      bindablePropertyOf('graphic', 'image'),
      bindablePropertyOf('group', 'color'),
    ]).toEqual(['textColor', 'textStyle', 'image', undefined])
    expect(valueKindOf('fill').unfit).toBe('colours are #RRGGBBAA')
    expect(boundValueOf('graphic', { fills: [{ type: 'solid', color: RED }] }, 'color')).toBe(RED)

    const base = {
      meta: { designId: 'd', name: 'Kit' },
      pages: { p1: { name: 'P', order: 'a0' } },
      frames: { sq: { pageId: 'p1', name: 'Sq', width: 100, height: 100, x: 0, y: 0, fills: [], order: 'a0' } },
      nodes: {
        t: {
          type: 'text',
          parentId: 'sq',
          link: 't',
          index: 'a0',
          name: 'T',
          bindings: { fontFamily: 'brand:heading' },
          props: {
            x: 0,
            y: 0,
            width: 10,
            height: 10,
            text: 'Hi',
            style: { fontFamily: 'Noto Sans', fontSize: 10, color: NAVY },
          },
        },
      },
    }
    const parsed = parseDesign(base)
    if (!parsed.success) throw new Error(parsed.errors.join('\n'))
    expect(fontUses(parsed.design, { 'brand:heading': 'Playfair Display' }).map((u) => u.family)).toEqual([
      'Playfair Display',
    ])
    expect(fontUses(parsed.design, { 'brand:heading': ' ' }).map((u) => u.family)).toEqual(['Noto Sans'])
    expect(
      parseDesign({ ...base, nodes: { t: { ...base.nodes.t, bindings: { fontFamily: 'brand:Heading' } } } }).success,
    ).toBe(false)
  })

  it('applies bindProps across fill, image, textStyle precedence, text (clearing stale runs), and visible', () => {
    const fills = [{ type: 'solid', color: WHITE }]
    expect(bindProps('graphic', { fills }, { fill: 'brand:primary' }, { 'brand:primary': RED }).fills[0]?.color).toBe(
      RED,
    )
    expect(bindProps('group', { fills }, { fill: 'brand:primary' }, { 'brand:primary': RED })).toEqual({ fills })
    expect(bindProps('graphic', { fills }, { fill: 'brand:primary' }, { 'brand:primary': 'Inter' }).fills).toBe(fills)

    const styled = bindProps(
      'text',
      LOOK_PROPS,
      { fontFamily: 'brand:body', textStyle: 'brand:headline' },
      { 'brand:body': 'Inter', 'brand:headline': HEADLINE },
    )
    expect(styled.style.fontFamily).toBe('Playfair Display')

    const textProps = {
      text: 'Matcha',
      runs: [{ start: 0, end: 6, style: { fontWeight: 700 } }],
      style: LOOK_PROPS.style,
    }
    const changedText = bindProps('text', textProps, { text: 'var:name' }, { 'var:name': 'Yuzu' })
    expect([changedText.text, changedText.runs]).toEqual(['Yuzu', []])
    expect(bindProps('text', textProps, { text: 'var:name' }, { 'var:name': 'Matcha' })).toBe(textProps)

    const vis = { visible: true, opacity: 1 }
    expect(bindProps('group', vis, { visible: 'var:sale' }, { 'var:sale': false }).visible).toBe(false)
    expect(bindProps('group', vis, { visible: 'var:sale' }, { 'var:sale': 'false' })).toBe(vis)
  })

  it('binds FrameBindings and draws bound fills onto empty backgrounds without mutating fallbacks', () => {
    expect(FrameBindings.parse({ fill: 'var:bg', image: 'var:hero' })).toEqual({ fill: 'var:bg', image: 'var:hero' })
    const solid = [{ type: 'solid' as const, color: NAVY }]
    expect(bindFrameFills(solid, { fill: 'var:bg' }, { 'var:bg': RED })).toEqual([{ type: 'solid', color: RED }])
    expect(bindFrameFills(solid, { fill: 'var:bg' }, {})).toBe(solid)

    const empty: never[] = []
    expect(bindFrameFills(empty, { fill: 'var:bg' }, { 'var:bg': RED })).toEqual([{ type: 'solid', color: RED }])
    expect(bindProps('box', { fills: empty }, { image: 'var:photo' }, { 'var:photo': 'latte' }).fills).toEqual([
      { type: 'image', assetId: 'latte', opacity: 1, fit: 'fit' },
    ])
    expect(empty).toEqual([])
  })
})

describe('variants', () => {
  it('validates DesignVariants and merges feed + local variables and rows', () => {
    const dv = DesignVariants.parse({
      feedId: 'feed_drinks',
      localVariables: [
        { id: 'name', name: 'Duplicate Ignored', type: 'text' },
        { id: 'tagline', name: 'Tagline', type: 'text' },
      ],
      localRows: [{ id: 'r_local', values: { name: 'Hojicha', price: '$5.50' } }],
      designOverrides: { r2: { price: '$4.99' } },
      frameOverrides: { r2: { story: { photo: 'asset_matcha_9x16' } } },
    })
    expect(mergedVariantVariables(FEED_VARS, dv).map((v) => v.id)).toEqual([
      'name',
      'price',
      'photo',
      'accent',
      'sale',
      'tagline',
    ])
    expect(mergedVariantRows(FEED_ROWS, dv).map((r) => [r.id, r.source])).toEqual([
      ['r1', 'feed'],
      ['r2', 'feed'],
      ['r_local', 'local'],
    ])
  })

  it('resolves 3-tier precedence (feed -> design -> frame) alongside brand variables and explicit null clearing', () => {
    const dv: DesignVariants = {
      feedId: 'feed_drinks',
      designOverrides: { r2: { price: '$4.99', accent: '#11AA55FF' } },
      frameOverrides: { r2: { story: { photo: 'asset_matcha_9x16', price: '$4.50' } } },
    }
    const onSquare = resolveVariantVariables({
      brandVariables: { 'brand:primary': '#3355FFFF' },
      feedVariables: FEED_VARS,
      feedRows: FEED_ROWS,
      designVariants: dv,
      variantId: 'r2',
      frameId: 'square',
    })
    expect(onSquare.variables).toEqual({
      'brand:primary': '#3355FFFF',
      'var:name': 'Matcha Latte',
      'var:price': '$4.99',
      'var:photo': 'asset_matcha',
      'var:accent': '#11AA55FF',
      'var:sale': true,
    })
    expect(onSquare.provenance).toEqual({
      name: 'feed',
      price: 'design',
      photo: 'feed',
      accent: 'design',
      sale: 'feed',
    })

    const onStory = resolveVariantVariables({
      feedVariables: FEED_VARS,
      feedRows: FEED_ROWS,
      designVariants: { ...dv, frameOverrides: { r2: { story: { photo: null, price: '$4.50' } } } },
      variantId: 'r2',
      frameId: 'story',
    })
    expect(onStory.cells.photo).toBeNull()
    expect(onStory.variables['var:photo']).toBeUndefined()
    expect(onStory.variables['var:price']).toBe('$4.50')
    expect(onStory.provenance).toMatchObject({ photo: 'frame', price: 'frame', accent: 'design' })
  })

  it('reports variantFrameProvenance, derives variantLabel, and integrates with SCHEMA_VERSION 25 Design parsing', () => {
    expect(SCHEMA_VERSION).toBe(25)
    const dv: DesignVariants = {
      feedId: 'feed_drinks',
      designOverrides: { r2: { price: '$4.99' } },
      frameOverrides: { r2: { story: { photo: 'asset_matcha_9x16' } } },
    }
    expect([
      variantFrameProvenance(dv, 'r1', 'square'),
      variantFrameProvenance(dv, 'r2', 'square'),
      variantFrameProvenance(dv, 'r2', 'story'),
    ]).toEqual(['feed', 'design', 'frame'])
    const matcha = FEED_ROWS[1]
    if (!matcha) throw new Error('expected matcha row')
    expect(variantLabel(matcha, FEED_VARS, 1)).toBe('Matcha Latte')
    expect(variantLabel({ values: { sale: true } }, FEED_VARS, 3)).toBe('Variant 4')

    const parsed = parseDesign({
      meta: { designId: 'd1', name: 'Launch', variants: dv },
      pages: { p1: { name: 'Page 1', order: 'a0' } },
      frames: {
        f1: {
          pageId: 'p1',
          name: 'Story 9:16',
          width: 1080,
          height: 1920,
          x: 0,
          y: 0,
          fills: [{ type: 'image', assetId: 'fallback_bg', fit: 'fill', opacity: 1 }],
          bindings: { image: 'var:bg_photo' },
          order: 'a0',
        },
      },
      nodes: {},
    })
    if (!parsed.success) throw new Error(parsed.errors.join('\n'))
    expect(parsed.design.meta.variants?.feedId).toBe('feed_drinks')
    expect(mediaAssetIds(parsed.design, undefined, { 'var:bg_photo': 'override_bg' }).images).toEqual(['override_bg'])
  })
})
