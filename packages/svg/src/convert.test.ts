import { beforeAll, describe, expect, it, vi } from 'vitest'

import type { CanvasKit } from '@dazbee/canvaskit'
import { loadCanvasKit } from '@dazbee/renderer/node'
import type { ImagePaint, Paint } from '@dazbee/schema'

import { type ConvertOptions, SvgError, svgToLayers } from './convert.ts'
import { dataUrl, gifHeader, jpegHeader, pngHeader } from './test-pictures.ts'

/** Element-read counter enabled only during the fan work-budget test. */
const reads = vi.hoisted(() => ({ count: 0, limit: Number.POSITIVE_INFINITY }))
vi.mock('./style.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./style.ts')>()
  return {
    ...actual,
    styleOf: (...args: Parameters<typeof actual.styleOf>) => {
      if (reads.limit !== Number.POSITIVE_INFINITY && ++reads.count > reads.limit)
        throw new Error(`read more than ${reads.limit} elements`)
      return actual.styleOf(...args)
    },
  }
})

let ck: CanvasKit

beforeAll(async () => {
  ck = await loadCanvasKit()
})

const svg = (body: string, attrs = 'width="100" height="100"') =>
  `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" ${attrs}>${body}</svg>`
const layers = (text: string, options: ConvertOptions = {}) => {
  const out = svgToLayers(ck, text, options)
  return { ...out, list: Object.values(out.tree.nodes) }
}
const problem = (text: string) => {
  try {
    svgToLayers(ck, text)
  } catch (error) {
    return error instanceof SvgError ? error.problem : String(error)
  }
  return 'none'
}
const r = (v: number) => Math.round(v * 1000) / 1000 + 0
const PNG = dataUrl(pngHeader(40, 20))

