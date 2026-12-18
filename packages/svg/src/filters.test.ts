import { describe, expect, it } from 'vitest'

import { filterEffects } from './filters.ts'
import { readSheets } from './style.ts'
import { timeOf } from './test-growth.ts'
import { IDENTITY, type Matrix, parseTransform } from './transform.ts'
import { parseXml, type XmlElement } from './xml.ts'

function effectsOf(defs: string, value = 'url(#f)', m: Matrix = IDENTITY, rotation = 0) {
  const root = parseXml(`<svg xmlns="http://www.w3.org/2000/svg">${defs}</svg>`)
  const ids = new Map<string, XmlElement>()
  const parents = new Map<XmlElement, XmlElement>()
  const index = (element: XmlElement) => {
    if (element.attrs.id) ids.set(element.attrs.id, element)
    for (const child of element.children) {
      if (typeof child === 'string') continue
      parents.set(child, element)
      index(child)
    }
  }
  index(root)
  return filterEffects({ ids, parents, rules: readSheets(root) }, value, m, rotation)
}
const filter = (body: string, attrs = '') => `<filter id="f" ${attrs}>${body}</filter>`
const tintRows = ([r, g, b]: number[], alpha: number) =>
  `${[r, g, b].map((c) => `0 0 0 0 ${c}`).join(' ')} 0 0 0 ${alpha} 0`
const tintedShadow = (rows: string, attrs = '') =>
  filter(
    `<feColorMatrix in="SourceAlpha" type="matrix" values="${rows}"/><feOffset dy="4"/>
    <feMerge><feMergeNode/><feMergeNode in="SourceGraphic"/></feMerge>`,
    attrs,
  )
const HARD_ALPHA =
  '<feColorMatrix in="SourceAlpha" type="matrix" values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 127 0" result="hardAlpha"/>'
const figmaShadow = (n: number, under: string, cast: string, tint: string, showBehind = false) =>
  `${HARD_ALPHA}${cast}${showBehind ? '' : '<feComposite in2="hardAlpha" operator="out"/>'}
  <feColorMatrix type="matrix" values="${tint}"/>
  <feBlend mode="normal" in2="${under}" result="effect${n}_dropShadow"/>`
const FIGMA_START = '<feFlood flood-opacity="0" result="BackgroundImageFix"/>'
const figmaEnd = (n: number) => `<feBlend mode="normal" in="SourceGraphic" in2="effect${n}_dropShadow" result="shape"/>`
const ILLUSTRATOR = filter(
  `<feGaussianBlur in="SourceAlpha" stdDeviation="5" result="blur"/>
  <feOffset in="blur" dx="7" dy="7" result="offsetBlurredAlpha"/>
  <feMerge><feMergeNode in="offsetBlurredAlpha"/><feMergeNode in="SourceGraphic"/></feMerge>`,
  'filterUnits="objectBoundingBox" x="-20%" y="-20%" width="140%" height="140%"',
)
const FIGMA_ONE = filter(
  `${FIGMA_START}${figmaShadow(1, 'BackgroundImageFix', '<feOffset dy="4"/><feGaussianBlur stdDeviation="5"/>', '0 0 0 0 0.0627451 0 0 0 0 0.0941176 0 0 0 0 0.156863 0 0 0 0.12 0')}${figmaEnd(1)}`,
  'filterUnits="userSpaceOnUse" color-interpolation-filters="sRGB"',
)
const figmaInner = (operator: string) =>
  filter(
    `${FIGMA_START}
  <feBlend mode="normal" in="SourceGraphic" in2="BackgroundImageFix" result="shape"/>
  ${HARD_ALPHA}
  <feMorphology radius="2" operator="${operator}" in="SourceAlpha" result="effect1_innerShadow"/>
  <feOffset dy="4"/>
  <feGaussianBlur stdDeviation="3"/>
  <feComposite in2="hardAlpha" operator="arithmetic" k2="-1" k3="1"/>
  <feColorMatrix type="matrix" values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0.25 0"/>
  <feBlend mode="normal" in2="shape" result="effect1_innerShadow"/>`,
    'color-interpolation-filters="sRGB"',
  )

