import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { CanvasKit, SkPicture } from '@dazbee/canvaskit'

import { editorSurface } from './surface.ts'
import { design } from './test-design.ts'
import { editorView } from './view.ts'

/** One entry for each set of triangles the surface made. */
const verticesMade: string[] = []

/** A colour as CanvasKit gives it, its red, green, blue and opacity, that reads as the hex it was made from. */
function colourOf(hex: string) {
  const channel = (at: number) => Number.parseInt(hex.slice(at, at + 2), 16) / 255
  const parts = hex.startsWith('#') && hex.length === 7 ? [channel(1), channel(3), channel(5), 1] : [0, 0, 0, 1]
  return Object.assign(parts, { toString: () => hex })
}
/** A colour's red, green and blue as hex. */
const hexOf = (rgb: ArrayLike<number>) =>
  `#${[0, 1, 2]
    .map((i) =>
      Math.round((rgb[i] ?? 0) * 255)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`

/** A CanvasKit that logs what the surface makes, draws and frees, with a canvas that logs its calls. */
function fakeCanvasKit(log: string[]) {
  const drawn = {
    clear: () => log.push('clear'),
    save: () => log.push('save'),
    restore: () => log.push('restore'),
    scale: (x: number, y: number) => log.push(`scale ${x} ${y}`),
    translate: (x: number, y: number) => log.push(`translate ${x} ${y}`),
    drawRect: (rect: number[]) => log.push(`rect ${rect.join(' ')}`),
    drawRRect: (rrect: { rect: number[]; radius: number }, paint: { colour: string }) =>
      log.push(`outline ${rrect.rect.join(' ')} round ${rrect.radius} in ${paint.colour}`),
    drawPicture: (picture: { name: string }) => log.push(`picture ${picture.name}`),
    clipRect: (rect: number[], op: string) => log.push(`clip ${op} ${rect.join(' ')}`),
    saveLayer: () => log.push('save layer'),
    drawVertices: (vertices: { corners: number; colours: Float32Array }) =>
      log.push(`triangles with ${vertices.corners} corners in ${hexOf(vertices.colours)}`),
    drawCircle: (x: number, y: number, r: number, paint: { colour: string; width: number }) =>
      log.push(`circle ${x} ${y} round ${r} in ${paint.colour}${paint.width ? ` ${paint.width} wide` : ''}`),
  }
  const ck = {
    GetWebGLContext: () => 1,
    MakeWebGLContext: () => ({ delete: () => log.push('delete gl') }),
    MakeOnScreenGLSurface: (_gl: unknown, width: number, height: number) => {
      log.push(`surface ${width}×${height}`)
      return { getCanvas: () => drawn, flush: () => log.push('flush'), delete: () => log.push('delete surface') }
    },
    MakeVertices: (_mode: string, positions: number[], _texture: null, colours: Float32Array) => {
      verticesMade.push('made')
      return { corners: positions.length / 2, colours, delete: () => log.push('delete triangles') }
    },
    VertexMode: { Triangles: 'triangles' },
    BlendMode: { Dst: 'dst' },
    Paint: class {
      colour = ''
      width = 0
      setColor(colour: string) {
        this.colour = colour
      }
      setAntiAlias() {}
      setStyle() {}
      setStrokeWidth(width: number) {
        this.width = width
      }
      setAlphaf() {}
      setImageFilter() {
        log.push('image filter')
      }
      delete() {
        log.push('delete paint')
      }
    },
    WHITE: 'white',
    TRANSPARENT: 'clear',
    PaintStyle: { Stroke: 'stroke' },
    ClipOp: { Difference: 'out of' },
    ImageFilter: { MakeBlur: () => log.push('blur') },
    MaskFilter: { MakeBlur: () => log.push('blur') },
    TileMode: { Decal: 'decal' },
    ColorSpace: { SRGB: 'srgb' },
    Color: () => 'edge',
    XYWHRect: (x: number, y: number, w: number, h: number) => [x, y, w, h],
    RRectXY: (rect: number[], radius: number) => ({ rect, radius }),
    parseColorString: colourOf,
  }
  return ck as unknown as CanvasKit
}