describe('svgToLayers core conversion', () => {
  it('converts shapes, transforms/viewBox/fit, gradients, CSS cascade/inherit, clips/masks, links and skipped reporting', () => {
    const basic = layers(
      svg('<rect x="10" y="20" width="30" height="40" fill="#f00"/><circle cx="70" cy="70" r="10" fill="blue"/>'),
    )
    expect(basic.tree.roots).toEqual([basic.root])
    expect(basic.tree.nodes[basic.root]).toMatchObject({
      type: 'group',
      props: { x: 10, y: 20, width: 70, height: 60 },
    })
    const [rect, circle] = basic.list.filter((n) => n.type === 'graphic')
    expect(rect?.props).toMatchObject({
      x: 10,
      y: 20,
      width: 30,
      height: 40,
      fills: [{ type: 'solid', color: '#FF0000FF' }],
    })
    expect(circle?.props).toMatchObject({
      x: 60,
      y: 60,
      width: 20,
      height: 20,
      fills: [{ type: 'solid', color: '#0000FFFF' }],
    })

    const xformed = layers(
      svg(
        '<g transform="translate(5 5)"><rect width="10" height="10" transform="scale(2)" fill="none" stroke="red" stroke-width="1"/></g>',
        'viewBox="0 0 50 50" width="100" height="100"',
      ),
    ).list.find((n) => n.type === 'graphic')
    expect(xformed?.props).toMatchObject({ x: 10, y: 10, width: 40, height: 40, fills: [] })
    expect(xformed?.type === 'graphic' && xformed.props.strokes[0]).toMatchObject({
      width: 4,
      paint: { color: '#FF0000FF' },
    })

    const fitted = svgToLayers(ck, svg('<rect width="100" height="50"/>', 'viewBox="0 0 100 50"'), { fit: 400 })
    expect([fitted.width, fitted.height]).toEqual([400, 200])

    const grads = layers(
      svg(`<defs>
        <linearGradient id="a"><stop offset="0" stop-color="#000"/><stop offset="1" stop-color="#fff"/></linearGradient>
        <linearGradient id="b" href="#a" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="100" y2="0"/>
        <radialGradient id="c" href="#a"/>
        <radialGradient id="r" gradientUnits="userSpaceOnUse" cx="50" cy="25" r="25"><stop offset="0" stop-color="#000"/><stop offset="1" stop-color="#fff"/></radialGradient>
      </defs>
      <rect width="50" height="20" fill="url(#a)"/>
      <rect x="50" y="20" width="50" height="20" fill="url(#b)"/>
      <rect y="50" width="40" height="40" fill="url(#c)"/>
      <rect width="100" height="50" fill="url(#r)"/>`),
    )
      .list.filter((n) => n.type === 'graphic')
      .map((n) => (n.type === 'graphic' ? n.props.fills[0] : undefined))
    expect(grads[0]).toMatchObject({ type: 'linear', from: { x: 0, y: 0 }, to: { x: 1, y: 0 } })
    expect(grads[1]?.type === 'linear' && [grads[1].from.x, grads[1].to.x].map(r)).toEqual([-1, 1])
    expect(grads[2]).toMatchObject({ type: 'radial', center: { x: 0.5, y: 0.5 }, radius: 0.5 })
    expect(grads[3]?.type === 'radial' && grads[3].radius).toBeCloseTo(0.5)

    const styled = layers(
      svg(`<style>.a{fill:green} #b{fill:rgb(0 0 255)} .i{fill:inherit} rect{fill:red}</style>
      <g color="#123456" fill="#0000FF"><rect class="a" width="10" height="10"/><rect id="b" class="a" x="20" width="10" height="10"/>
      <rect x="40" width="10" height="10" fill="yellow" style="fill:currentColor"/><rect class="i" fill="#FF0000" x="60" width="9" height="9"/></g>`),
    )
      .list.filter((n) => n.type === 'graphic')
      .map((n) => (n.type === 'graphic' && n.props.fills[0]?.type === 'solid' ? n.props.fills[0].color : ''))
    expect(styled).toEqual(['#008000FF', '#0000FFFF', '#123456FF', '#0000FFFF'])

    expect(
      layers(
        svg(
          '<clipPath id="c"><rect width="100" height="100"/></clipPath><g clip-path="url(#c)"><rect x="10" y="10" width="20" height="20"/></g>',
        ),
      ).list.some((n) => n.props.mask),
    ).toBe(false)
    const masked = layers(
      svg(`<clipPath id="c"><circle cx="50" cy="50" r="20"/></clipPath><mask id="m"><rect width="50" height="50" fill="white"/></mask>
      <rect width="100" height="100" clip-path="url(#c)"/><rect width="80" height="80" mask="url(#m)"/><text x="10" y="40" font-size="20">Sale</text>`),
    )
    expect(masked.list.some((n) => n.type === 'group' && n.props.mask === 'luminance')).toBe(true)
    expect(masked.list.some((n) => n.type === 'graphic' && n.props.mask === 'alpha')).toBe(true)
    for (const [id, node] of Object.entries(masked.tree.nodes)) expect(node.link, id).toBe(id)

    const skipped = layers(
      svg(`<filter id="f"><feTurbulence baseFrequency="0.05"/></filter><rect width="10" height="10" filter="url(#f)"/>
      <image href="data:image/png;base64,AAAA" width="10" height="10"/><foreignObject width="10" height="10"><div>hi</div></foreignObject>
      <script>alert(1)</script><use href="other.svg#x"/>`),
    )
    expect(skipped.skipped.sort()).toEqual(['external-reference', 'filter', 'foreign-object', 'image', 'script'])
  })

  it('converts text layers (styled, mirrored, rotated) and caps long data-name attributes at 100 chars', () => {
    const text = layers(
      svg(
        '<text x="10" y="40" font-family="\'Brand Sans\', Arial" font-size="20" font-weight="bold" fill="#333">Hello <tspan>there</tspan></text>',
      ),
    ).list.find((n) => n.type === 'text')
    expect(text?.type === 'text' && text.props).toMatchObject({
      text: 'Hello there',
      style: { fontFamily: 'Brand Sans', fontSize: 20, fontWeight: 700, color: '#333333FF' },
    })

    const textOf = (transform: string) => {
      const found = layers(svg(`<text x="10" y="40" font-size="20" transform="${transform}">Hi</text>`)).list.find(
        (n) => n.type === 'text',
      )
      if (found?.type !== 'text') throw new Error('no text')
      return found.props
    }
    expect(textOf('translate(100 0) scale(-1 1)')).toMatchObject({
      x: 68,
      y: 22,
      width: 22,
      height: 24,
      rotation: 0,
      flipX: true,
    })
    expect(textOf('translate(0 100) scale(1 -1)')).toMatchObject({ x: 10, y: 54, rotation: 0, flipY: true })
    const rot90 = textOf('rotate(90)')
    expect(rot90).toMatchObject({ x: -45, y: 9, rotation: 90 })
    expect(rot90.flipX).toBeUndefined()
    const wide = textOf('translate(100 0) scale(-2 1)')
    expect(wide.x + wide.width).toBeCloseTo(80, 6)

    const longName = svg(
      `<defs><rect id="r" data-name="${'n'.repeat(100_000)}" width="9" height="9"/></defs>${'<use href="#r"/>'.repeat(20)}`,
    )
    const names = Object.values(svgToLayers(ck, longName).tree.nodes).map((n) => n.name)
    expect(Math.max(...names.map((n) => n.length))).toBe(100)
  })

  it('integrates SVG filters on shapes, groups, text, transforms, <use>, clips, opacity, and skips unmappable filters', () => {
    const SHADOW = '<filter id="s"><feDropShadow dx="0" dy="4" stdDeviation="2" flood-opacity="0.5"/></filter>'
    const BLUR = '<filter id="b"><feGaussianBlur stdDeviation="3"/></filter>'
    const shadow = { type: 'dropShadow', x: 0, y: 4, blur: 4, spread: 0, color: '#00000080', showBehind: true }
    const named = <T extends { name: string }>(list: T[], name: string) => list.find((n) => n.name === name)

    const all = layers(
      svg(`${SHADOW}${BLUR}
      <defs><rect id="plain" width="10" height="10"/><rect id="blurred" width="10" height="10" filter="url(#b)"/></defs>
      <rect id="Card" width="40" height="40" opacity="0.5" filter="url(#s)"/>
      <g id="Pair" opacity="0.5" filter="url(#s)"><rect id="A" x="50" width="10" height="10"/><rect id="B" x="70" width="10" height="10"/></g>
      <text x="10" y="80" font-size="10" transform="rotate(90 10 80)" filter="url(#s)">Sale</text>
      <rect id="Scaled" width="10" height="10" transform="scale(2) rotate(90)" filter="url(#s)"/>
      <use id="Twice" href="#blurred" x="40" filter="url(#s)"/>`),
    )
    expect(all.skipped).toEqual([])
    expect(named(all.list, 'Card')?.props).toMatchObject({ opacity: 0.5, effects: [shadow] })
    expect(named(all.list, 'Pair')).toMatchObject({ type: 'group', props: { opacity: 0.5, effects: [shadow] } })
    expect(named(all.list, 'A')?.props.effects).toEqual([])
    expect(named(all.list, 'Sale')?.props).toMatchObject({ rotation: 90, effects: [shadow] })
    expect(named(all.list, 'Scaled')?.props.effects).toEqual([{ ...shadow, x: -8, y: 0, blur: 8 }])
    const blurred = named(all.list, 'blurred')
    expect(blurred?.props.effects).toEqual([{ type: 'layerBlur', radius: 6 }])
    expect(all.tree.nodes[blurred?.parentId ?? '']).toMatchObject({ name: 'Twice', props: { effects: [shadow] } })

    const clipped = layers(
      svg(`${SHADOW}<clipPath id="c"><rect width="100" height="100"/></clipPath>
      <rect id="Card" x="10" y="10" width="40" height="40" filter="url(#s)" clip-path="url(#c)"/>`),
    )
    const card = named(clipped.list, 'Card')
    expect(card?.props.effects).toEqual([shadow])
    expect(clipped.list.filter((n) => n.parentId === card?.parentId).some((n) => n.props.mask)).toBe(true)

    const bad = layers(
      svg(`<filter id="f" primitiveUnits="objectBoundingBox"><feGaussianBlur stdDeviation="0.1"/></filter>
      <rect id="R" width="10" height="10" filter="url(#f)"/>`),
    )
    expect(bad.skipped).toEqual(['filter'])
    expect(named(bad.list, 'R')?.props.effects).toEqual([])
  })
})

