import { beforeAll, describe, expect, it } from 'vitest'

import type { CanvasKit } from '@dazbee/canvaskit'
import { openSession, plainStore } from '@dazbee/doc'
import { FALLBACK_FAMILIES } from '@dazbee/fonts'
import { loadFontFiles } from '@dazbee/fonts/node'
import type { ResourceBytes } from '@dazbee/renderer'
import { loadCanvasKit } from '@dazbee/renderer/node'
import { type Design, parseDesign } from '@dazbee/schema'

import { agentRender } from './agent-render.ts'
import { frameWarnings, runAgentBatchWithWarnings, whenWarned } from './agent-warnings.ts'

let ck: CanvasKit
let bytes: ResourceBytes

beforeAll(async () => {
  ck = await loadCanvasKit()
  const surface = ck.MakeSurface(360, 640)
  if (!surface) throw new Error('no surface')
  const canvas = surface.getCanvas()
  canvas.clear(ck.WHITE)
  const paint = new ck.Paint()
  paint.setColor(ck.BLACK)
  canvas.drawRect(ck.XYWHRect(180, 0, 180, 640), paint)
  paint.delete()
  const image = surface.makeImageSnapshot()
  const halves = image.encodeToBytes()
  image.delete()
  surface.dispose()
  if (!halves) throw new Error('no PNG')

  bytes = {
    fonts: loadFontFiles().map((f) => ({ family: f.family, bytes: f.bytes })),
    fallbackFamilies: [...FALLBACK_FAMILIES],
    images: { halves },
  }
})

const style = { fontFamily: 'Noto Sans', fontSize: 24, color: '#111111FF' }
const title = {
  type: 'text',
  index: 'a1',
  name: 'Title',
  props: { x: 60, y: 200, width: 200, height: 60, boxMode: 'fixed', text: 'Sale', style },
}
const square = {
  type: 'graphic',
  index: 'a0',
  name: 'Square',
  props: { x: 20, y: 20, width: 40, height: 40, shape: { kind: 'rect' }, fills: [] },
}
const white = { type: 'solid', color: '#FFFFFFFF' }
const black = { type: 'solid', color: '#000000FF' }
const band = { x: 0, y: 180, width: 360, height: 100 }
const fontsHere = (given = bytes) => ({ fontsLoaded: () => Promise.resolve(), bytes: () => given })

const over = (id: string, layer: { type: string; name: string; props: object; [key: string]: unknown }) => ({
  [id]: { index: 'a2', parentId: 'story', link: id, ...layer },
})
const behind = (id: string, box: object, fill: object) =>
  over(id, { type: 'graphic', name: id, index: 'a0V', props: { ...square.props, ...box, fills: [fill] } })
const second = (props: object = {}) =>
  over('second', { type: 'text', name: 'Second', props: { ...title.props, ...props } })
const logo = (props: object = {}, own: object = { role: 'logo' }) =>
  over('logo', { type: 'graphic', name: 'Logo', ...own, props: { ...square.props, fills: [black], ...props } })

function storyWith(
  change: { square?: object; title?: object; more?: Record<string, object> } = {},
  frame: { width?: number; height?: number; x?: number; y?: number; fills?: object[] } = {},
): Design {
  const layer = (base: { props: object }, id: string, props: object = {}) => ({
    ...base,
    parentId: 'story',
    link: id,
    props: { ...base.props, ...props },
  })
  const parsed = parseDesign({
    meta: { designId: 'd', name: 'Agent' },
    pages: { p: { name: 'Page', order: 'a0' } },
    frames: { story: { pageId: 'p', name: 'Story', width: 360, height: 640, x: 0, y: 0, order: 'a0', ...frame } },
    nodes: {
      square: layer(square, 'square', change.square),
      title: layer(title, 'title', change.title),
      ...change.more,
    },
  })
  if (!parsed.success) throw new Error(parsed.errors.join('\n'))
  return parsed.design
}