/** The canvas on a stage of a size, 10 pixels from the page's corner. */
function fakeCanvas(width: number, height: number) {
  return {
    clientWidth: width,
    clientHeight: height,
    width: 300,
    height: 150,
    getBoundingClientRect: () => ({ left: 10, top: 10, x: 10, y: 10, width, height }),
  }
}

/** Animation frames waiting to run. */
let frames: Map<number, () => void>
let observed: string[]
beforeEach(() => {
  frames = new Map()
  observed = []
  let next = 0
  vi.stubGlobal('window', { devicePixelRatio: 2 })
  vi.stubGlobal('getComputedStyle', () => ({ getPropertyValue: () => '' }))
  vi.stubGlobal('requestAnimationFrame', (run: () => void) => {
    next += 1
    frames.set(next, run)
    return next
  })
  vi.stubGlobal('cancelAnimationFrame', (id: number) => frames.delete(id))
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {
        observed.push('observe')
      }
      disconnect() {
        observed.push('disconnect')
      }
    },
  )
})
afterEach(() => {
  vi.unstubAllGlobals()
})
/** Runs the animation frames waiting now. */
function runFrames() {
  const waiting = [...frames.values()]
  frames.clear()
  for (const run of waiting) run()
}

/** The surface of a 1000×800 stage over the view of the test design, logging what it draws and its draws. */
function harness() {
  const log: string[] = []
  const canvas = fakeCanvas(1000, 800) as unknown as HTMLCanvasElement
  const view = editorView({ session: { design: () => design, changes: () => 0 }, onZoom: () => {} })
  const surface = editorSurface({ ck: fakeCanvasKit(log), canvas, view, draw: () => log.push('draw') })
  return { view, surface, log, canvas }
}
const picture = (name: string) => ({ name }) as unknown as SkPicture