describe('embedded images and pattern paints', () => {
  const image = (attrs: string, href = PNG) => `<image href="${href}" ${attrs}/>`
  const readImg = (text: string, options: ConvertOptions = {}) => {
    const out = layers(text, options)
    const pictured = out.list.filter((n) => n.type === 'graphic' && n.props.fills.some((f) => f.type === 'image'))
    return { ...out, pictured }
  }
  const placed = (text: string, options: ConvertOptions = {}) =>
    readImg(text, options).pictured.map((n) => {
      const fill = (n.type === 'graphic' ? n.props.fills[0] : undefined) as ImagePaint
      return {
        box: [r(n.props.x), r(n.props.y), r(n.props.width), r(n.props.height)],
        rotation: r(n.props.rotation),
        fit: fill.fit,
        crop: fill.crop ? [fill.crop.x, fill.crop.y, fill.crop.width, fill.crop.height].map(r) : undefined,
        assetId: fill.assetId,
        flipX: 'flipX' in n.props ? n.props.flipX : undefined,
        flipY: 'flipY' in n.props ? n.props.flipY : undefined,
      }
    })

  it('places embedded images with preserveAspectRatio, transforms/flips/rotation, data URL variants, dedup and assetIds', () => {
    const out = readImg(svg(image('id="Photo" x="10" y="10" width="40" height="20"')), { name: 'Logo' })
    expect(out.pictured).toMatchObject([
      {
        name: 'Photo',
        props: { x: 10, y: 10, width: 40, height: 20, fills: [{ type: 'image', assetId: 'svg-image-1', fit: 'fill' }] },
      },
    ])
    expect(out.images).toEqual([
      {
        key: 'svg-image-1',
        bytes: pngHeader(40, 20),
        contentType: 'image/png',
        width: 40,
        height: 20,
        name: 'Photo · Logo',
      },
    ])

    expect(placed(svg(image('width="60" height="60" preserveAspectRatio="xMidYMid meet"')))[0]).toMatchObject({
      box: [0, 15, 60, 30],
      fit: 'fill',
      crop: undefined,
    })
    expect(placed(svg(image('width="60" height="60" preserveAspectRatio="xMaxYMin slice"')))[0]).toMatchObject({
      fit: 'crop',
      crop: [20, 0, 20, 20],
    })
    expect(placed(svg(image('width="40" height="20" transform="scale(1.6 1)"')))[0]).toMatchObject({
      box: [0, 0, 64, 20],
      fit: 'crop',
      crop: [0, 0, 40, 20],
    })
    expect(
      placed(svg(image('x="10" y="10" width="40" height="20" transform="rotate(90) scale(-1 1)"')))[0],
    ).toMatchObject({ box: [-40, -40, 40, 20], rotation: 90, flipX: true })
    expect(placed(svg(image('x="5" width="auto" height="auto"')))[0]).toMatchObject({ box: [5, 0, 40, 20] })
    expect(placed(svg(image('x="10" y="10" width="40" height="20"')), { fit: 200 })[0]).toMatchObject({
      box: [20, 20, 80, 40],
    })

    const base64 = Buffer.from([...pngHeader(40, 20), 0]).toString('base64')
    for (const href of [`data:image/png;BASE64,${base64}`, `data:;base64,${base64.replace(/=/g, '%3D')}`])
      expect(readImg(svg(image('', href))).images.map((i) => [i.width, i.height])).toEqual([[40, 20]])

    const other = dataUrl(jpegHeader(30, 30), 'image/jpeg')
    const mapped = readImg(svg(`${image('id="A"')}${image('id="B" x="50"', other)}${image('x="60"')}`), {
      assetIds: { 'svg-image-2': 'asset-b' },
    })
    expect(mapped.images.map((i) => i.key)).toEqual(['svg-image-2'])
    expect(mapped.pictured).toMatchObject([{ name: 'B', props: { fills: [{ assetId: 'asset-b' }] } }])
    expect(JSON.stringify(mapped.tree)).not.toContain('svg-image-')
  })

  it('places images in masks/symbols/nested SVGs, skips external/invalid/zero-size images, and enforces 50-image/100MP caps', () => {
    const symbol = `<symbol id="s" viewBox="0 0 20 10">${image('width="20" height="10"')}</symbol><use href="#s" width="40" height="20"/>`
    expect(placed(svg(symbol))[0]).toMatchObject({ box: [0, 0, 40, 20] })
    const masked = readImg(svg(`<mask id="m">${image('')}</mask><rect width="80" height="80" mask="url(#m)"/>`))
    expect(masked.pictured).toHaveLength(1)

    expect(readImg(svg(`${image('width="0"')}<rect width="5" height="5"/>`)).images).toEqual([])
    expect(readImg(svg(`${image('', 'https://example.com/a.png')}<rect width="5" height="5"/>`)).skipped).toEqual([
      'external-reference',
    ])

    for (const body of [
      image('transform="skewX(20)"'),
      image('', dataUrl(gifHeader(10, 10), 'image/gif')),
      image('', 'data:image/png;base64,!!!*'),
      image('', dataUrl(pngHeader(20_000, 1))),
    ]) {
      const out = readImg(svg(`${body}<rect width="5" height="5"/>`))
      expect(out.skipped).toEqual(['image'])
      expect(out.images).toEqual([])
    }

    const many = Array.from({ length: 51 }, (_, i) => image('', dataUrl(pngHeader(i + 1, 1)))).join('')
    const cappedCount = readImg(svg(many))
    expect(cappedCount.images).toHaveLength(50)
    expect(cappedCount.skipped).toEqual(['image'])

    const cappedPixels = readImg(
      svg(`${image('', dataUrl(pngHeader(10_000, 6_000)))}${image('', dataUrl(pngHeader(6_000, 10_000)))}`),
    )
    expect(cappedPixels.images.map((i) => i.width)).toEqual([10_000])
    expect(cappedPixels.skipped).toEqual(['image'])
  })

  it('converts Figma image patterns (fill/fit/crop/tile/rotated/href), respects fallbacks, and reports unsupported patterns', () => {
    const readPat = (text: string, options: ConvertOptions = {}) => {
      const out = layers(text, options)
      const graphics = out.list.flatMap((n) =>
        n.type === 'graphic'
          ? [
              {
                name: n.name,
                box: [n.props.x, n.props.y, n.props.width, n.props.height].map(r),
                rotation: r(n.props.rotation),
                fill: n.props.fills[0] as Paint | undefined,
                stroke: n.props.strokes[0]?.paint,
              },
            ]
          : [],
      )
      return { ...out, graphics }
    }
    const figma = (
      matrix: string,
      shape = '<rect id="Photo" x="20" y="10" width="240" height="180" rx="16" fill="url(#p)"/>',
    ) =>
      `${shape}<defs><pattern id="p" patternContentUnits="objectBoundingBox" width="1" height="1"><use xlink:href="#img" transform="matrix(${matrix})"/></pattern><image id="img" width="40" height="20" xlink:href="${PNG}"/></defs>`

    const fill = readPat(svg(figma('0.0375 0 0 0.05 -0.25 0'), 'width="300" height="200"'), { name: 'Card' })
    expect(fill.graphics[0]).toMatchObject({
      name: 'Photo',
      box: [20, 10, 240, 180],
      fill: { type: 'image', fit: 'fill' },
    })
    expect(
      readPat(svg(figma('0.025 0 0 0.0333333 0 0.166667'), 'width="300" height="200"')).graphics[0]?.fill,
    ).toMatchObject({ fit: 'fit' })
    const cropped = readPat(svg(figma('0.05 0 0 0.1 -0.5 -0.25'), 'width="300" height="200"')).graphics[0]?.fill
    expect(cropped).toMatchObject({ type: 'image', fit: 'crop', crop: { x: 10, y: 2.5, width: 20, height: 10 } })

    const tile = `<pattern id="t" patternUnits="userSpaceOnUse" x="3" y="2" width="20" height="10"><image width="20" height="10" href="${PNG}"/></pattern>`
    const tiled = readPat(
      svg(
        `<defs>${tile}</defs><rect width="100" height="50" fill="url(#t)" stroke="url(#t)" stroke-width="4"/>`,
        'width="300" height="200"',
      ),
    )
    expect(tiled.graphics[0]).toMatchObject({
      fill: { type: 'image', fit: 'tile', tileScale: 0.5 },
      stroke: { type: 'image', fit: 'tile', tileScale: 0.5 },
    })

    const rotated = readPat(
      svg(
        `<linearGradient id="g"><stop offset="0" stop-color="#FF0000"/><stop offset="1" stop-color="#0000FF"/></linearGradient>` +
          figma(
            '0.0375 0 0 0.05 -0.25 0',
            '<rect id="Photo" x="20" y="10" width="240" height="180" fill="url(#p)" stroke="url(#g)" stroke-width="4" transform="rotate(30 140 100)"/>',
          ),
        'width="300" height="200"',
      ),
    )
    expect(rotated.graphics[0]).toMatchObject({
      box: [20, 10, 240, 180],
      rotation: 30,
      fill: { fit: 'fill' },
      stroke: { type: 'linear' },
    })

    const fallback = readPat(
      svg(
        figma('0.0375 0 0 0.05 -0.25 0').replace('fill="url(#p)"', 'fill="url(#p) #FF0000"'),
        'width="300" height="200"',
      ),
      { assetIds: {} },
    )
    expect(fallback.graphics[0]?.fill).toEqual({ type: 'solid', color: '#FF0000FF' })

    const unsupported = readPat(
      svg(
        `<defs><pattern id="p" width="10" height="10" patternUnits="userSpaceOnUse"><rect width="5" height="5"/></pattern></defs><rect width="100" height="50" fill="url(#p) #00FF00"/>`,
        'width="300" height="200"',
      ),
    )
    expect(unsupported.skipped).toEqual(['pattern'])
    expect(unsupported.graphics[0]?.fill).toMatchObject({ type: 'solid', color: '#00FF00FF' })

    const inherited = readPat(
      svg(
        `<defs><pattern id="base" patternContentUnits="objectBoundingBox" width="1" height="1"><use xlink:href="#img" transform="matrix(0.0375 0 0 0.05 -0.25 0)"/></pattern><image id="img" width="40" height="20" xlink:href="${PNG}"/><pattern id="p" href="#base"/></defs><rect x="20" y="10" width="240" height="180" fill="url(#p)"/>`,
        'width="300" height="200"',
      ),
    )
    expect(inherited.graphics[0]?.fill).toMatchObject({ type: 'image', fit: 'fill' })
  })
})