const kindsOf = (design: Design, layerIds?: string[]) =>
  frameWarnings(ck, design, 'story', bytes, layerIds ? { layerIds } : {}).map(({ layerId, kind }) => [layerId, kind])

function designOfSize(width: number, height: number): Design {
  const parsed = parseDesign({
    meta: { designId: 'd', name: 'Agent' },
    pages: { p: { name: 'Page', order: 'a0' } },
    frames: {
      f: {
        pageId: 'p',
        name: 'Frame',
        width,
        height,
        x: 0,
        y: 0,
        order: 'a0',
        fills: [{ type: 'solid', color: '#FF0000FF' }],
      },
    },
    nodes: {
      square: {
        type: 'graphic',
        parentId: 'f',
        index: 'a0',
        link: 'square',
        name: 'Square',
        props: {
          x: 0,
          y: 0,
          width: width / 2,
          height,
          shape: { kind: 'rect' },
          fills: [{ type: 'solid', color: '#0000FFFF' }],
        },
      },
    },
  })
  if (!parsed.success) throw new Error(parsed.errors.join('\n'))
  return parsed.design
}

function decoded(png: Uint8Array, x: number, y: number) {
  const image = ck.MakeImageFromEncoded(png)
  if (!image) throw new Error('could not decode')
  try {
    const px = image.readPixels(x, y, {
      width: 1,
      height: 1,
      colorType: ck.ColorType.RGBA_8888,
      alphaType: ck.AlphaType.Unpremul,
      colorSpace: ck.ColorSpace.SRGB,
    })
    return { size: [image.width(), image.height()], px: [...(px as Uint8Array)] }
  } finally {
    image.delete()
  }
}

describe('agentRender', () => {
  it('caps large frames to 1600 long side and small frames to 2x with exact pixels', () => {
    const large = agentRender(ck, designOfSize(4000, 2000), 'f', bytes)
    expect(large.scale).toBe(0.4)
    expect([large.width, large.height]).toEqual([1600, 800])
    expect(decoded(large.png, 100, 400)).toEqual({ size: [1600, 800], px: [0, 0, 255, 255] })
    expect(decoded(large.png, 1500, 400).px).toEqual([255, 0, 0, 255])

    const small = agentRender(ck, designOfSize(100, 50), 'f', bytes)
    expect(small.scale).toBe(2)
    expect(decoded(small.png, 0, 0).size).toEqual([200, 100])
  })

  it('lowers scale to fit maxBytes down to 16px long side and throws when impossible', () => {
    const d = designOfSize(4000, 2000)
    const full = agentRender(ck, d, 'f', bytes)
    const maxBytes = Math.floor(full.png.length / 2)
    const shot = agentRender(ck, d, 'f', bytes, { maxBytes })
    expect(shot.png.length).toBeLessThanOrEqual(maxBytes)
    expect(shot.scale).toBeLessThan(full.scale)
    expect(decoded(shot.png, 0, 0).size).toEqual([shot.width, shot.height])

    const smallest = agentRender(ck, d, 'f', bytes, { maxSize: 16 })
    const fitMin = agentRender(ck, d, 'f', bytes, { maxBytes: smallest.png.length })
    expect([fitMin.width, fitMin.height]).toEqual([16, 8])

    expect(() => agentRender(ck, d, 'f', bytes, { maxBytes: 10 })).toThrow('no render of frame "f" fits in 10 bytes')
  })
})