describe('filterEffects', () => {
  it('reads feDropShadow, Illustrator and Inkscape drop shadows (both orders and style attrs)', () => {
    expect(
      effectsOf(filter('<feDropShadow dx="3" dy="5" stdDeviation="4" flood-color="#336699" flood-opacity="0.5"/>')),
    ).toEqual([{ type: 'dropShadow', x: 3, y: 5, blur: 8, spread: 0, color: '#33669980', showBehind: true }])
    expect(effectsOf(filter('<feDropShadow/>'))).toEqual([
      { type: 'dropShadow', x: 2, y: 2, blur: 4, spread: 0, color: '#000000FF', showBehind: true },
    ])
    expect(effectsOf(ILLUSTRATOR)).toEqual([
      { type: 'dropShadow', x: 7, y: 7, blur: 10, spread: 0, color: '#000000FF', showBehind: true },
    ])

    const inkscape = filter(
      `<feFlood flood-opacity="0.498039" flood-color="rgb(0,0,0)" result="flood"/>
      <feComposite in="flood" in2="SourceGraphic" operator="in" result="composite1"/>
      <feGaussianBlur in="composite1" stdDeviation="3" result="blur"/>
      <feOffset dx="6" dy="6" result="offset"/>
      <feComposite in="SourceGraphic" in2="offset" operator="over" result="composite2"/>`,
      'style="color-interpolation-filters:sRGB"',
    )
    expect(effectsOf(inkscape)).toEqual([
      { type: 'dropShadow', x: 6, y: 6, blur: 6, spread: 0, color: '#0000007F', showBehind: true },
    ])
    const inkscape1 = filter(
      `<feFlood result="flood" in="SourceGraphic" flood-opacity="0.498039" flood-color="rgb(0,0,0)"/>
      <feGaussianBlur result="blur" in="SourceGraphic" stdDeviation="3.000000"/>
      <feOffset result="offset" in="blur" dx="6.000000" dy="6.000000"/>
      <feComposite result="comp1" operator="in" in="flood" in2="offset"/>
      <feComposite result="comp2" operator="over" in="SourceGraphic" in2="comp1"/>`,
    )
    expect(effectsOf(inkscape1)).toEqual(effectsOf(inkscape))
    expect(
      effectsOf(
        inkscape.replace(
          'flood-opacity="0.498039" flood-color="rgb(0,0,0)"',
          'style="flood-color:#f00;flood-opacity:1"',
        ),
      ),
    ).toMatchObject([{ color: '#FF0000FF' }])
  })

  it('reads Figma drop shadows (single, showBehind+spread, stacked) and Figma/SVG inner shadows', () => {
    expect(effectsOf(FIGMA_ONE)).toEqual([{ type: 'dropShadow', x: 0, y: 4, blur: 10, spread: 0, color: '#1018281F' }])

    const shown = filter(
      `${FIGMA_START}${figmaShadow(1, 'BackgroundImageFix', '<feMorphology radius="4" operator="dilate" in="SourceAlpha" result="effect1_dropShadow"/><feOffset dy="2"/><feGaussianBlur stdDeviation="3"/>', '0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0.3 0', true)}${figmaEnd(1)}`,
    )
    expect(effectsOf(shown)).toEqual([
      { type: 'dropShadow', x: 0, y: 2, blur: 6, spread: 4, color: '#0000004D', showBehind: true },
    ])

    const two = filter(
      `${FIGMA_START}
      ${figmaShadow(1, 'BackgroundImageFix', '<feOffset dy="4"/><feGaussianBlur stdDeviation="5"/>', '0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0.25 0')}
      ${figmaShadow(2, 'effect1_dropShadow', '<feMorphology radius="4" operator="dilate" in="SourceAlpha" result="effect2_dropShadow"/><feOffset dx="2" dy="8"/><feGaussianBlur stdDeviation="8"/>', '0 0 0 0 1 0 0 0 0 0 0 0 0 0 0 0 0 0 0.5 0')}
      ${figmaEnd(2)}`,
    )
    expect(effectsOf(two)).toEqual([
      { type: 'dropShadow', x: 0, y: 4, blur: 10, spread: 0, color: '#00000040' },
      { type: 'dropShadow', x: 2, y: 8, blur: 16, spread: 4, color: '#FF000080' },
    ])

    expect(effectsOf(figmaInner('erode'))).toEqual([
      { type: 'innerShadow', x: 0, y: 4, blur: 6, spread: 2, color: '#00000040' },
    ])
    const outInner = filter(
      `<feOffset in="SourceAlpha" dx="3" dy="3"/><feGaussianBlur stdDeviation="2" result="moved"/>
      <feFlood flood-color="#123456" flood-opacity="0.5"/><feComposite in2="moved" operator="out"/>
      <feComposite in2="SourceAlpha" operator="in" result="inner"/><feMerge><feMergeNode in="SourceGraphic"/><feMergeNode in="inner"/></feMerge>`,
    )
    expect(effectsOf(outInner)).toEqual([{ type: 'innerShadow', x: 3, y: 3, blur: 4, spread: 0, color: '#12345680' }])
  })

  it('reads layer blurs, clamped huge deviations, combined blur+shadow, and transform/rotation scaling', () => {
    expect(effectsOf(filter('<feGaussianBlur stdDeviation="4"/>'))).toEqual([{ type: 'layerBlur', radius: 8 }])
    expect(effectsOf(filter('<feGaussianBlur in="SourceGraphic" stdDeviation="2 6"/>'))).toEqual([
      { type: 'layerBlur', radius: 8 },
    ])
    expect(effectsOf(filter('<feGaussianBlur stdDeviation="1e300"/>'))).toEqual([{ type: 'layerBlur', radius: 1000 }])
    expect(effectsOf(filter('<feDropShadow stdDeviation="1e300"/>'))?.[0]).toMatchObject({ blur: 1000 })

    expect(
      effectsOf(filter('<feGaussianBlur stdDeviation="4"/><feDropShadow dx="10" dy="10" stdDeviation="2"/>')),
    ).toEqual([
      { type: 'dropShadow', x: 10, y: 10, blur: 8.944272, spread: 0, color: '#000000FF', showBehind: true },
      { type: 'layerBlur', radius: 8 },
    ])

    const scaled = effectsOf(
      filter(
        `${FIGMA_START}${figmaShadow(1, 'BackgroundImageFix', '<feMorphology radius="3" operator="dilate" in="SourceAlpha" result="effect1_dropShadow"/><feOffset dy="4"/><feGaussianBlur stdDeviation="5"/>', '0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0.25 0')}${figmaEnd(1)}`,
      ),
      'url(#f)',
      parseTransform('scale(2) rotate(90)'),
    )?.[0]
    expect(scaled).toMatchObject({ x: -8, y: 0, blur: 20, spread: 6 })
    expect(effectsOf(FIGMA_ONE, 'url(#f)', parseTransform('rotate(30)'), 30)?.[0]).toMatchObject({ x: 0, y: 4 })
    expect(effectsOf(FIGMA_ONE, 'url(#f)', IDENTITY, 90)?.[0]).toMatchObject({ x: 4, y: 0 })
  })

  it('handles color-interpolation-filters inheritance (linearRGB vs sRGB) and Figma hard-alpha flood', () => {
    const half = tintRows([0.5, 0.5, 0.5], 1)
    expect(effectsOf(tintedShadow(half))).toMatchObject([{ color: '#BCBCBCFF' }])
    expect(effectsOf(tintedShadow(half, 'color-interpolation-filters="sRGB"'))).toMatchObject([{ color: '#808080FF' }])
    expect(effectsOf(`<defs style="color-interpolation-filters: sRGB">${tintedShadow(half)}</defs>`)).toMatchObject([
      { color: '#808080FF' },
    ])
    const own = tintedShadow(half, 'color-interpolation-filters="sRGB"').replace(
      '<feColorMatrix',
      '<feColorMatrix color-interpolation-filters="linearRGB"',
    )
    expect(effectsOf(own)).toMatchObject([{ color: '#BCBCBCFF' }])

    const hardFlood = filter(
      `<feOffset in="SourceAlpha" dy="4" result="moved"/><feFlood flood-color="#f00" flood-opacity="0.3"/>
      <feColorMatrix type="matrix" values="${tintRows([0, 0, 0], 127)}"/><feComposite in2="moved" operator="in"/>
      <feMerge><feMergeNode/><feMergeNode in="SourceGraphic"/></feMerge>`,
    )
    expect(effectsOf(hardFlood)).toMatchObject([{ type: 'dropShadow', y: 4, color: '#000000FF' }])
  })

  it('stops doubling filter graphs quickly and returns null for any unmappable filter', () => {
    for (const [name, step] of Object.entries({
      merge: '<feMerge result="a"><feMergeNode in="a"/><feMergeNode in="a"/></feMerge>',
      composite: '<feComposite in="a" in2="a" operator="over" result="a"/>',
      blend: '<feBlend in="a" in2="a" result="a"/>',
    })) {
      let effects: unknown
      const ms = timeOf(() => {
        effects = effectsOf(filter(`<feDropShadow result="a"/>${step.repeat(60)}`))
      })
      expect(effects, name).toBeNull()
      expect(ms, name).toBeLessThan(200)
    }

    const unmappable = {
      turbulence: filter('<feTurbulence baseFrequency="0.05"/><feGaussianBlur stdDeviation="2"/>'),
      bboxUnits: filter('<feGaussianBlur stdDeviation="0.1"/>', 'primitiveUnits="objectBoundingBox"'),
      innerDilate: figmaInner('dilate'),
      multiplyBlend: filter('<feOffset in="SourceAlpha" dy="4"/><feBlend mode="multiply" in="SourceGraphic"/>'),
      multiSource: filter('<feMerge><feMergeNode in="SourceGraphic"/><feMergeNode in="SourceGraphic"/></feMerge>'),
      hardenedBlur: filter(
        `<feGaussianBlur in="SourceAlpha" stdDeviation="3"/><feColorMatrix type="matrix" values="${tintRows([0, 0, 0], 127)}"/>
        <feOffset dy="4"/><feMerge><feMergeNode/><feMergeNode in="SourceGraphic"/></feMerge>`,
      ),
    }
    for (const [name, defs] of Object.entries(unmappable)) expect(effectsOf(defs), name).toBeNull()
    expect(effectsOf(ILLUSTRATOR, 'drop-shadow(2px 2px 4px black)')).toBeNull()
    expect(effectsOf(ILLUSTRATOR, 'url(#missing)')).toBeNull()
    expect(
      effectsOf(
        `${ILLUSTRATOR}${filter('<feGaussianBlur stdDeviation="2"/>').replace('id="f"', 'id="g"')}`,
        'url(#f) url(#g)',
      ),
    ).toBeNull()
  })
})
