import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { beforeAll, describe, expect, it } from 'vitest'

import type { CanvasKit } from '@dazbee/canvaskit'
import { loadCanvasKit } from '@dazbee/renderer/node'
import { svgToLayers } from '@dazbee/svg'

import { iconRawSvg, iconSvg } from './icon-svg.ts'
import type { IconIndex } from './search.ts'
import { ICON_SET_IDS, ICON_SETS } from './sets.ts'

/** The bundled sets' folder. */
const SETS = join(import.meta.dirname, '..', 'sets')

let ck: CanvasKit

beforeAll(async () => {
  ck = await loadCanvasKit()
})

/** The SVG reader's graphics of an icon's file, each with its fills and strokes. */
function graphicsOf(svg: string) {
  const { tree } = svgToLayers(ck, svg, { name: 'Icon' })
  return Object.values(tree.nodes).filter((node) => node.type === 'graphic')
}

describe('iconSvg', () => {
  it('outlines a style of lines into one filled shape in the colour, with no strokes', () => {
    const svg = iconSvg(ck, 'tabler', 'shopping-cart', 'outline', { colour: '#112233FF', size: 240 })
    expect(svg).not.toContain('stroke')
    const graphics = graphicsOf(svg)
    expect(graphics).toHaveLength(1)
    expect(graphics[0]?.props).toMatchObject({ fills: [{ type: 'solid', color: '#112233FF' }], strokes: [] })
  })

  it('outlines a line the width the set draws it: 2 of 24, ends rounded', () => {
    // tabler/minus is one line from (5, 12) to (19, 12): outlined, 16 wide with its round ends and 2 tall.
    const [graphic] = graphicsOf(iconSvg(ck, 'tabler', 'minus', 'outline', { colour: '#000000FF', size: 24 }))
    expect(graphic?.props).toMatchObject({ x: 4, y: 11, width: 16, height: 2 })
  })

  it('keeps a filled style’s paths as the set draws them, each in the colour, with its opacity', () => {
    const svg = iconSvg(ck, 'phosphor', 'star', 'duotone', { colour: '#AA0000FF', size: 100 })
    const graphics = graphicsOf(svg)
    expect(graphics).toHaveLength(2)
    expect(graphics.map(({ props }) => props.opacity).sort()).toEqual([0.2, 1])
    for (const { props } of graphics) expect(props.fills).toEqual([expect.objectContaining({ color: '#AA0000FF' })])
  })

  it('draws every icon the index lists in each of its styles, and no other', () => {
    const index = JSON.parse(readFileSync(join(SETS, 'index.json'), 'utf8')) as IconIndex
    for (const id of ICON_SET_IDS)
      for (const style of ICON_SETS[id].styles) {
        const drawn = Object.keys(JSON.parse(readFileSync(join(SETS, id, `${style}.json`), 'utf8')) as object).sort()
        const listed = index[id].flatMap(([name, styles]) => (styles.includes(style) ? [name] : [])).sort()
        expect(drawn.length).toBeGreaterThan(0)
        expect(drawn).toEqual(listed)
      }
  })

  it('refuses a style the set doesn’t draw the icon in', () => {
    expect(() => iconSvg(ck, 'tabler', 'star', 'bold', { colour: '#000000FF', size: 24 })).toThrow()
  })

  it('draws iconRawSvg without CanvasKit for both line and filled styles', () => {
    const line = iconRawSvg('tabler', 'shopping-cart', 'outline', '#112233')
    expect(line).toContain('viewBox="0 0 24 24"')
    expect(line).toContain('stroke="#112233"')
    const filled = iconRawSvg('phosphor', 'star', 'duotone', '#aa0000')
    expect(filled).toContain('viewBox="0 0 256 256"')
    expect(filled).toContain('fill="#aa0000"')
    expect(filled).toContain('opacity="0.2"')
    expect(iconRawSvg('tabler', 'minus', 'outline', 'currentColor')).toContain('stroke="currentColor"')
  })

  it('rejects invalid SVG colours in iconRawSvg and iconSvg', () => {
    expect(() => iconRawSvg('tabler', 'minus', 'outline', '#000" onload="alert(1)')).toThrow(/Invalid SVG icon colour/)
    expect(() => iconRawSvg('tabler', 'minus', 'outline', 'red')).toThrow(/Invalid SVG icon colour/)
    expect(() => iconSvg(ck, 'tabler', 'minus', 'outline', { colour: 'url(#x)', size: 24 })).toThrow(
      /Invalid SVG icon colour/,
    )
  })
})
