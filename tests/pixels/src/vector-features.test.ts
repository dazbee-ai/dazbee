// Vector export feature checks: 3D extrusion sides, outside strokes on shapes/booleans/self-crossing paths (#270),
// and path scaling with drawnIn across linked frames (#278).
import { inflateSync } from 'node:zlib'

import { afterAll, describe, expect, it } from 'vitest'

import { renderDesign, renderVector, resourceCache, shadedColour } from '@dazbee/renderer'
import { loadCanvasKit } from '@dazbee/renderer/node'

import { loadFixtures } from './fixtures.ts'
import { at, comparePixels, fixtureResources } from './pixels.ts'
import { pdfText, renderThreeWays, startPdfium, vectorDifference } from './vector.ts'

const ck = await loadCanvasKit()
const bytes = fixtureResources()
const cache = resourceCache(ck)
const pdfium = await startPdfium(afterAll)
afterAll(() => cache.delete())

describe('3D extrusion sides, outside strokes (#270), and path scale (#278)', () => {
  function filledPaths(pdf: Uint8Array): number {
    const file = new TextDecoder('latin1').decode(pdf)
    let fills = 0
    for (const found of file.matchAll(/stream\r?\n/g)) {
      const start = (found.index ?? 0) + found[0].length
      try {
        const content = inflateSync(pdf.subarray(start, file.indexOf('endstream', start))).toString('latin1')
        fills += content.split(/\s+/).filter((op) => op === 'f' || op === 'f*').length
      } catch {
        // non-Flate stream
      }
    }
    return fills
  }
  const svgPaths = (svg: Uint8Array) =>
    [...new TextDecoder().decode(svg).matchAll(/<path[^>]*>/g)].map((m) => m[0].replace(/ d="[^"]*"/, ''))

  it('exports 3D extrusion sides as one path (chosen and auto-shaded) and keeps straight text as PDF text', async () => {
    const saleWith = (extrusion: Record<string, unknown>) => ({
      meta: { designId: 'd', name: '3D' },
      pages: { p: { name: 'Page', order: 'a0' } },
      frames: { f: { pageId: 'p', name: 'F', width: 400, height: 200, x: 0, y: 0, order: 'a0' } },
      nodes: {
        sale: {
          type: 'text',
          parentId: 'f',
          link: 'sale',
          index: 'a0',
          name: 'sale',
          props: {
            x: 20,
            y: 20,
            width: 300,
            height: 140,
            boxMode: 'autoWidth',
            text: 'SALE',
            style: { fontFamily: 'Noto Sans', fontWeight: 800, fontSize: 80, color: '#E53935FF' },
            extrusion,
          },
        },
      },
    })
    const chosen = saleWith({ depth: 20, angle: 45, color: '#5D4037FF' })
    const chosenPdf = renderVector(ck, chosen, 'f', bytes, 'pdf', cache)
    expect(filledPaths(chosenPdf)).toBe(1)
    expect(await pdfText(pdfium, chosenPdf)).toContain('SALE')
    const chosenSvg = svgPaths(renderVector(ck, chosen, 'f', bytes, 'svg', cache))
    expect(chosenSvg.filter((p) => p.includes('fill="#5D4037"'))).toHaveLength(1)
    expect(chosenSvg).toHaveLength(2)

    const shaded = saleWith({ depth: 20, angle: 45 })
    const shadedSvg = svgPaths(renderVector(ck, shaded, 'f', bytes, 'svg', cache))
    const shade = shadedColour('#E53935FF').slice(0, 7)
    expect(shade).toBe('#952523')
    expect(shadedSvg.filter((p) => p.includes(`fill="${shade}"`))).toHaveLength(1)

    const effects = loadFixtures().find((f) => f.name === 'text-effects')
    if (!effects) throw new Error('fixture missing')
    const extText = await pdfText(pdfium, renderVector(ck, effects.json, 'extrusion', bytes, 'pdf', cache))
    expect(extText.match(/SALE/g)).toHaveLength(1)
    expect(extText).toContain('HOT DEAL')
    expect(extText).not.toContain('SUMMER')
    expect(extText).not.toContain('PARTY')
  })

  it('exports outside/inside/center strokes on shapes, booleans, and self-crossing paths as drawn', async () => {
    const solid = (color: string) => [{ type: 'solid', color }]
    const stroke = (align: 'inside' | 'center' | 'outside') => [
      { paint: { type: 'solid', color: '#000000FF' }, width: 10, align },
    ]
    const make = (align: 'inside' | 'center' | 'outside', kind: 'shape' | 'boolean') => ({
      meta: { designId: 'd', name: 'Outside strokes' },
      pages: { p1: { name: 'Page', order: 'a0' } },
      frames: {
        f: { pageId: 'p1', name: 'F', width: 300, height: 300, x: 0, y: 0, fills: solid('#FFFFFFFF'), order: 'a0' },
      },
      nodes:
        kind === 'shape'
          ? {
              box: {
                type: 'graphic',
                parentId: 'f',
                link: 'box',
                index: 'a0',
                name: 'Box',
                props: {
                  x: 50,
                  y: 50,
                  width: 200,
                  height: 200,
                  shape: { kind: 'rect', cornerRadius: 24 },
                  fills: solid('#2050E0FF'),
                  strokes: stroke(align),
                },
              },
            }
          : {
              both: {
                type: 'boolean',
                parentId: 'f',
                link: 'both',
                index: 'a0',
                name: 'Both',
                props: {
                  x: 50,
                  y: 50,
                  width: 200,
                  height: 200,
                  op: 'union',
                  fills: solid('#E02020FF'),
                  strokes: stroke(align),
                },
              },
              a: {
                type: 'graphic',
                parentId: 'both',
                link: 'a',
                index: 'a0',
                name: 'A',
                props: { x: 50, y: 50, width: 140, height: 140, shape: { kind: 'rect' }, fills: solid('#000000FF') },
              },
              b: {
                type: 'graphic',
                parentId: 'both',
                link: 'b',
                index: 'a1',
                name: 'B',
                props: {
                  x: 110,
                  y: 110,
                  width: 140,
                  height: 140,
                  shape: { kind: 'ellipse' },
                  fills: solid('#000000FF'),
                },
              },
            },
    })

    for (const [kind, align] of [
      ['shape', 'outside'],
      ['shape', 'inside'],
      ['boolean', 'outside'],
      ['boolean', 'center'],
    ] as const) {
      const { cpu, pdf, svg } = await renderThreeWays(ck, pdfium, make(align, kind), 'f', bytes, cache)
      expect(vectorDifference(cpu, svg), `${kind} ${align} svg`).toBeLessThan(1)
      expect(vectorDifference(cpu, pdf), `${kind} ${align} pdf`).toBeLessThan(1)
      if (kind === 'shape' && align === 'outside') {
        expect(at(cpu, 45, 150)).toEqual([0, 0, 0])
        expect(at(cpu, 55, 150)).toEqual([32, 80, 224])
        expect(at(svg, 55, 150)).toEqual([32, 80, 224])
      }
    }

    const starJson = {
      ...make('outside', 'shape'),
      nodes: {
        star: {
          type: 'graphic',
          parentId: 'f',
          link: 'star',
          index: 'a0',
          name: 'Star',
          props: {
            x: 50,
            y: 50,
            width: 200,
            height: 190,
            shape: { kind: 'path', d: 'M100 0 L159 181 L4 69 L196 69 L41 181 Z' },
            fills: solid('#2050E0FF'),
            strokes: stroke('outside'),
          },
        },
      },
    }
    const { cpu, pdf, svg } = await renderThreeWays(ck, pdfium, starJson, 'f', bytes, cache)
    expect(at(cpu, 150, 124)).toEqual([32, 80, 224])
    expect(at(svg, 150, 124)).toEqual([32, 80, 224])
    expect(vectorDifference(cpu, svg)).toBeLessThan(1)
    expect(vectorDifference(cpu, pdf)).toBeLessThan(1)
  })

  it('scales paths with drawnIn per frame across CPU/PDF/SVG and keeps unsized paths at own size', async () => {
    const D =
      'M0 25 C0 0 40 0 50 10 C60 0 100 0 100 25 C100 50 60 50 50 40 C40 50 0 50 0 25 Z M30 25 L50 15 L70 25 L50 35 Z'
    const D_SCALED =
      'M0 50 C0 0 120 0 150 20 C180 0 300 0 300 50 C300 100 180 100 150 80 C120 100 0 100 0 50 Z M90 50 L150 30 L210 50 L150 70 Z'
    const paint = {
      fills: [
        {
          type: 'linear',
          from: { x: 0, y: 0 },
          to: { x: 1, y: 1 },
          stops: [
            { offset: 0, color: '#FF2E7EFF' },
            { offset: 1, color: '#2F6BFFFF' },
          ],
        },
      ],
      strokes: [{ paint: { type: 'solid', color: '#1F2329FF' }, width: 6 }],
    }
    const white = [{ type: 'solid', color: '#FFFFFFFF' }]
    const pathDesign = (
      shape: Record<string, unknown>,
      box: { width: number; height: number },
      wide?: { width: number; height: number },
    ) => {
      const blob = {
        type: 'graphic',
        link: 'blob',
        index: 'a0',
        name: 'Blob',
        props: { x: 50, y: 50, ...box, shape: { kind: 'path', fillRule: 'evenodd', ...shape }, ...paint },
      }
      return {
        meta: { designId: 'd', name: 'Path scale' },
        pages: { p1: { name: 'Page', order: 'a0' } },
        frames: {
          f: { pageId: 'p1', name: 'F', width: 400, height: 200, x: 0, y: 0, fills: white, order: 'a0' },
          w: { pageId: 'p1', name: 'W', width: 400, height: 200, x: 600, y: 0, fills: white, order: 'a1' },
        },
        nodes: {
          blob: { ...blob, parentId: 'f' },
          'w-blob': { ...blob, parentId: 'w', props: { ...blob.props, ...wide } },
        },
      }
    }

    const linked = pathDesign(
      { d: D, drawnIn: { width: 100, height: 50 } },
      { width: 100, height: 50 },
      { width: 300, height: 100 },
    )
    const drawnAtSize = renderDesign(ck, pathDesign({ d: D_SCALED }, { width: 300, height: 100 }), 'f', bytes, cache)
    expect(
      comparePixels(
        renderDesign(ck, pathDesign({ d: D }, { width: 100, height: 50 }), 'f', bytes, cache),
        renderDesign(ck, linked, 'f', bytes, cache),
      ).differing,
    ).toBe(0)
    expect(comparePixels(drawnAtSize, renderDesign(ck, linked, 'w', bytes, cache)).differing).toBe(0)

    const { cpu, pdf, svg } = await renderThreeWays(ck, pdfium, linked, 'w', bytes, cache)
    expect(vectorDifference(cpu, pdf)).toBeLessThan(1)
    expect(vectorDifference(cpu, svg)).toBeLessThan(1)

    const unsized = renderDesign(ck, pathDesign({ d: D }, { width: 300, height: 100 }), 'f', bytes, cache)
    const atOwnSize = renderDesign(ck, pathDesign({ d: D }, { width: 100, height: 50 }), 'f', bytes, cache)
    const ink = (r: { pixels: Uint8Array }) =>
      Array.from(
        { length: r.pixels.length / 4 },
        (_, i) => (r.pixels[i * 4] ?? 255) < 250 || (r.pixels[i * 4 + 2] ?? 255) < 250,
      )
    expect(ink(unsized)).toEqual(ink(atOwnSize))
  })
})
