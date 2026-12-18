// Consolidated PDF and SVG vector export checks (#56, #225, #270, #278):
// representative fixture parity, glyph placement, text-vs-path rules, turned/emoji glyphs,
// 3D extrusion sides, outside strokes on shapes/booleans/self-crossing paths, and path scaling.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { afterAll, describe, expect, it } from 'vitest'

import type { Canvas, Font, Path, PDFDocument, SkPicture, TextBlob } from '@dazbee/canvaskit'
import { exportDesign } from '@dazbee/export'
import { loadFontFiles } from '@dazbee/fonts/node'
import { emojiTestFont } from '@dazbee/fonts/test-fonts'
import { layoutText, render, renderVector, resourceCache, type SceneLayer, textMeasure } from '@dazbee/renderer'
import { loadCanvasKit } from '@dazbee/renderer/node'
import { framesOf, inOrder, parseDesign } from '@dazbee/schema'

import { loadFixtures } from './fixtures.ts'
import { pdfGlyphs } from './pdf-glyphs.ts'
import { cpuRender, encodePng, fixtureResources, OUTPUT_DIR, type Pixels } from './pixels.ts'
import {
  overWhite,
  pdfText,
  rasterisePdf,
  rasteriseSvg,
  readVectorBaselines,
  recordVectorBaseline,
  startPdfium,
  VECTOR_TYPES,
  vectorDifference,
} from './vector.ts'

type Affine = [number, number, number, number, number, number]

const UPDATE = process.env.UPDATE_VECTOR_BASELINES === '1'
if (UPDATE && process.env.CI) throw new Error('UPDATE_VECTOR_BASELINES rewrites the baselines, so CI must never set it')

const ck = await loadCanvasKit()
const bytes = fixtureResources()
const cache = resourceCache(ck)
const pdfium = await startPdfium(afterAll)
afterAll(() => cache.delete())

const allCases = loadFixtures().flatMap(({ name, json }) => {
  const parsed = parseDesign(json)
  if (!parsed.success) throw new Error(parsed.errors.join('\n'))
  const design = parsed.design
  return inOrder(design.pages).flatMap(([pageId]) =>
    framesOf(design, pageId).map(([frameId]) => ({ name, json, design, frameId, label: `${name} ${frameId}` })),
  )
})

/** Representative frames covering Latin/Arabic/Hindi text, images/masks, gradients/shadows, booleans, 3D extrusion, and text styles. */
const VECTOR_CHECKED = new Set([
  'arabic-ad sq',
  'english-sale-ad sq',
  'hindi-ad sq',
  'image-fills sq',
  'shadows-and-gradients sq',
  'shapes-and-booleans sq',
  'text-effects extrusion',
  'text-styles pt',
])
const cases = allCases.filter((c) => VECTOR_CHECKED.has(c.label))
const baselines = readVectorBaselines()
const pdfs = new Map<string, Uint8Array>()

const apply = ([a, b, c, d, e, f]: Affine, x: number, y: number) => [a * x + c * y + e, b * x + d * y + f] as const
const turn = (m: Affine, degrees: number, cx: number, cy: number): Affine => {
  if (degrees === 0) return m
  const r = (degrees * Math.PI) / 180
  const [cos, sin] = [Math.cos(r), Math.sin(r)]
  const [a, b, c, d, e, f] = m
  const tx = cx - cos * cx + sin * cy
  const ty = cy - sin * cx - cos * cy
  return [
    a * cos + c * sin,
    b * cos + d * sin,
    -a * sin + c * cos,
    -b * sin + d * cos,
    a * tx + c * ty + e,
    b * tx + d * ty + f,
  ]
}
const flip = (
  m: Affine,
  box: {
    x: number
    y: number
    width: number
    height: number
    flipX?: boolean | undefined
    flipY?: boolean | undefined
  },
): Affine => {
  const [a, b, c, d, e, f] = m
  const sx = box.flipX ? -1 : 1
  const sy = box.flipY ? -1 : 1
  const tx = box.flipX ? 2 * box.x + box.width : 0
  const ty = box.flipY ? 2 * box.y + box.height : 0
  return [a * sx, b * sx, c * sy, d * sy, a * tx + c * ty + e, b * tx + d * ty + f]
}

