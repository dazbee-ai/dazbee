import { describe, expect, it } from 'vitest'

import { mediaAssetIds, parseDesign, SCHEMA_VERSION } from './design.ts'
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

const FEED_VARS: FeedVariable[] = [
  { id: 'name', name: 'Product Name', type: 'text' },
  { id: 'price', name: 'Price', type: 'text' },
  { id: 'photo', name: 'Product Photo', type: 'image' },
  { id: 'accent', name: 'Brand Color', type: 'color' },
  { id: 'sale', name: 'Sale Badge', type: 'boolean' },
]

const FEED_ROWS: FeedRow[] = [
  {
    id: 'r1',
    values: { name: 'Yuzu Tonic', price: '$4.50', photo: 'asset_yuzu', accent: '#F4B844FF', sale: false },
  },
  {
    id: 'r2',
    values: { name: 'Matcha Latte', price: '$5.20', photo: 'asset_matcha', accent: '#3BD188FF', sale: true },
  },
]

describe('DesignVariants', () => {
  it('validates sparse overrides and local rows cleanly', () => {
    const parsed = DesignVariants.parse({
      feedId: 'feed_drinks',
      localVariables: [{ id: 'tagline', name: 'Tagline', type: 'text' }],
      localRows: [{ id: 'r3', values: { name: 'Cold Brew', sale: true } }],
      designOverrides: { r2: { price: '$4.99' } },
      frameOverrides: { r2: { story: { photo: 'asset_matcha_9x16' } } },
    })
    expect(parsed.feedId).toBe('feed_drinks')
    expect(parsed.frameOverrides?.r2?.story?.photo).toBe('asset_matcha_9x16')
  })
})

describe('mergedVariantVariables and mergedVariantRows', () => {
  it('merges feed and design-local variables and rows without mutating inputs', () => {
    const dv: DesignVariants = {
      feedId: 'feed_drinks',
      localVariables: [
        { id: 'name', name: 'Duplicate Ignored', type: 'text' },
        { id: 'tagline', name: 'Tagline', type: 'text' },
      ],
      localRows: [{ id: 'r_local', values: { name: 'Hojicha', price: '$5.50' } }],
    }
    const vars = mergedVariantVariables(FEED_VARS, dv)
    expect(vars.map((v) => v.id)).toEqual(['name', 'price', 'photo', 'accent', 'sale', 'tagline'])
    const rows = mergedVariantRows(FEED_ROWS, dv)
    expect(rows.map((r) => [r.id, r.source])).toEqual([
      ['r1', 'feed'],
      ['r2', 'feed'],
      ['r_local', 'local'],
    ])
  })
})

describe('resolveVariantVariables', () => {
  it('resolves 3-tier precedence (Feed -> Design override -> Frame override) alongside Brand Kit variables', () => {
    const dv: DesignVariants = {
      feedId: 'feed_drinks',
      designOverrides: {
        r2: { price: '$4.99', accent: '#11AA55FF' },
      },
      frameOverrides: {
        r2: {
          story: { photo: 'asset_matcha_9x16', price: '$4.50' },
        },
      },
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
      brandVariables: { 'brand:primary': '#3355FFFF' },
      feedVariables: FEED_VARS,
      feedRows: FEED_ROWS,
      designVariants: dv,
      variantId: 'r2',
      frameId: 'story',
    })
    expect(onStory.variables['var:photo']).toBe('asset_matcha_9x16')
    expect(onStory.variables['var:price']).toBe('$4.50')
    expect(onStory.variables['var:accent']).toBe('#11AA55FF')
    expect(onStory.provenance).toEqual({
      name: 'feed',
      price: 'frame',
      photo: 'frame',
      accent: 'design',
      sale: 'feed',
    })
  })

  it('allows an explicit null override to clear a feed value without falling back to the feed', () => {
    const dv: DesignVariants = {
      feedId: 'feed_drinks',
      frameOverrides: { r2: { story: { photo: null } } },
    }
    const onStory = resolveVariantVariables({
      feedVariables: FEED_VARS,
      feedRows: FEED_ROWS,
      designVariants: dv,
      variantId: 'r2',
      frameId: 'story',
    })
    expect(onStory.cells.photo).toBeNull()
    expect(onStory.variables['var:photo']).toBeUndefined()
    expect(onStory.provenance.photo).toBe('frame')
  })
})

describe('variantFrameProvenance and variantLabel', () => {
  it('reports highest override tier for a variant/frame pair and derives a display label', () => {
    const dv: DesignVariants = {
      feedId: 'feed_drinks',
      designOverrides: { r2: { price: '$4.99' } },
      frameOverrides: { r2: { story: { photo: 'asset_matcha_9x16' } } },
    }
    expect(variantFrameProvenance(dv, 'r1', 'square')).toBe('feed')
    expect(variantFrameProvenance(dv, 'r2', 'square')).toBe('design')
    expect(variantFrameProvenance(dv, 'r2', 'story')).toBe('frame')

    const matcha = FEED_ROWS[1]
    if (!matcha) throw new Error('expected matcha row')
    expect(variantLabel(matcha, FEED_VARS, 1)).toBe('Matcha Latte')
    expect(variantLabel({ values: { sale: true } }, FEED_VARS, 3)).toBe('Variant 4')
  })
})

describe('Design integration (SCHEMA_VERSION 25)', () => {
  it('parses DesignMeta.variants and Frame.bindings and resolves frame background images in mediaAssetIds', () => {
    expect(SCHEMA_VERSION).toBe(25)
    const parsed = parseDesign({
      meta: {
        designId: 'd1',
        name: 'Summer Launch Ads',
        variants: {
          feedId: 'feed_drinks',
          designOverrides: { r2: { price: '$4.99' } },
        },
      },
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
    expect(parsed.design.frames.f1?.bindings).toEqual({ image: 'var:bg_photo' })
    expect(mediaAssetIds(parsed.design, undefined, { 'var:bg_photo': 'override_bg' }).images).toEqual(['override_bg'])
  })
})