describe('frameWarnings', () => {
  it('reports no warnings for clean frames and flags missingFont and missingCharacters', () => {
    expect(frameWarnings(ck, storyWith(), 'story', bytes)).toEqual([])
    expect(
      frameWarnings(ck, storyWith({ title: { style: { ...style, fontFamily: 'Nowhere Sans' } } }), 'story', bytes)[0],
    ).toMatchObject({ layerId: 'title', kind: 'missingFont' })
    expect(frameWarnings(ck, storyWith({ title: { text: 'Runes ᚠ ᚠ 𝄞' } }), 'story', bytes)[0]).toMatchObject({
      layerId: 'title',
      kind: 'missingCharacters',
      message: expect.stringContaining('ᚠ 𝄞'),
    })
  })

  it('flags fixed-box height/word/bounce overflow and pastMaxLines', () => {
    const tall = frameWarnings(ck, storyWith({ title: { height: 10 } }), 'story', bytes)
    expect(tall[0]).toMatchObject({ layerId: 'title', kind: 'overflow' })
    expect(tall[0]?.message).toMatch(/overflows its fixed box: its lines are \d+ px tall/)
    expect(
      frameWarnings(
        ck,
        storyWith({ title: { text: 'Supercalifragilistic', width: 60, height: 200 } }),
        'story',
        bytes,
      )[0],
    ).toMatchObject({ kind: 'overflow', message: expect.stringContaining('a word is wider') })
    expect(kindsOf(storyWith({ title: { height: 10, boxMode: 'autoHeight' } }))).toEqual([])
    const bounced = storyWith({
      title: { text: 'Bounce', height: 40, bounce: { style: 'wavy', amount: 100, seed: 1 } },
    })
    expect(kindsOf(bounced)).toEqual([['title', 'overflow']])
    expect(
      kindsOf(storyWith({ title: { text: 'One\nTwo\nThree', boxMode: 'autoHeight', height: 200, maxLines: 2 } })),
    ).toEqual([['title', 'pastMaxLines']])
    expect(kindsOf(storyWith({ title: { text: 'one two three four five six', width: 60, maxLines: 1 } }))).toEqual([
      ['title', 'pastMaxLines'],
    ])
    expect(kindsOf(storyWith({ title: { text: 'One\nTwo', boxMode: 'autoHeight', maxLines: 2 } }))).toEqual([])
  })

  it('flags outsideFrame (accounting for parent rotation and groups) and cutOff by drawn ink', () => {
    expect(kindsOf(storyWith({ square: { x: 400 } }))).toEqual([['square', 'outsideFrame']])
    expect(kindsOf(storyWith({ square: { x: 340 } }))).toEqual([])
    expect(kindsOf(storyWith({ square: { x: 400 } }, { x: -2000 }))).toEqual([['square', 'outsideFrame']])

    const group = { type: 'group', index: 'a2', name: 'Group', parentId: 'story', link: 'group' }
    const inGroup = storyWith({
      more: {
        group: { ...group, props: { x: 400, y: 20, width: 40, height: 40 } },
        dot: { ...square, name: 'Dot', parentId: 'group', link: 'dot', props: { ...square.props, x: 400 } },
      },
    })
    expect(kindsOf(inGroup)).toEqual([['group', 'outsideFrame']])
    expect(kindsOf(inGroup, ['dot'])).toEqual([['dot', 'outsideFrame']])

    // Rotated parent brings child inside frame
    const box = { type: 'box', index: 'a2', name: 'Box', parentId: 'story', link: 'box' }
    expect(
      kindsOf(
        storyWith({
          more: {
            box: { ...box, props: { x: -50, y: 100, width: 200, height: 100, rotation: 180 } },
            dot: { ...square, name: 'Dot', parentId: 'box', link: 'dot', props: { ...square.props, x: -50, y: 120 } },
          },
        }),
      ),
    ).toEqual([])

    // cutOff by drawn ink (text & logo), not empty box overhang or non-logo graphic
    expect(kindsOf(storyWith({ title: { x: 330 } }))).toEqual([['title', 'cutOff']])
    expect(kindsOf(storyWith({ title: { x: 300, text: 'I' } }))).toEqual([])
    expect(kindsOf(storyWith({ more: logo({ x: 340 }) }))).toEqual([['logo', 'cutOff']])
    expect(kindsOf(storyWith({ more: logo({ x: 340 }, {}) }))).toEqual([])
  })

  it('flags tooSmall text by smallest run across frame sizes and exempts text inside a logo group', () => {
    expect(frameWarnings(ck, storyWith({}, { width: 1080, height: 1920 }), 'story', bytes)[0]).toMatchObject({
      layerId: 'title',
      kind: 'tooSmall',
    })
    const big = { style: { ...style, fontSize: 40 } }
    expect(kindsOf(storyWith({ title: big }, { width: 1080, height: 1920 }))).toEqual([])
    expect(
      kindsOf(
        storyWith(
          { title: { ...big, text: 'Sale now', runs: [{ start: 5, end: 8, style: { fontSize: 20 } }] } },
          { width: 1080, height: 1920 },
        ),
      ),
    ).toEqual([['title', 'tooSmall']])
    expect(kindsOf(storyWith({ title: { style: { ...style, fontSize: 10 } } }, { width: 300, height: 250 }))).toEqual([
      ['title', 'tooSmall'],
    ])
    expect(kindsOf(storyWith({ title: { style: { ...style, fontSize: 11 } } }, { width: 300, height: 250 }))).toEqual(
      [],
    )

    // Text inside a logo group is treated as artwork, not readable copy
    const mark = {
      mark: {
        type: 'group',
        index: 'a2',
        name: 'Mark',
        role: 'logo',
        parentId: 'story',
        link: 'mark',
        props: { x: 60, y: 300, width: 100, height: 40 },
      },
      word: {
        ...title,
        name: 'Word',
        parentId: 'mark',
        link: 'word',
        props: {
          ...title.props,
          y: 300,
          width: 100,
          height: 40,
          text: 'Brand',
          style: { ...style, fontSize: 6, color: '#FFFFFFFF' },
        },
      },
    }
    expect(kindsOf(storyWith({ more: mark }))).toEqual([])
  })

  it('measures lowContrast against solids, photos, outlines, glows, and drop shadows', () => {
    const whiteText = { style: { ...style, color: '#FFFFFFFF' } }
    expect(kindsOf(storyWith({ title: whiteText }, { fills: [white] }))).toEqual([['title', 'lowContrast']])
    expect(kindsOf(storyWith({ title: whiteText }))).toEqual([['title', 'lowContrast']])
    const grey = (fontSize: number) => ({ style: { ...style, fontSize, color: '#777777FF' } })
    expect(kindsOf(storyWith({ title: grey(24) }, { fills: [white] }))).toEqual([])
    expect(kindsOf(storyWith({ title: grey(14) }, { fills: [white] }))).toEqual([['title', 'lowContrast']])

    const photo = behind('photo', { x: 0, y: 0, width: 360, height: 640 }, { type: 'image', assetId: 'halves' })
    expect(kindsOf(storyWith({ title: { ...whiteText, width: 140, x: 20 }, more: photo }))).toEqual([
      ['title', 'lowContrast'],
    ])
    expect(kindsOf(storyWith({ title: { ...whiteText, width: 140, x: 200 }, more: photo }))).toEqual([])

    // Outline, glow, and drop shadow behind white letters restore contrast
    expect(
      kindsOf(
        storyWith(
          {
            title: { style: { ...style, color: '#FFFFFFFF', outline: { width: 3, color: '#000000FF', under: true } } },
          },
          { fills: [white] },
        ),
      ),
    ).toEqual([])
    expect(
      kindsOf(
        storyWith(
          { title: { ...whiteText, effects: [{ type: 'glow', blur: 4, spread: 2, color: '#000000FF' }] } },
          { fills: [white] },
        ),
      ),
    ).toEqual([])
    expect(
      kindsOf(
        storyWith(
          {
            title: {
              ...whiteText,
              effects: [{ type: 'dropShadow', x: 1, y: 1, blur: 4, spread: 2, color: '#000000FF' }],
            },
          },
          { fills: [white] },
        ),
      ),
    ).toEqual([])
  })

  it('flags text/logo overlap once on the top layer and respects layerIds filter', () => {
    expect(kindsOf(storyWith({ more: second({ x: 64 }) }))).toEqual([['second', 'overlap']])
    expect(kindsOf(storyWith({ more: second({ x: 64 }) }), ['title'])).toEqual([['title', 'overlap']])
    expect(kindsOf(storyWith({ more: second({ x: 180 }) }))).toEqual([])
    expect(kindsOf(storyWith({ more: logo({ x: 60, y: 210 }) }))).toEqual([['logo', 'overlap']])
    expect(kindsOf(storyWith({ more: logo({ x: 60, y: 210 }, { bindings: { image: 'brand:logo' } }) }))).toEqual([
      ['logo', 'overlap'],
    ])
    expect(kindsOf(storyWith({ more: logo({ x: 60, y: 210 }, {}) }))).toEqual([])

    const both = storyWith({ square: { x: 400 }, title: { x: 330 } })
    expect(kindsOf(both, ['title'])).toEqual([['title', 'cutOff']])
    expect(kindsOf(both, [])).toEqual([])
  })
})

