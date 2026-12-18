import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { beforeAll, describe, expect, it } from 'vitest'

import type { CanvasKit } from '@dazbee/canvaskit'
import { loadCanvasKit } from '@dazbee/renderer/node'
import { imageFits, MAX_UPLOAD_BYTES } from '@dazbee/schema'
import { svgToLayers } from '@dazbee/svg'

import { iconRawSvg, iconSvg } from './icon-svg.ts'
import { type PatternEntry, patternsOf, patternTile, tiledPattern } from './pattern-tile.ts'
import { stickerPictures } from './pictures.ts'
import type { IconIndex, StickerIndex } from './search.ts'
import { ICON_SET_IDS, ICON_SETS, STICKER_SET_IDS, STICKER_SETS } from './sets.ts'
import { stickerFile } from './sticker-file.ts'

const SETS = join(import.meta.dirname, '..', 'sets')

let ck: CanvasKit

beforeAll(async () => {
  ck = await loadCanvasKit()
})

function graphicsOf(svg: string) {
  const { tree } = svgToLayers(ck, svg, { name: 'Icon' })
  return Object.values(tree.nodes).filter((node) => node.type === 'graphic')
}

describe('iconSvg and iconRawSvg', () => {
  it('outlines line icons into filled shapes with exact geometry and preserves filled duotone styles', () => {
    const outlined = iconSvg(ck, 'tabler', 'shopping-cart', 'outline', { colour: '#112233FF', size: 240 })
    expect(outlined).not.toContain('stroke')
    const cartGraphics = graphicsOf(outlined)
    expect(cartGraphics).toHaveLength(1)
    expect(cartGraphics[0]?.props).toMatchObject({ fills: [{ type: 'solid', color: '#112233FF' }], strokes: [] })

    const [minus] = graphicsOf(iconSvg(ck, 'tabler', 'minus', 'outline', { colour: '#000000FF', size: 24 }))
    expect(minus?.props).toMatchObject({ x: 4, y: 11, width: 16, height: 2 })

    const duotone = graphicsOf(iconSvg(ck, 'phosphor', 'star', 'duotone', { colour: '#AA0000FF', size: 100 }))
    expect(duotone).toHaveLength(2)
    expect(duotone.map(({ props }) => props.opacity).sort()).toEqual([0.2, 1])
    for (const { props } of duotone) expect(props.fills).toEqual([expect.objectContaining({ color: '#AA0000FF' })])
  })

  it('draws iconRawSvg without CanvasKit, rejects invalid styles/colours, and matches icon index to set files', () => {
    const line = iconRawSvg('tabler', 'shopping-cart', 'outline', '#112233')
    expect(line).toContain('viewBox="0 0 24 24"')
    expect(line).toContain('stroke="#112233"')
    const filled = iconRawSvg('phosphor', 'star', 'duotone', '#aa0000')
    expect(filled).toContain('viewBox="0 0 256 256"')
    expect(filled).toContain('fill="#aa0000"')
    expect(filled).toContain('opacity="0.2"')
    expect(iconRawSvg('tabler', 'minus', 'outline', 'currentColor')).toContain('stroke="currentColor"')

    expect(() => iconSvg(ck, 'tabler', 'star', 'bold', { colour: '#000000FF', size: 24 })).toThrow()
    expect(() => iconRawSvg('tabler', 'minus', 'outline', '#000" onload="alert(1)')).toThrow(/Invalid SVG icon colour/)
    expect(() => iconRawSvg('tabler', 'minus', 'outline', 'red')).toThrow(/Invalid SVG icon colour/)
    expect(() => iconSvg(ck, 'tabler', 'minus', 'outline', { colour: 'url(#x)', size: 24 })).toThrow(
      /Invalid SVG icon colour/,
    )

    const index = JSON.parse(readFileSync(join(SETS, 'index.json'), 'utf8')) as IconIndex
    for (const id of ICON_SET_IDS)
      for (const style of ICON_SETS[id].styles) {
        const drawn = Object.keys(JSON.parse(readFileSync(join(SETS, id, `${style}.json`), 'utf8')) as object).sort()
        const listed = index[id].flatMap(([name, styles]) => (styles.includes(style) ? [name] : [])).sort()
        expect(drawn.length).toBeGreaterThan(0)
        expect(drawn).toEqual(listed)
      }
  })
})