describe('editorSurface', () => {
  describe('onStage', () => {
    it('reads a client point as a point on the stage, from the corner of the canvas', () => {
      const { surface } = harness()
      expect(surface.onStage({ x: 110, y: 60 })).toEqual({ x: 100, y: 50 })
    })
  })

  describe('screenPoint', () => {
    it("finds where a frame's pixels are on screen, the shown page's first frame by default", () => {
      const { view, surface } = harness()
      view.setCamera({ x: 100, y: 50, zoom: 2 })
      expect(surface.screenPoint(5, 6, 'one-mpu')).toEqual({ x: 10 + 100 + (2560 + 5) * 2, y: 10 + 50 + 6 * 2 })
      expect(surface.screenPoint(0, 0)).toEqual({ x: 10 + 100, y: 10 + 50 })
    })

    it('throws for a frame not on the shown page', () => {
      const { surface } = harness()
      expect(() => surface.screenPoint(0, 0, 'gone')).toThrow('no frame "gone" on the shown page')
    })
  })

  describe('scheduled and redraw', () => {
    it('draws once at the next animation frame however often it is asked', () => {
      const { view, surface, log } = harness()
      expect(surface.scheduled()).toBe(false)
      view.redraw()
      view.redraw()
      expect(surface.scheduled()).toBe(true)
      runFrames()
      expect(surface.scheduled()).toBe(false)
      expect(log).toEqual(['draw'])
    })
  })

  describe('paint', () => {
    it('draws nothing before the stage has a surface', () => {
      const { surface } = harness()
      expect(surface.paint([], null, [], [])).toBe(false)
    })

    it('draws the pictures it is handed at the camera, each on its page over a checkerboard inside a 1 px edge, and shows them', () => {
      vi.stubGlobal('getComputedStyle', () => ({ getPropertyValue: () => '' }))
      const { view, surface, log } = harness()
      surface.resize()
      view.setCamera({ x: 0, y: 0, zoom: 0.5 })
      log.length = 0
      const painted = surface.paint(
        view
          .findInView()
          .slice(0, 1)
          .map((frame) => ({ frame, picture: picture(frame.id) })),
        null,
        [],
        [],
      )
      expect(painted).toBe(true)
      expect(log).toEqual([
        'clear',
        'save',
        'scale 2 2',
        'rect -1 -1 542 542',
        'save',
        'translate 0 0',
        'rect 0 0 540 540',
        'restore',
        'translate 0 0',
        'scale 0.5 0.5',
        'save',
        'translate 0 0',
        'picture one-sq',
        'restore',
        'restore',
        'flush',
      ])
    })
  })

  describe('paint with outlines', () => {
    it("draws the sections' outlines first, round, in soft grey or the stage's accent while lit, so every frame covers them", () => {
      // The page's CSS names no accent here: the outline takes the accent's own colour.
      vi.stubGlobal('getComputedStyle', () => ({ getPropertyValue: () => '' }))
      const { view, surface, log } = harness()
      surface.resize()
      view.setCamera({ x: 0, y: 0, zoom: 0.5 })
      log.length = 0
      surface.paint(
        view
          .findInView()
          .slice(0, 1)
          .map((frame) => ({ frame, picture: picture(frame.id) })),
        null,
        [
          { box: { x: -24, y: -84, width: 588, height: 648 }, scale: 1, lit: false },
          { box: { x: 600, y: -84, width: 100, height: 100 }, scale: 1, lit: true },
        ],
        [],
      )
      expect(log.slice(0, 6)).toEqual([
        'clear',
        'save',
        'scale 2 2',
        'outline -24 -84 588 648 round 22 in #c4b9cd',
        'outline 600 -84 100 100 round 22 in #2f5be0',
        'rect -1 -1 542 542',
      ])
    })
  })

  describe('paint with connectors', () => {
    it('draws them after the outlines and before the frames, as triangles from the camera’s corner: at rest in the soft grey with no dot, picked in the accent with a filled dot at its start', () => {
      vi.stubGlobal('getComputedStyle', () => ({
        getPropertyValue: (name: string) => (name === '--canvas' ? '#100d14' : ''),
      }))
      const { view, surface, log } = harness()
      surface.resize()
      view.setCamera({ x: 0, y: 0, zoom: 0.5 })
      log.length = 0
      const curve = { from: { x: 10, y: 50 }, c1: { x: 60, y: 50 }, c2: { x: 60, y: 90 }, to: { x: 110, y: 90 } }
      surface.paint(
        view
          .findInView()
          .slice(0, 1)
          .map((frame) => ({ frame, picture: picture(frame.id) })),
        null,
        [{ box: { x: -24, y: -84, width: 588, height: 648 }, scale: 1, lit: false }],
        [
          { curve, picked: false },
          { curve: { ...curve, from: { x: 10, y: 150 }, to: { x: 110, y: 150 } }, picked: true },
        ],
      )
      expect(log.slice(3, 9)).toEqual([
        'outline -24 -84 588 648 round 22 in #c4b9cd',
        'save',
        'translate 0 0',
        expect.stringMatching(/^triangles with \d+ corners in #b8aec2$/),
        expect.stringMatching(/^triangles with \d+ corners in #2f5be0$/),
        'circle 10 150 round 5 in #2f5be0',
      ])
      expect(log.slice(9, 13)).toEqual(['restore', 'rect -1 -1 542 542', 'save', 'translate 0 0'])
    })

    it('leaves out a connector far off the stage, but builds those just past it, ready for a pan', () => {
      vi.stubGlobal('getComputedStyle', () => ({ getPropertyValue: () => '' }))
      const { view, surface, log } = harness()
      surface.resize()
      view.setCamera({ x: 0, y: 0, zoom: 0.5 })
      const line = (x: number) => ({
        from: { x, y: 50 },
        c1: { x: x + 40, y: 50 },
        c2: { x: x + 60, y: 50 },
        to: { x: x + 100, y: 50 },
      })
      const corners = (connectors: { x: number }[]) => {
        log.length = 0
        surface.paint(
          [],
          null,
          [],
          connectors.map(({ x }) => ({ curve: line(x), picked: false })),
        )
        return Number(/with (\d+) corners/.exec(log.find((l) => l.startsWith('triangles')) ?? '')?.[1] ?? 0)
      }
      const one = corners([{ x: 10 }])
      // Just past the stage's right edge (1000 wide), and four stages away.
      expect(corners([{ x: 10 }, { x: 1200 }])).toBe(one * 2)
      expect(corners([{ x: 10 }, { x: 4000 }])).toBe(one)
    })
  })

  describe('the connectors’ triangles and colours', () => {
    const curve = { from: { x: 10, y: 50 }, c1: { x: 60, y: 50 }, c2: { x: 60, y: 90 }, to: { x: 110, y: 90 } }
    const at = (dx: number) => ({
      from: { x: curve.from.x + dx, y: 50 },
      c1: { x: curve.c1.x + dx, y: 50 },
      c2: { x: curve.c2.x + dx, y: 90 },
      to: { x: curve.to.x + dx, y: 90 },
    })

    it('are built once and moved while the camera pans, and built again once the zoom or the pick changes', () => {
      vi.stubGlobal('getComputedStyle', () => ({ getPropertyValue: () => '' }))
      const { view, surface, log } = harness()
      surface.resize()
      view.setCamera({ x: 0, y: 0, zoom: 0.5 })
      const built = () => verticesMade.length
      verticesMade.length = 0
      surface.paint([], null, [], [{ curve, picked: false }])
      const first = built()
      // Panned 40 to the right: the curve is drawn 40 further on, from the same triangles.
      view.setCamera({ x: 40, y: 0, zoom: 0.5 })
      log.length = 0
      surface.paint([], null, [], [{ curve: at(40), picked: false }])
      expect(built()).toBe(first)
      expect(log).toContain('translate 40 0')
      surface.paint([], null, [], [{ curve: at(40), picked: true }])
      expect(built()).toBeGreaterThan(first)
      expect(log).toContain('delete triangles')
      const picked = built()
      view.setCamera({ x: 40, y: 0, zoom: 1 })
      surface.paint([], null, [], [{ curve: at(40), picked: true }])
      expect(built()).toBeGreaterThan(picked)
    })

    it('read the theme’s colours from the page’s CSS once per theme, not on every paint', () => {
      const read: string[] = []
      vi.stubGlobal('getComputedStyle', () => ({
        getPropertyValue: (name: string) => {
          read.push(name)
          return name === '--stage-connector' ? '#b8aec2' : ''
        },
      }))
      const root = { dataset: { theme: 'light' } }
      const { view, surface, canvas } = harness()
      Object.assign(canvas, { ownerDocument: { documentElement: root } })
      surface.resize()
      view.setCamera({ x: 0, y: 0, zoom: 0.5 })
      surface.paint([], null, [], [{ curve, picked: false }])
      surface.paint([], null, [], [{ curve: at(5), picked: false }])
      expect(read.filter((name) => name === '--stage-connector')).toEqual(['--stage-connector'])
      root.dataset.theme = 'dark'
      surface.paint([], null, [], [{ curve, picked: false }])
      expect(read.filter((name) => name === '--stage-connector')).toHaveLength(2)
    })
  })

  describe('a resting connector’s colour', () => {
    it('is the theme’s, as the page’s CSS names it', () => {
      vi.stubGlobal('getComputedStyle', () => ({
        getPropertyValue: (name: string) => (name === '--stage-connector' ? '#6a5e78' : ''),
      }))
      const { surface, log } = harness()
      surface.resize()
      log.length = 0
      const curve = { from: { x: 10, y: 50 }, c1: { x: 60, y: 50 }, c2: { x: 60, y: 90 }, to: { x: 110, y: 90 } }
      surface.paint([], null, [], [{ curve, picked: false }])
      expect(log.filter((line) => line.startsWith('triangles'))).toEqual([
        expect.stringMatching(/^triangles with \d+ corners in #6a5e78$/),
      ])
    })
  })

  describe('the frames on the stage', () => {
    it('are stage-pixel checkerboard boxes with no shadow or blur under them, at any zoom, wherever the camera is', () => {
      const drawnAt = (camera: { x: number; y: number; zoom: number }) => {
        const { view, surface, log } = harness()
        surface.resize()
        view.setCamera(camera)
        const frames = view.findInView()
        const made = [...log]
        log.length = 0
        surface.paint(
          frames.map((frame) => ({ frame, picture: picture(frame.id) })),
          null,
          [],
          [],
        )
        return { frames, made, log }
      }
      for (const camera of [
        { x: 0, y: 0, zoom: 0.15 },
        { x: 40, y: 30, zoom: 2 },
      ]) {
        const { frames, made, log } = drawnAt(camera)
        expect(frames.length).toBeGreaterThan(0)
        // Two stage-pixel rects per frame: its 1 px edge round it, then its checkerboard backing, and nothing blurred.
        const { x, y, zoom } = camera
        expect(log.filter((line) => line.startsWith('rect '))).toEqual(
          frames.flatMap((f) => [
            `rect ${f.x * zoom + x - 1} ${f.y * zoom + y - 1} ${f.width * zoom + 2} ${f.height * zoom + 2}`,
            `rect 0 0 ${f.width * zoom} ${f.height * zoom}`,
          ]),
        )
        for (const line of ['blur', 'image filter']) {
          expect(made).not.toContain(line)
          expect(log).not.toContain(line)
        }
      }
    })
  })

  describe('paint with a ghost', () => {
    it('draws the ghost after the frames, faintly and only past the edge of its frame', () => {
      const { view, surface, log } = harness()
      surface.resize()
      view.setCamera({ x: 0, y: 0, zoom: 0.5 })
      const story = view.frameOf('one-story')
      log.length = 0
      surface.paint(
        view.findInView().map((frame) => ({ frame, picture: picture(frame.id) })),
        story ? { frame: story, picture: picture('ghost') } : null,
        [],
        [],
      )
      expect(log.slice(-9)).toEqual([
        'save',
        'clip out of 1280 0 1080 1920',
        'save layer',
        'translate 1280 0',
        'picture ghost',
        'restore',
        'restore',
        'restore',
        'flush',
      ])
    })
  })

  describe('showArea', () => {
    it('pans a part of the canvas that lies under a panel, at their places on the page, clear of it', () => {
      const { view, surface } = harness()
      surface.resize()
      view.setCamera({ x: 400, y: 100, zoom: 1 })
      const before = view.camera()
      const area = { x: 0, y: 0, width: 400, height: 300 }
      surface.showArea(area, { x: 610, y: 610, width: 300, height: 150 })
      expect(view.camera()).toBe(before)
      surface.showArea(area, { x: 610, y: 110, width: 300, height: 400 })
      expect(view.camera().x + area.width).toBeLessThanOrEqual(600)
    })
  })

  describe('resize', () => {
    it("matches the canvas's backing store to the screen's pixels, making the surface again only when they change", () => {
      const { view, surface, log, canvas } = harness()
      expect(observed).toEqual(['observe'])
      surface.resize()
      expect(canvas).toMatchObject({ width: 2000, height: 1600 })
      expect(view.viewport()).toEqual({ width: 1000, height: 800 })
      surface.resize()
      expect(log).toEqual(['surface 2000×1600'])
      expect(surface.scheduled()).toBe(true)
    })
  })

  describe('destroy', () => {
    it('stops watching the stage and the next frame, and frees what it made', () => {
      const { surface, log } = harness()
      surface.resize()
      surface.destroy()
      runFrames()
      expect(observed).toEqual(['observe', 'disconnect'])
      expect(log).toEqual([
        'surface 2000×1600',
        'delete surface',
        'delete paint',
        'delete paint',
        'delete paint',
        'delete paint',
        'delete paint',
        'delete paint',
        'delete gl',
      ])
    })

    it('stops listening to the view: a redraw asked for after it waits for no animation frame and draws nothing', () => {
      const { view, surface, log } = harness()
      surface.destroy()
      log.length = 0
      view.redraw()
      expect(frames.size).toBe(0)
      expect(surface.scheduled()).toBe(false)
      runFrames()
      expect(log).toEqual([])
    })
  })
})