function rendererGlyphs(
  layers: readonly SceneLayer[],
  resources: ReturnType<typeof cache.resources>,
  m: Affine = [1, 0, 0, 1, 0, 0],
  into = new Map<number, [number, number][]>(),
) {
  for (const layer of layers) {
    const { props } = layer
    const turned = turn(m, props.rotation, props.x + props.width / 2, props.y + props.height / 2)
    if (layer.type === 'text') {
      const drawn = flip(turned, layer.props)
      const laid = layoutText(ck, layer.props, resources)
      for (const b of laid.blocks) {
        const pieces: [typeof b.paragraph | null, number, number][] = [
          [b.paragraph, b.x, b.y],
          [b.marker, b.markerX, b.y + b.markerY],
        ]
        for (const [paragraph, ox, oy] of pieces) {
          for (const line of paragraph?.getShapedLines() ?? []) {
            for (const run of line.runs) {
              run.glyphs.forEach((glyph, i) => {
                const atPt = apply(
                  drawn,
                  props.x + ox + (run.positions[2 * i] ?? 0),
                  props.y + laid.dy + oy + (run.positions[2 * i + 1] ?? 0),
                )
                into.set(glyph, [...(into.get(glyph) ?? []), [atPt[0], atPt[1]]])
              })
            }
          }
        }
      }
      laid.delete()
    }
    rendererGlyphs(layer.children, resources, turned, into)
  }
  return into
}

describe('PDF and SVG exports (#56)', () => {
  it.each(cases)('$label: PDF and SVG match the CPU render within baseline', async (c) => {
    const { name, json, frameId, label } = c
    const cpu = overWhite(cpuRender(ck, c, bytes, cache))
    for (const type of VECTOR_TYPES) {
      const file = renderVector(ck, json, frameId, bytes, type, cache)
      if (type === 'pdf') pdfs.set(label, file)
      const drawn = type === 'pdf' ? await rasterisePdf(pdfium, file) : rasteriseSvg(file)
      const measured = vectorDifference(cpu, drawn)
      if (UPDATE) {
        recordVectorBaseline(label, type, measured)
        continue
      }
      const baseline = baselines[label]?.[type]
      if (!baseline)
        throw new Error(`no ${type} vector baseline for ${label}; record one with UPDATE_VECTOR_BASELINES=1`)
      if (measured > baseline.limit) {
        const out = join(OUTPUT_DIR, 'vector', name)
        mkdirSync(out, { recursive: true })
        writeFileSync(join(out, `${frameId}.${type}`), file)
        writeFileSync(join(out, `${frameId}.cpu.png`), encodePng(ck, cpu))
        writeFileSync(join(out, `${frameId}.${type}.png`), encodePng(ck, drawn))
      }
      expect(measured, `${label} ${type}: % differing (baseline ${baseline.percent}%)`).toBeLessThanOrEqual(
        baseline.limit,
      )
    }
  })

  it('places every PDF glyph within 0.05 px of the renderer across representative fixtures', () => {
    const resources = cache.resources(bytes)
    for (const { design, frameId, json, label } of cases) {
      const scene = render(design, frameId, undefined, textMeasure(ck, resources), bytes.variables)
      const drawn = rendererGlyphs(scene.layers, resources)
      const inFile = pdfGlyphs(pdfs.get(label) ?? renderVector(ck, json, frameId, bytes, 'pdf', cache))
      let worst = 0
      for (const g of inFile) {
        const nearest = Math.min(...(drawn.get(g.glyph) ?? []).map(([x, y]) => Math.hypot(x - g.x, y - g.y)))
        worst = Math.max(worst, nearest)
      }
      expect(worst, `${label}: largest distance over ${inFile.length} glyphs`).toBeLessThanOrEqual(0.05)
    }
  })

  it('keeps straight/raised/image-filled text as text in PDF and exports curved/bounced text as shapes', async () => {
    const styles = allCases.find((c) => c.name === 'text-styles')
    const sale = allCases.find((c) => c.name === 'english-sale-ad')
    const raise = allCases.find((c) => c.name === 'text-effects' && c.frameId === 'raise')
    const filled = allCases.find((c) => c.name === 'text-effects' && c.frameId === 'image-fill')
    const shapes = allCases.find((c) => c.name === 'text-effects' && c.frameId === 'shapes')
    if (!styles || !sale || !raise || !filled || !shapes) throw new Error('fixtures missing')

    const stylesText = await pdfText(
      pdfium,
      pdfs.get(styles.label) ?? renderVector(ck, styles.json, styles.frameId, bytes, 'pdf', cache),
    )
    expect(stylesText).toContain('Bold outline')
    expect(stylesText.match(/Bold/g)).toHaveLength(1)
    expect(
      await pdfText(pdfium, pdfs.get(sale.label) ?? renderVector(ck, sale.json, sale.frameId, bytes, 'pdf', cache)),
    ).toContain('Summer sale')

    const raiseText = await pdfText(pdfium, renderVector(ck, raise.json, raise.frameId, bytes, 'pdf', cache))
    expect(raiseText).toContain('49')
    expect(raiseText).not.toContain('TODAY')
    expect(raiseText).not.toContain('Yummy')

    const filledPdf = renderVector(ck, filled.json, filled.frameId, bytes, 'pdf', cache)
    const filledText = await pdfText(pdfium, filledPdf)
    expect(filledText.match(/SNEAKERS/g)).toHaveLength(1)
    expect(filledText).toContain('Get the GOLD deal now')
    expect(filledText).not.toContain('SUMMER')
    const filledSvg = new TextDecoder().decode(renderVector(ck, filled.json, filled.frameId, bytes, 'svg', cache))
    expect(filledSvg).not.toContain('<text')
    expect(filledSvg).toContain('<image')

    expect((await pdfText(pdfium, renderVector(ck, shapes.json, shapes.frameId, bytes, 'pdf', cache))).trim()).toBe('')
    const shapesSvg = new TextDecoder().decode(renderVector(ck, shapes.json, shapes.frameId, bytes, 'svg', cache))
    expect(shapesSvg).not.toContain('<text')
    expect(shapesSvg).toContain('<path')
  })

  it('draws native vs synthetic small caps in PDF, sizes colour-adjusted image fills tightly, and names exported files', async () => {
    const text = (id: string, family: string) => ({
      type: 'text',
      parentId: 'f',
      link: id,
      index: id === 'own' ? 'a0' : 'a1',
      name: id,
      props: {
        x: 10,
        y: id === 'own' ? 10 : 80,
        width: 300,
        height: 60,
        text: 'Sale',
        style: { fontFamily: family, fontSize: 40, color: '#000000FF', features: { smcp: true } },
      },
    })
    const smallCaps = {
      meta: { designId: 'd', name: 'Small caps' },
      pages: { p: { name: 'Page', order: 'a0' } },
      frames: { f: { pageId: 'p', name: 'F', width: 320, height: 160, x: 0, y: 0, order: 'a0' } },
      nodes: { own: text('own', 'Noto Sans'), madeUp: text('madeUp', 'Noto Sans Devanagari') },
    }
    const [own, madeUp] = (await pdfText(pdfium, renderVector(ck, smallCaps, 'f', bytes, 'pdf', cache))).split(/\r?\n/)
    expect(own?.startsWith('S')).toBe(true)
    expect(own).not.toBe('SALE')
    expect(madeUp).toBe('SALE')

    const fills = allCases.find((c) => c.label === 'image-fills sq')
    if (!fills) throw new Error('fixture missing')
    const adjOnly = { ...fills.design, nodes: { adj0: fills.design.nodes.adj0 } }
    const pdf = new TextDecoder('latin1').decode(renderVector(ck, adjOnly, 'sq', bytes, 'pdf', cache))
    const sides = [...pdf.matchAll(/\/(?:Width|Height) (\d+)/g)].map((m) => Number(m[1]))
    expect(sides.length).toBeGreaterThan(0)
    expect(Math.max(...sides)).toBeLessThanOrEqual(150)

    const [first] = cases
    if (!first) throw new Error('no cases')
    for (const [type, mime] of [
      ['pdf', 'application/pdf'],
      ['svg', 'image/svg+xml'],
    ] as const) {
      const file = exportDesign(ck, first.json, { frameIds: [first.frameId], type }, bytes, cache)
      expect(file.type).toBe(mime)
      expect(file.name.endsWith(`.${type}`)).toBe(true)
    }
  })
})