describe('patternTile and tiledPattern', () => {
  const LINES: PatternEntry = {
    title: 'Lines - 1',
    slug: 'lines-1',
    mode: 'stroke',
    width: 20,
    height: 10,
    tags: ['lines'],
    path: "<path d='M0 5h20'/>",
  }
  const DOTS: PatternEntry = {
    title: 'Circles - 1',
    slug: 'circles-1',
    mode: 'fill',
    width: 10,
    height: 10,
    tags: ['circles'],
    path: "<path d='M2 2h2v2h-2z'/>~<path d='M6 6h2v2h-2z'/>",
  }

  it('parses pattern index, builds SVG tiles, and tiles patterns clipped to box with optional colours/backdrop', () => {
    const index = `const index = ${JSON.stringify([LINES, DOTS])}; export default index;`
    expect(patternsOf(index).map(({ slug }) => slug)).toEqual(['lines-1', 'circles-1'])
    expect(patternTile(DOTS)).toBe(
      "<svg xmlns='http://www.w3.org/2000/svg' width='10' height='10'>" +
        "<rect x='0' y='0' width='100%' height='100%' fill='hsla(0,0%,100%,1)'/>" +
        "<path d='M2 2h2v2h-2z'  stroke-width='1' stroke='none' fill='hsla(258.5,59.4%,59.4%,1)'/>" +
        "<path d='M6 6h2v2h-2z'  stroke-width='1' stroke='none' fill='hsla(339.6,82.2%,51.6%,1)'/></svg>",
    )
    expect(patternTile(LINES)).toContain("stroke-width='1' stroke='hsla(258.5,59.4%,59.4%,1)' fill='none'/>")

    const svg = tiledPattern(ck, patternTile(DOTS), { width: 108, height: 54 })
    const read = svgToLayers(ck, svg, { name: 'Dots' })
    expect([read.width, read.height]).toEqual([108, 54])
    expect(read.skipped).toEqual([])
    const shapes = [...svg.matchAll(/<path d="([^"]+)" fill="([^"]+)"\/>/g)]
    expect(shapes.map(([, , fill]) => fill)).toEqual(['hsla(258.5,59.4%,59.4%,1)', 'hsla(339.6,82.2%,51.6%,1)'])
    const path = ck.Path.MakeFromSVGString(shapes[0]?.[1] ?? '')
    const [left = 0, top = 0, right = 0, bottom = 0] = path?.getBounds() ?? []
    expect([left >= 0, top >= 0, left < 8, top < 8, right <= 108, bottom <= 54, right > 100, bottom > 46]).toEqual([
      true,
      true,
      true,
      true,
      true,
      true,
      true,
      true,
    ])
    path?.delete()
    expect(svg).toContain('<rect width="108" height="54" fill="hsla(0,0%,100%,1)"/>')

    const tile = patternTile(LINES)
    const coloured = tiledPattern(ck, tile, { width: 100, height: 100 }, { paths: '#e4572e', backdrop: '#102030' })
    expect(coloured).toContain('fill="#e4572e"')
    expect(coloured).toContain('<rect width="100" height="100" fill="#102030"/>')
    const bare = tiledPattern(ck, tile, { width: 100, height: 100 }, { backdrop: null })
    expect(bare).not.toContain('<rect width="100" height="100" fill=')
    expect(bare).toContain('fill="hsla(258.5,59.4%,59.4%,1)"')
  })

  it('caps repeat point/length limits on huge or thin boxes and rejects invalid colours or injected tiles', () => {
    const bigSvg = tiledPattern(ck, patternTile(DOTS), { width: 8000, height: 8000 })
    const points = [...bigSvg.matchAll(/<path d="([^"]+)"/g)].reduce((sum, [, d = '']) => {
      const path = ck.Path.MakeFromSVGString(d)
      const count = path?.countPoints() ?? 0
      path?.delete()
      return sum + count
    }, 0)
    expect(points).toBeLessThanOrEqual(200_000)

    const lineTile = patternTile(LINES)
    for (const box of [
      { width: 0.001, height: 100_000 },
      { width: 100_000, height: 0.001 },
    ])
      expect(tiledPattern(ck, lineTile, box).length).toBeLessThan(1_000_000)

    expect(() => tiledPattern(ck, lineTile, { width: 10, height: 10 }, { paths: 'red"/><x a="' })).toThrow(/#rrggbb/)
    expect(() => tiledPattern(ck, '<svg xmlns="http://www.w3.org/2000/svg"/>', { width: 10, height: 10 })).toThrow()
    const injected = patternTile(DOTS).replace("fill='hsla(0,0%,100%,1)'", 'fill=\'red"/><script>x</script><x a="\'')
    expect(() => tiledPattern(ck, injected, { width: 10, height: 10 })).toThrow(/isn’t a colour/)
  })
})

