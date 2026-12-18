import { describe, expect, it } from 'vitest'

import { EMPTY_BRAND_KIT } from '@dazbee/schema'

import { buildPattern } from '../catalog.ts'
import { apart } from '../palette.ts'
import { PATTERN_STYLES } from '../styles.ts'
import { CONTENT, KIT, logo, measure, overlap, picture, within } from '../test-input.ts'
import { dateParts } from './event-date.ts'

const KEY_SHAPES = [
  [1080, 1080],
  [1080, 1920],
  [1280, 720],
  [728, 90],
] as const

describe('event-date', () => {
  it('splits dates into day and rest, and keeps linked day/month parts across frame shapes', () => {
    expect(dateParts('28 Nov')).toEqual({ day: '28', rest: 'Nov' })
    expect(dateParts('Sat, Nov 28th')).toEqual({ day: '28th', rest: 'Sat, Nov' })
    expect(dateParts('Tonight')).toEqual({ day: 'Tonight', rest: '' })

    const content = { ...CONTENT, number: '28 Nov' }
    for (const [i, [width, height]] of KEY_SHAPES.entries()) {
      const style = PATTERN_STYLES[i % PATTERN_STYLES.length] ?? 'bold'
      const { nodes } = buildPattern('event-date', { style, kit: KIT, content, width, height, measure })
      const day = nodes['date-day']
      const month = nodes['date-rest']
      expect(
        day?.type === 'text' && day.props.text === '28' && month?.type === 'text' && month.props.text === 'Nov',
        `${style} ${width}×${height}`,
      ).toBe(true)
    }
  })
})

describe('price-tag', () => {
  it('keeps the price centred in its tag or short-frame chip across frame shapes', () => {
    for (const [i, [width, height]] of KEY_SHAPES.entries()) {
      const style = PATTERN_STYLES[i % PATTERN_STYLES.length] ?? 'bold'
      const { nodes } = buildPattern('price-tag', { style, kit: KIT, content: CONTENT, width, height, measure })
      const price = nodes.price
      const holder = (height <= 100 ? nodes.stub : nodes.tag)?.props
      if (price?.type !== 'text' || !holder) throw new Error(`no price at ${style} ${width}×${height}`)
      expect(price.props.text).toBe(CONTENT.number)
      const middle = {
        x: price.props.x + price.props.width / 2,
        y: price.props.y + price.props.height / 2,
        width: 0,
        height: 0,
      }
      expect(within(middle, holder), `${style} ${width}×${height}`).toBe(true)
    }
  })
})