describe('hostile SVG security', () => {
  it('blocks XXE/billion-laughs, <use>/mask cycles, layer/fan bombs, deep nesting, and malformed/non-SVG inputs', () => {
    const laughs = `<?xml version="1.0"?><!DOCTYPE svg [<!ENTITY a "aaaaaaaaaa"><!ENTITY b "&a;&a;&a;&a;&a;&a;&a;&a;&a;&a;">]>${svg('<text y="20">&b;</text><rect width="10" height="10"/>')}`
    expect(layers(laughs).list.find((n) => n.type === 'text')?.props).toMatchObject({ text: '&b;' })
    const xxe = `<!DOCTYPE svg [<!ENTITY x SYSTEM "file:///etc/passwd">]>${svg('<text y="20">&x;</text>')}`
    expect(layers(xxe).list.find((n) => n.type === 'text')?.props).toMatchObject({ text: '&x;' })

    expect(() =>
      svgToLayers(ck, svg('<g id="a"><use href="#b"/><rect width="5" height="5"/></g><g id="b"><use href="#a"/></g>')),
    ).not.toThrow()
    expect(() =>
      svgToLayers(
        ck,
        svg(
          '<mask id="a"><rect width="50" height="50" fill="white" mask="url(#b)"/></mask><mask id="b"><rect width="40" height="40" fill="white" mask="url(#a)"/></mask><rect width="80" height="80" mask="url(#a)"/>',
        ),
      ),
    ).not.toThrow()

    const fan = (id: string, to: string) => `<g id="${id}">${`<use href="#${to}"/>`.repeat(10)}</g>`
    const bomb = svg(
      `<defs><rect id="r0" width="1" height="1"/>${fan('r1', 'r0')}${fan('r2', 'r1')}${fan('r3', 'r2')}${fan('r4', 'r3')}</defs><use href="#r4"/>`,
    )
    expect(problem(bomb)).toBe('too-big')

    const levels = Array.from({ length: 30 }, (_, i) => fan(`e${i + 1}`, `e${i}`)).join('')
    reads.count = 0
    reads.limit = 200_000
    try {
      expect(problem(svg(`<defs><g id="e0"/>${levels}</defs><rect width="5" height="5"/><use href="#e30"/>`))).toBe(
        'too-big',
      )
      expect(reads.count).toBeLessThanOrEqual(100_000)
    } finally {
      reads.limit = Number.POSITIVE_INFINITY
    }

    const chain = Array.from(
      { length: 30 },
      (_, i) => `<g id="c${i + 1}">${'<g>'.repeat(20)}<use href="#c${i}"/>${'</g>'.repeat(20)}</g>`,
    ).join('')
    expect(problem(svg(`<defs><rect id="c0" width="1" height="1"/>${chain}</defs><use href="#c30"/>`))).toBe('too-big')

    expect(problem('<html><body/></html>')).toBe('not-svg')
    expect(problem('<svg><rect></svg>')).toBe('unreadable')
    expect(problem('not xml at all')).toBe('unreadable')
    expect(problem(svg('<rect width="0" height="10"/>'))).toBe('empty')
    expect(problem(`<svg>${'<g>'.repeat(300)}${'</g>'.repeat(300)}</svg>`)).toBe('unreadable')
  })
})