describe('stickerFile', () => {
  const index = JSON.parse(readFileSync(join(SETS, 'stickers.json'), 'utf8')) as StickerIndex

  it('returns picture metadata, converts drawing SVGs to layers across every drawing set, and rejects invalid lookups', () => {
    expect(stickerFile('fluent-emoji', 'rocket', '3d')).toEqual({
      format: 'picture',
      path: 'assets/Rocket/3D/rocket_3d.png',
      sha256: expect.stringMatching(/^[0-9a-f]{64}$/),
      byteSize: expect.any(Number),
      width: 256,
      height: 256,
    })

    for (const set of STICKER_SET_IDS) {
      const drawingStyles = STICKER_SETS[set].styles.filter((s) => s.format === 'drawing')
      for (const { name: style } of drawingStyles) {
        const sample = index[set].find(([, styles]) => styles.includes(style))?.[0]
        expect(sample).toBeDefined()
        const file = stickerFile(set, sample ?? '', style)
        expect(file.format).toBe('drawing')
        if (file.format !== 'drawing') continue
        const { tree, skipped } = svgToLayers(ck, file.svg, { name: sample ?? '' })
        expect(Object.values(tree.nodes).filter(({ type }) => type === 'graphic').length).toBeGreaterThan(0)
        expect(skipped).toEqual([])
      }
    }

    expect(() => stickerFile('open-peeps', 'peep-2', '3d')).toThrow()
    expect(() => stickerFile('open-doodles', 'no-such-doodle', 'drawing')).toThrow()
  })

  it('matches sticker index to bundled files and validates all picture upload limits', () => {
    for (const set of STICKER_SET_IDS)
      for (const { name: style, format } of STICKER_SETS[set].styles) {
        const listed = index[set].flatMap(([name, styles]) => (styles.includes(style) ? [name] : [])).sort()
        const files =
          format === 'picture'
            ? stickerPictures().flatMap((picture) =>
                picture.sticker.startsWith(`${set}/`) && picture.style === style
                  ? [picture.sticker.split('/')[1] ?? '']
                  : [],
              )
            : Object.keys(JSON.parse(readFileSync(join(SETS, set, `${style}.json`), 'utf8')) as object)
        expect(listed.length).toBeGreaterThan(0)
        expect(files.sort()).toEqual(listed)
      }

    for (const picture of stickerPictures()) {
      expect(imageFits(picture) && picture.byteSize <= MAX_UPLOAD_BYTES && picture.path.endsWith('.png')).toBe(true)
    }
  })
})