describe('product-badge', () => {
  it('places the badge on the product corner clear of its middle, sized and weighted appropriately', () => {
    const badgeShapes = [
      [1080, 1080],
      [1280, 720],
      [160, 600],
      [728, 90],
      [320, 50],
    ] as const
    for (const [i, [width, height]] of badgeShapes.entries()) {
      const style = PATTERN_STYLES[i % PATTERN_STYLES.length] ?? 'bold'
      const { nodes } = buildPattern('product-badge', { style, kit: KIT, content: CONTENT, width, height, measure })
      const product = nodes.product?.props
      const badge = nodes['badge-shape']?.props
      if (height <= 100) {
        if (!badge) throw new Error('no chip')
        expect(badge.x + badge.width).toBeLessThanOrEqual((nodes.words?.props.x ?? 0) + 1)
        if (product) expect(within(product, { x: 0, y: 0, width, height })).toBe(true)
      } else if (product && badge) {
        const shared = overlap(product, badge)
        const middle = { ...product, x: product.x + product.width / 3, width: product.width / 3 }
        expect(shared).toBeLessThanOrEqual(product.width * product.height * 0.2)
        expect(overlap(middle, badge)).toBe(0)
      }
    }

    for (const style of PATTERN_STYLES) {
      const { nodes } = buildPattern('product-badge', {
        style,
        kit: EMPTY_BRAND_KIT,
        content: CONTENT,
        width: 1080,
        height: 1080,
        measure,
      })
      const badge = nodes.badge
      const headline = nodes.headline
      const shape = nodes['badge-shape']?.props
      const product = nodes.product?.props
      if (badge?.type !== 'text' || headline?.type !== 'text' || !shape || !product) throw new Error('no badge')
      const capped = shape.width * shape.height >= product.width * product.height * 0.4 * 0.95
      expect(capped || badge.props.style.fontSize >= headline.props.style.fontSize).toBe(true)
      expect(shape.width * shape.height).toBeLessThanOrEqual(product.width * product.height * 0.4 + 1)
      expect(badge.props.style.fontWeight).toBeGreaterThanOrEqual(style === 'bold' ? 400 : 700)
      expect(capped || shape.width >= 1080 * 0.16 - 1).toBe(true)
    }
  })

  it('keeps disc and badge visually distinct from the product’s own main colour across styles', () => {
    const kit = {
      ...EMPTY_BRAND_KIT,
      colors: [
        { token: 'primary' as const, name: 'Primary', value: '#FFD23FFF' },
        { token: 'secondary' as const, name: 'Secondary', value: '#2E2A24FF' },
        { token: 'accent' as const, name: 'Accent', value: '#3D5AFEFF' },
        { token: 'background' as const, name: 'Background', value: '#FFFDF5FF' },
        { token: 'text' as const, name: 'Text', value: '#1A1A1AFF' },
      ],
    }
    for (const [i, style] of PATTERN_STYLES.entries()) {
      for (const value of [kit.colors[i % kit.colors.length]?.value ?? '#FFD23FFF', '#3D5AFEFF']) {
        const look = { subject: { x: 0, y: 0, width: 1600, height: 1000 }, inks: [{ colour: value, share: 0.8 }] }
        const { nodes } = buildPattern('product-badge', {
          style,
          kit,
          content: { ...CONTENT, photo: { ...picture, look } },
          width: 1080,
          height: 1080,
          measure,
        })
        const fill = (key: string) => {
          const node = nodes[key]
          const paint = node?.type === 'graphic' ? node.props.fills[0] : undefined
          return paint?.type === 'solid' ? { colour: paint.color, opacity: paint.opacity ?? 1 } : undefined
        }
        const disc = fill('light')
        if (disc && disc.opacity === 1) expect(apart(disc.colour, value, 1.6, 25)).toBe(true)
        const badge = fill('badge-shape')
        const shape = nodes['badge-shape']
        const keyline = shape?.type === 'graphic' && shape.props.strokes.length > 0
        if (badge) expect(keyline || apart(badge.colour, value, 2, 25)).toBe(true)
        if (badge && disc && disc.opacity === 1) expect(keyline || apart(badge.colour, disc.colour, 2, 25)).toBe(true)
      }
    }
  })
})

describe('split', () => {
  it('places photo beside words in wide frames and splits squares into even halves', () => {
    const widePhoto = { ...picture, look: { subject: { x: 300, y: 450, width: 1000, height: 400 }, inks: [] } }
    const squarePhoto = { ...picture, look: { subject: { x: 300, y: 300, width: 1000, height: 400 }, inks: [] } }
    for (const style of PATTERN_STYLES) {
      const split = buildPattern('split', {
        style,
        kit: KIT,
        content: { ...CONTENT, photo: widePhoto },
        width: 1280,
        height: 720,
        measure,
      }).nodes
      const band = buildPattern('photo-band', {
        style,
        kit: KIT,
        content: { ...CONTENT, photo: widePhoto },
        width: 1280,
        height: 720,
        measure,
      }).nodes
      expect(
        Boolean(
          split.photo && split.headline && split.photo.props.x + split.photo.props.width <= split.headline.props.x,
        ),
      ).toBe(true)
      expect((band.photo?.props.height ?? 720) < 720).toBe(true)

      const square = buildPattern('split', {
        style,
        kit: KIT,
        content: { headline: 'The Stride Air', button: 'Shop now', photo: squarePhoto, logo },
        width: 1080,
        height: 1080,
        measure,
      }).nodes
      const panel = square.panel?.props
      expect(panel && Math.abs(panel.y + (style === 'playful' ? 130 : 0) - 540) <= 1).toBe(true)
    }
  })
})