describe('turned glyphs, colour emoji, and GlyphOutlines (#225)', () => {
  const WIDTH = 240
  const HEIGHT = 160
  const typeface = (fontBytes: Uint8Array) => {
    const face = ck.Typeface.MakeTypefaceFromData(fontBytes.slice().buffer)
    if (!face) throw new Error('CanvasKit could not read the font')
    return face
  }
  const notoSans = (weight: number) => {
    const face = loadFontFiles().find((f) => f.family === 'Noto Sans' && f.weight === weight)
    if (!face) throw new Error(`Noto Sans ${weight} is missing`)
    return typeface(face.bytes)
  }
  const letters = notoSans(400)
  const boldLetters = notoSans(800)
  const emoji = typeface(emojiTestFont())
  afterAll(() => {
    letters.delete()
    boldLetters.delete()
    emoji.delete()
  })

  const fontOf = (face: typeof letters, size: number) => {
    const font = new ck.Font(face, size)
    font.setHinting(ck.FontHinting.None)
    font.setSubpixel(true)
    return font
  }

  function turnedBlob(font: Font, text: string, angles: readonly number[], x: number, y: number, step = 40): TextBlob {
    const glyphs = font.getGlyphIDs(text)
    const xforms = [...glyphs].flatMap((_, i) => {
      const r = ((angles[i % angles.length] ?? 0) * Math.PI) / 180
      return [Math.cos(r), Math.sin(r), x + step * i, y]
    })
    return ck.TextBlob.MakeFromRSXformGlyphs(glyphs, xforms, font)
  }

  function record(draw: (canvas: Canvas) => void): SkPicture {
    const recorder = new ck.PictureRecorder()
    draw(recorder.beginRecording(ck.XYWHRect(0, 0, WIDTH, HEIGHT)))
    const picture = recorder.finishRecordingAsPicture()
    recorder.delete()
    return picture
  }

  function cpuPixels(picture: SkPicture): Pixels {
    const surface = ck.MakeSurface(WIDTH, HEIGHT)
    if (!surface) throw new Error('no surface')
    try {
      surface.getCanvas().clear(ck.WHITE)
      surface.getCanvas().drawPicture(picture)
      const image = surface.makeImageSnapshot()
      const pixels = image.readPixels(0, 0, {
        width: WIDTH,
        height: HEIGHT,
        colorType: ck.ColorType.RGBA_8888,
        alphaType: ck.AlphaType.Unpremul,
        colorSpace: ck.ColorSpace.SRGB,
      })
      image.delete()
      if (!(pixels instanceof Uint8Array)) throw new Error('no pixels')
      return { width: WIDTH, height: HEIGHT, pixels }
    } finally {
      surface.dispose()
    }
  }

  function asShapes(picture: SkPicture, keepColourGlyphs: boolean): { pdf: Uint8Array; svg: string } {
    const doc: PDFDocument = new ck.PDFDocument({
      title: '',
      author: '',
      creator: '',
      producer: '',
      lang: '',
      rasterDPI: 72,
      encodingQuality: 101,
    })
    const page = doc.beginPage(WIDTH, HEIGHT)
    if (!page) throw new Error('no PDF page')
    ck.DrawTextAsPaths(page, picture, keepColourGlyphs)
    doc.endPage()
    const pdf = doc.close()
    doc.delete()
    const svgDoc = new ck.SVGDocument(WIDTH, HEIGHT, ck.SVG_NO_PRETTY_XML)
    const into = svgDoc.canvas()
    if (!into) throw new Error('no SVG canvas')
    ck.DrawTextAsPaths(into, picture, keepColourGlyphs)
    const svg = svgDoc.close()
    svgDoc.delete()
    if (!pdf || !svg) throw new Error('CanvasKit could not finish the files')
    return { pdf, svg: new TextDecoder().decode(svg) }
  }

  const allowed = {
    pdf: Math.max(...Object.values(baselines).map((b) => b.pdf.limit)),
    svg: Math.max(...Object.values(baselines).map((b) => b.svg.limit)),
  }

  it('draws turned glyphs as paths and preserves colour emoji only when keepColourGlyphs is set', async () => {
    const font = fontOf(boldLetters, 110)
    const blob = turnedBlob(font, 'Turn', [30, 90], 2, 76, 52)
    const paint = new ck.Paint()
    paint.setAntiAlias(true)
    paint.setColor(ck.BLACK)
    const picture = record((canvas) => canvas.drawTextBlob(blob, 6, 4, paint))
    const { pdf, svg } = asShapes(picture, false)
    const cpu = cpuPixels(picture)
    for (const object of [picture, blob, font]) object.delete()

    expect(await pdfText(pdfium, pdf)).toBe('')
    expect(svg).not.toContain('<text')
    expect(svg).toContain('<path')
    const drawn = { pdf: await rasterisePdf(pdfium, pdf), svg: rasteriseSvg(new TextEncoder().encode(svg)) }
    const dark = ({ pixels }: Pixels) => pixels.filter((v, i) => i % 4 === 0 && v < 128).length
    for (const type of ['pdf', 'svg'] as const) {
      expect(vectorDifference(cpu, drawn[type]), type).toBeLessThanOrEqual(allowed[type])
      expect(Math.abs(dark(drawn[type]) / dark(cpu) - 1), type).toBeLessThan(0.05)
    }

    const bodyFont = fontOf(letters, 40)
    const emojiFont = fontOf(emoji, 40)
    const turnedLetters = turnedBlob(bodyFont, 'Hi', [30], 20, 60)
    const turnedEmoji = turnedBlob(emojiFont, '\u{1F600}', [30], 120, 60)
    const straightEmoji = ck.TextBlob.MakeFromText('\u{1F389}', emojiFont)
    const emojiPic = record((canvas) => {
      canvas.drawTextBlob(turnedLetters, 0, 0, paint)
      canvas.drawTextBlob(turnedEmoji, 10, 10, paint)
      canvas.drawTextBlob(straightEmoji, 20, 130, paint)
    })
    const kept = asShapes(emojiPic, true)
    const dropped = asShapes(emojiPic, false)
    for (const object of [emojiPic, turnedLetters, turnedEmoji, straightEmoji, paint, bodyFont, emojiFont])
      object.delete()

    const count = (text: string, part: string) => text.split(part).length - 1
    const keptText = await pdfText(pdfium, kept.pdf)
    expect(count(keptText, '\u{1F600}')).toBe(1)
    expect(count(keptText, '\u{1F389}')).toBe(1)
    expect(keptText).not.toContain('H')
    expect(count(kept.svg, '<text')).toBe(2)
    expect(await pdfText(pdfium, dropped.pdf)).toBe('')
    expect(dropped.svg).not.toContain('<text')
  })

  it('GlyphOutlines returns placed glyph bounds including negative coordinates and ignores non-text shapes', () => {
    const font = fontOf(letters, 48)
    const negBlob = turnedBlob(font, 'Hi', [30], -200, -100)
    const paint = new ck.Paint()
    const recorder = new ck.PictureRecorder()
    recorder.beginRecording(ck.LTRBRect(-400, -400, 400, 400), true).drawTextBlob(negBlob, 0, 0, paint)
    const negPic = recorder.finishRecordingAsPicture()
    recorder.delete()
    const negOutlines = ck.GlyphOutlines(negPic)
    const [nl = 0, nt = 0, nr = 0, nb = 0] = [...negOutlines.computeTightBounds()]
    expect(nr).toBeGreaterThan(nl)
    expect(nr).toBeLessThan(0)
    expect(nb).toBeLessThan(0)
    expect(nt).toBeGreaterThan(-200)
    for (const o of [negOutlines, negPic, negBlob]) o.delete()

    const straightGlyphs = font.getGlyphIDs('Ab')
    const straight = ck.TextBlob.MakeFromGlyphs(straightGlyphs, font)
    const turnedGlyphs = font.getGlyphIDs('Hy')
    const turned = turnedBlob(font, 'Hy', [90], 140, 40)
    const picture = record((canvas) => {
      canvas.save()
      canvas.translate(7, 11)
      canvas.scale(1.5, 1.5)
      canvas.drawTextBlob(straight, 10, 60, paint)
      canvas.drawTextBlob(turned, 5, 8, paint)
      canvas.restore()
      canvas.drawRect(ck.XYWHRect(300, 300, 40, 40), paint)
    })
    const outlines: Path = ck.GlyphOutlines(picture)
    const place = (x: number, y: number) => [7 + 1.5 * x, 11 + 1.5 * y] as const
    const corners: (readonly [number, number])[] = []
    const edges = (bounds: Float32Array, i: number) =>
      [...bounds.slice(4 * i, 4 * i + 4)] as [number, number, number, number]
    const straightBounds = font.getGlyphBounds(straightGlyphs)
    const advances = font.getGlyphWidths(straightGlyphs)
    let pen = 10
    straightGlyphs.forEach((_, i) => {
      const [l, t, r, b] = edges(straightBounds, i)
      corners.push(place(pen + l, 60 + t), place(pen + r, 60 + b))
      pen += advances[i] ?? 0
    })
    const turnedBounds = font.getGlyphBounds(turnedGlyphs)
    turnedGlyphs.forEach((_, i) => {
      const [l, t, r, b] = edges(turnedBounds, i)
      const tx = 145 + 40 * i
      corners.push(place(tx - b, 48 + l), place(tx - t, 48 + r))
    })
    const expected = [
      Math.min(...corners.map(([x]) => x)),
      Math.min(...corners.map(([, y]) => y)),
      Math.max(...corners.map(([x]) => x)),
      Math.max(...corners.map(([, y]) => y)),
    ]
    const bounds = [...outlines.computeTightBounds()]
    const inRect = outlines.contains(320, 320)
    for (const o of [outlines, picture, straight, turned, paint, font]) o.delete()
    const inward = [1, 1, -1, -1]
    bounds.forEach((edge, i) => {
      const gap = (edge - (expected[i] ?? Number.NaN)) * (inward[i] ?? 0)
      expect(gap, `edge ${i}`).toBeGreaterThanOrEqual(0)
      expect(gap, `edge ${i}`).toBeLessThan(1.5)
    })
    expect(inRect).toBe(false)
  })
})
