// SVG files turned into layers (#225): representative SVG fixtures compared with resvg,
// mirrored SVG text transforms, and turned layer drop-shadow offsets vs Chrome.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { Resvg } from '@resvg/resvg-js'
import { afterAll, describe, expect, it } from 'vitest'

import { renderDesign, resourceCache } from '@dazbee/renderer'
import { loadCanvasKit } from '@dazbee/renderer/node'
import { svgToLayers } from '@dazbee/svg'

import { ASSETS_DIR, fixtureResources, mirrored } from './pixels.ts'
import { vectorDifference } from './vector.ts'

const ck = await loadCanvasKit()
const bytes = fixtureResources()
const cache = resourceCache(ck)
afterAll(() => cache.delete())

const LOGOS = join(ASSETS_DIR, 'svg')
const LIMIT = 1
const CHROME_DRIFT = 2

/** Representative SVG fixtures covering clip/mask, CSS colours/radial, Figma badge/photo/shadows, strokes, image patterns/mirroring, and symbol/use. */
const CHECKED_SVGS: readonly [string, number][] = [
  ['clip-mask.svg', LIMIT],
  ['css-colours.svg', 1.25],
  ['figma-photo-card.svg', 0.3],
  ['figma-shadows.svg', 0.3],
  ['icon-stroke.svg', LIMIT],
  ['image-patterns.svg', 0.5],
  ['mirrored-images.svg', 0.3],
  ['symbol-use.svg', LIMIT],
]

function rasterise(text: string) {
  const image = new Resvg(text, {
    background: '#FFFFFF',
    fitTo: { mode: 'original' },
    font: { loadSystemFonts: false },
  }).render()
  return { width: image.width, height: image.height, pixels: new Uint8Array(image.pixels) }
}

function draw(text: string) {
  const { tree, root, width, height, skipped, images } = svgToLayers(ck, text)
  const nodes = Object.fromEntries(
    Object.entries(tree.nodes).map(([id, node]) => [id, id === root ? { ...node, parentId: 'f', index: 'a0' } : node]),
  )
  const design = {
    meta: { designId: 'd', name: 'Logo' },
    pages: { p1: { name: 'Page', order: 'a0' } },
    frames: {
      f: {
        pageId: 'p1',
        name: 'Logo',
        width: Math.round(width),
        height: Math.round(height),
        x: 0,
        y: 0,
        fills: [{ type: 'solid', color: '#FFFFFFFF' }],
        order: 'a0',
      },
    },
    nodes,
  }
  const resources =
    images.length === 0
      ? bytes
      : { ...bytes, images: { ...bytes.images, ...Object.fromEntries(images.map((i) => [i.key, i.bytes])) } }
  return { drawn: renderDesign(ck, design, 'f', resources, cache), skipped }
}

describe('SVG files as layers (#225)', () => {
  it.each(CHECKED_SVGS)('%s draws within %s percent of resvg', (file, limit) => {
    const text = readFileSync(join(LOGOS, file), 'utf8')
    const { drawn, skipped } = draw(text)
    expect(skipped).toEqual([])
    expect(vectorDifference(rasterise(text), drawn)).toBeLessThan(limit)
  })

  it('draws mirrored SVG text across and upside down matching mirrored plain renders', () => {
    const words = (transform: string) => `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="160">
      <text x="30" y="70" font-size="48" font-family="Noto Sans" fill="#E0115F" transform="${transform}">Sale 50%</text></svg>`
    const plain = draw(words('')).drawn
    for (const [transform, axis] of [
      ['translate(320 0) scale(-1 1)', 'x'],
      ['translate(0 160) scale(1 -1)', 'y'],
    ] as const) {
      expect(vectorDifference(mirrored(plain, axis), draw(words(transform)).drawn), axis).toBeLessThan(0.1)
    }
  })

  it('places turned rectangle and turned text drop shadows where Chrome draws them', () => {
    const turned = [
      {
        name: 'rect',
        file: `<svg xmlns="http://www.w3.org/2000/svg" width="240" height="200">
        <filter id="s" x="-200%" y="-200%" width="500%" height="500%" color-interpolation-filters="sRGB"><feDropShadow dx="0" dy="50" stdDeviation="0" flood-color="#0000FF"/></filter>
        <rect x="60" y="40" width="60" height="40" fill="#FF0000" transform="rotate(35 90 60)" filter="url(#s)"/></svg>`,
        chrome: { x: -28.7, y: 41.0 },
      },
      {
        name: 'text',
        file: `<svg xmlns="http://www.w3.org/2000/svg" width="240" height="200">
        <filter id="t" x="-500%" y="-500%" width="1100%" height="1100%" color-interpolation-filters="sRGB"><feDropShadow dx="0" dy="60" stdDeviation="0" flood-color="#0000FF"/></filter>
        <text x="40" y="50" font-size="40" font-family="Noto Sans" fill="#FF0000" transform="rotate(30 40 50)" filter="url(#t)">Sale</text></svg>`,
        chrome: { x: -30.5, y: 51.8 },
      },
    ]
    for (const { name, file, chrome } of turned) {
      const { drawn, skipped } = draw(file)
      expect(skipped, name).toEqual([])
      const sums = { red: [0, 0, 0], blue: [0, 0, 0] }
      for (let i = 0; i < drawn.width * drawn.height; i++) {
        const [r = 0, g = 0, b = 0] = drawn.pixels.subarray(i * 4, i * 4 + 3)
        const sum = r > 200 && g < 60 && b < 60 ? sums.red : b > 200 && r < 60 && g < 60 ? sums.blue : null
        if (!sum) continue
        sum[0] = (sum[0] ?? 0) + (i % drawn.width)
        sum[1] = (sum[1] ?? 0) + Math.floor(i / drawn.width)
        sum[2] = (sum[2] ?? 0) + 1
      }
      const dx = (sums.blue[0] ?? 0) / (sums.blue[2] || 1) - (sums.red[0] ?? 0) / (sums.red[2] || 1)
      const dy = (sums.blue[1] ?? 0) / (sums.blue[2] || 1) - (sums.red[1] ?? 0) / (sums.red[2] || 1)
      expect(Math.hypot(dx - chrome.x, dy - chrome.y), name).toBeLessThan(CHROME_DRIFT)
    }
  })
})