describe('runAgentBatchWithWarnings and whenWarned', () => {
  const open = () => openSession(plainStore(storyWith({ title: { style: { ...style, fontFamily: 'Nowhere Sans' } } })))
  const headline = {
    type: 'text',
    name: 'Headline',
    props: { x: 330, y: 10, width: 200, height: 60, boxMode: 'fixed', text: 'New', style },
  }

  it('scopes warnings to kept batch layers, awaits font loading with live design state, and skips rolled-back batches', async () => {
    const session = open()
    const run = runAgentBatchWithWarnings(
      ck,
      session,
      [
        { command: 'node.create', as: 'headline', input: { parentId: 'story', layer: headline } },
        { command: 'node.update', input: { ids: ['square'], patch: { x: 400 } } },
      ],
      fontsHere(),
    )
    const { warned, ...syncResult } = run
    const result = await whenWarned(run)
    expect(result).toEqual({ ...syncResult, ...(await warned) })
    const created = result.steps[0]?.ok ? (result.steps[0].result as string) : ''
    expect(result.warnings.map(({ layerId, kind }) => [layerId, kind])).toEqual([
      ['square', 'outsideFrame'],
      [created, 'cutOff'],
    ])
    session.undo()
    expect(session.design().nodes['square']?.props.x).toBe(20)

    // Awaits newly loaded fonts and evaluates touched layers in latest state without including concurrent stray edits
    const arriving = { family: 'Brand Serif', bytes: bytes.fonts[0]?.bytes ?? new Uint8Array() }
    let fonts = bytes
    const middle = {
      ...headline,
      props: { ...headline.props, x: 60, y: 300, style: { ...style, fontFamily: 'Brand Serif' } },
    }
    const stray = { type: 'graphic' as const, name: 'Stray', props: { ...square.props, x: 400 } }
    const asyncRun = runAgentBatchWithWarnings(
      ck,
      session,
      [{ command: 'node.create', input: { id: 'branded', parentId: 'story', layer: middle } }],
      {
        fontsLoaded: async () => {
          fonts = { ...bytes, fonts: [...bytes.fonts, arriving] }
          session.run('node.update', { ids: ['branded'], patch: { x: 330 } })
          session.run('node.create', { id: 'stray', parentId: 'story', layer: stray })
        },
        bytes: () => fonts,
      },
    )
    expect((await asyncRun.warned).warnings.map(({ layerId, kind }) => [layerId, kind])).toEqual([
      ['branded', 'cutOff'],
    ])

    // Rejected batch returns no warnings and rolls back
    const failed = await whenWarned(
      runAgentBatchWithWarnings(
        ck,
        open(),
        [
          { command: 'node.update', input: { ids: ['square'], patch: { x: 400 } } },
          { command: 'node.update', input: { ids: ['nowhere'], patch: { x: 0 } } },
        ],
        fontsHere(),
      ),
    )
    expect(failed).toMatchObject({ kept: false, warnings: [] })
  })

  it('checks descendants, backdrop contrast changes, moved-out siblings, frame resizes, and survives warning errors', async () => {
    // Rotating a parent checks its children
    const turnable = {
      box: {
        type: 'box',
        index: 'a2',
        name: 'Box',
        parentId: 'story',
        link: 'box',
        props: { x: 150, y: 300, width: 300, height: 300 },
      },
      caption: {
        ...title,
        name: 'Caption',
        parentId: 'box',
        link: 'caption',
        props: { ...title.props, x: 200, y: 300 },
      },
    }
    const rot = await whenWarned(
      runAgentBatchWithWarnings(
        ck,
        openSession(plainStore(storyWith({ more: turnable }))),
        [{ command: 'node.update', input: { ids: ['box'], patch: { rotation: 180 } } }],
        fontsHere(),
      ),
    )
    expect(rot.warnings.map(({ layerId, kind }) => [layerId, kind])).toEqual([['caption', 'cutOff']])

    // Changing/hiding a backdrop checks contrast of untouched text only (not its pre-existing missingFont)
    const contrast = await whenWarned(
      runAgentBatchWithWarnings(
        ck,
        openSession(
          plainStore(
            storyWith({
              title: { style: { ...style, fontFamily: 'Nowhere Sans' } },
              more: behind('band', band, white),
            }),
          ),
        ),
        [{ command: 'node.update', input: { ids: ['band'], patch: { fills: [black] } } }],
        fontsHere(),
      ),
    )
    expect(contrast.warnings.map(({ layerId, kind }) => [layerId, kind])).toEqual([['title', 'lowContrast']])

    // Moving a layer out of a box checks siblings left behind
    const holder = {
      holder: {
        type: 'box',
        index: 'a2',
        name: 'Holder',
        parentId: 'story',
        link: 'holder',
        props: { x: 0, y: 300, width: 360, height: 100 },
      },
      note: {
        ...title,
        name: 'Note',
        parentId: 'holder',
        link: 'note',
        props: { ...title.props, y: 300, style: { ...style, fontFamily: 'Nowhere Sans' } },
      },
      dot: { ...square, name: 'Dot', parentId: 'holder', link: 'dot', props: { ...square.props, y: 320 } },
    }
    const moved = await whenWarned(
      runAgentBatchWithWarnings(
        ck,
        openSession(plainStore(storyWith({ more: holder }))),
        [{ command: 'node.move', input: { id: 'dot', parentId: 'story' } }],
        fontsHere(),
      ),
    )
    expect(moved.warnings.map(({ layerId, kind }) => [layerId, kind])).toEqual([['note', 'missingFont']])

    // Frame resize checks all layers in the frame
    const resized = await whenWarned(
      runAgentBatchWithWarnings(
        ck,
        open(),
        [{ command: 'frame.update', input: { frameId: 'story', width: 60, height: 120 } }],
        fontsHere(),
      ),
    )
    expect(resized.warnings.map(({ layerId, kind }) => [layerId, kind])).toEqual([
      ['title', 'outsideFrame'],
      ['title', 'missingFont'],
    ])

    // Broken resource preserves kept batch and surfaces warningsError
    const broken = await whenWarned(
      runAgentBatchWithWarnings(
        ck,
        open(),
        [{ command: 'node.create', as: 'headline', input: { parentId: 'story', layer: headline } }],
        fontsHere({ ...bytes, images: { torn: new Uint8Array([1, 2, 3]) } }),
      ),
    )
    expect(broken).toMatchObject({
      kept: true,
      warnings: [],
      warningsError: 'CanvasKit can\'t decode the image for asset "torn"',
    })
  })
})
