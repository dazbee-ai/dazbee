import { describe, expect, it } from 'vitest'

import { intersects } from '@dazbee/doc'
import { type Design, FRAME_GAP, type Rect } from '@dazbee/schema'

import {
  type Camera,
  fit,
  framesInView,
  NO_INSETS,
  reveal,
  revealWhole,
  toScreen,
  toWorld,
  visibleRect,
  ZOOM_STEPS,
  zoomAt,
  zoomStep,
} from './camera.ts'
import { type ConnectorCurve, connectorCurve, connectorsShown, END_GAP, frameEndBox, nearCurve } from './connectors.ts'
import { type Frame, LABEL_ROOM, pageFrames } from './frames.ts'
import { outlineAround, sectionHit, sectionsOn } from './sections.ts'
import { design } from './test-design.ts'
import { testMotion } from './test-motion.ts'
import { editorView, type ViewDeps } from './view.ts'

describe('camera', () => {
  const page = pageFrames(design, 'one')
  const bounds = page.bounds as Rect
  const frames = page.frames

  describe('zoomAt', () => {
    it('keeps the world point under the cursor fixed while zooming', () => {
      const camera = { x: 40, y: -12, zoom: 0.3 }
      const at = { x: 517, y: 233 }
      const before = toWorld(camera, at)
      for (const zoom of [0.05, 1, 7.5]) {
        const after = toWorld(zoomAt(camera, at, zoom), at)
        expect(after.x).toBeCloseTo(before.x, 9)
        expect(after.y).toBeCloseTo(before.y, 9)
      }
    })
  })

  describe('zoomStep', () => {
    it('goes from each step to the one above and the one below, and nowhere past the first and the last', () => {
      expect(ZOOM_STEPS).toEqual([1, 2, 3, 6, 13, 25, 50, 100, 200, 400, 800, 1600, 3200, 6400])
      const zooms = ZOOM_STEPS.map((percent) => percent / 100)
      expect(zooms.map((zoom) => zoomStep(zoom, 'in'))).toEqual([...zooms.slice(1), null])
      expect(zooms.map((zoom) => zoomStep(zoom, 'out'))).toEqual([null, ...zooms.slice(0, -1)])
    })
  })

  describe('fit', () => {
    it('fits a rect inside the viewport, centred, and sees what it fits', () => {
      const viewport = { width: 1280, height: 800 }
      const camera = fit(bounds, viewport, 48)
      const topLeft = toScreen(camera, bounds)
      const bottomRight = toScreen(camera, { x: bounds.width, y: bounds.height })
      expect(topLeft.x).toBeGreaterThanOrEqual(48 - 1e-9)
      expect(topLeft.y).toBeGreaterThanOrEqual(48 - 1e-9)
      expect(bottomRight.x).toBeLessThanOrEqual(1280 - 48 + 1e-9)
      expect(bottomRight.y).toBeLessThanOrEqual(800 - 48 + 1e-9)
      expect((topLeft.x + bottomRight.x) / 2).toBeCloseTo(640)
      for (const frame of frames) expect(intersects(frame, visibleRect(camera, viewport))).toBe(true)
    })

    it('fits between the floating chrome, centred in the clear part of the stage', () => {
      const viewport = { width: 1440, height: 850 }
      const insets = { top: 0, right: 320, bottom: 72, left: 76 }
      const camera = fit(bounds, viewport, 48, insets)
      const topLeft = toScreen(camera, bounds)
      const bottomRight = toScreen(camera, { x: bounds.x + bounds.width, y: bounds.y + bounds.height })
      expect(topLeft.x).toBeGreaterThanOrEqual(76 + 48 - 1e-9)
      expect(bottomRight.x).toBeLessThanOrEqual(1440 - 320 - 48 + 1e-9)
      expect(bottomRight.y).toBeLessThanOrEqual(850 - 72 - 48 + 1e-9)
      // Centred between the capsule and the cards, not on the whole stage.
      expect((topLeft.x + bottomRight.x) / 2).toBeCloseTo(76 + (1440 - 76 - 320) / 2)
      expect(fit(bounds, viewport, 48, { top: 0, right: 0, bottom: 0, left: 0 })).toEqual(fit(bounds, viewport, 48))
    })
  })

  describe('reveal', () => {
    const viewport = { width: 1000, height: 800 }
    const insets = { top: 60, right: 300, bottom: 0, left: 0 }
    const camera = { x: 100, y: 100, zoom: 0.5 }

    it('pans, at the same zoom, to centre a rect that runs off the clear part of the stage, with its label over it', () => {
      const next = reveal(camera, { x: 1280, y: 0, width: 1080, height: 1080 }, viewport, insets)
      expect(next.zoom).toBe(0.5)
      const topLeft = toScreen(next, { x: 1280, y: 0 })
      const bottomRight = toScreen(next, { x: 2360, y: 1080 })
      expect((topLeft.x + bottomRight.x) / 2).toBeCloseTo(350)
      // The label's 24 px row and the rect are centred together between the top inset and the bottom.
      expect((topLeft.y - 24 + bottomRight.y) / 2).toBeCloseTo(430)
    })
  })

  describe('revealWhole', () => {
    const viewport = { width: 1000, height: 800 }
    const insets = { top: 60, right: 300, bottom: 0, left: 0 }

    it('pans the least that brings a rect and its label 16 px in from the edges they are past, never centring them', () => {
      // At 50% the rect is 1000 to 1200 across and 0 to 200 down: past the panel's edge at 700, and
      // over the top, whose label row needs 60 + 24.
      const camera = { x: 0, y: 0, zoom: 0.5 }
      const offRight = { x: 2000, y: 0, width: 400, height: 400 }
      expect(revealWhole(camera, offRight, viewport, insets)).toEqual({ x: 684 - 1200, y: 100, zoom: 0.5 })
      // Along an axis that shows it already, the camera stays.
      const below = { x: 200, y: 2000, width: 400, height: 400 }
      expect(revealWhole(camera, below, viewport, insets)).toEqual({ x: 0, y: 784 - 1200, zoom: 0.5 })
    })
  })

  describe('framesInView', () => {
    it('draws the frames the viewport shows any part of, and only those', () => {
      const viewport = { width: 1000, height: 600 }
      // At 100%, from one-story's top start corner: a 1000 × 600 part of it only.
      const story = frames.find((f) => f.id === 'one-story') ?? { x: 0, y: 0 }
      expect(framesInView(frames, { x: -story.x, y: -story.y, zoom: 1 }, viewport).map((f) => f.id)).toEqual([
        'one-story',
      ])
      // Moved the gap and one pixel toward the start, one-sq's last column of pixels shows too.
      expect(
        framesInView(frames, { x: -story.x + FRAME_GAP + 1, y: -story.y, zoom: 1 }, viewport).map((f) => f.id),
      ).toEqual(['one-sq', 'one-story'])
      expect(framesInView(frames, fit(bounds, viewport), viewport)).toHaveLength(3)
    })
  })
})

describe('view', () => {
  const STAGE = { width: 1000, height: 800, dpr: 2 }

  /** The view over the test design, logging its zooms and each redraw it asks for. */
  function harness(start: Design = design) {
    let now = start
    const log: string[] = []
    const deps: ViewDeps = {
      session: { design: () => now, changes: () => 0 },
      onZoom: (zoom) => log.push(`zoom ${zoom}`),
    }
    const view = editorView(deps)
    const asked: string[] = []
    view.onRedraw(() => asked.push('redraw'))
    const change = (next: Design) => {
      now = next
    }
    return { view, log, asked, change }
  }
  /**
   * The view on a 1000 × 800 stage at 100%, its glides stepped by hand, with the system's reduced
   * motion on or off. While `drawing.on`, a redraw it asks for runs at the next animation frame, as
   * the surface runs the redraw pass, finding the frames in view.
   */
  function glideHarness(reduced = false) {
    const clock = testMotion(reduced)
    const view = editorView({
      session: { design: () => design, changes: () => 0 },
      onZoom: () => {},
      motion: clock.motion,
    })
    view.setViewport({ width: 1000, height: 800, dpr: 1 })
    view.setCamera({ x: 0, y: 0, zoom: 1 })
    const asked: string[] = []
    const drawing = { on: true, pending: false }
    view.onRedraw(() => {
      asked.push('redraw')
      if (!drawing.on || drawing.pending) return
      drawing.pending = true
      clock.drawNext(() => {
        drawing.pending = false
        view.findInView()
      })
    })
    return { view, clock, asked, drawing }
  }
  /** The test design without page `one` and its frames. */
  const withoutPageOne: Design = {
    ...design,
    pages: { two: design.pages.two as Design['pages'][string] },
    frames: Object.fromEntries(Object.entries(design.frames).filter(([, f]) => f.pageId !== 'one')),
  }

  describe('editorView', () => {
    describe('design, frames, frameOf and page', () => {
      it('reads the design and shows the first page, its frames where they are stored', () => {
        const { view } = harness()
        expect(view.design()).toBe(design)
        expect(view.page()).toBe('one')
        expect(view.frames()).toEqual(pageFrames(design, 'one').frames)
        expect(view.frameOf('one-mpu')).toMatchObject({ pageId: 'one', name: 'MPU', x: 2560, y: 0 })
      })
    })

    describe('update', () => {
      it('shows the first page again when the shown page is gone', () => {
        const { view, change } = harness()
        view.showPage('two')
        change({ ...design, pages: { one: design.pages.one as Design['pages'][string] } })
        view.update()
        expect(view.page()).toBe('one')
        expect(view.frames().map((f) => f.id)).toEqual(['one-sq', 'one-story', 'one-mpu'])
        change(withoutPageOne)
        view.update()
        expect(view.page()).toBe('two')
      })
    })

    describe('setCamera, zoomTo, zoomIn and zoomOut', () => {
      it('zooms in and out through the zoom steps about the middle of the stage, or to a zoom about a point on it', () => {
        const { view } = harness()
        view.setViewport(STAGE)
        view.setCamera({ x: 0, y: 0, zoom: 0.8 })
        /** The world point under the middle of the stage. */
        const middle = () => toWorld(view.camera(), { x: 500, y: 400 })
        const was = middle()
        for (const [zoom, step] of [
          [1, view.zoomIn],
          [2, view.zoomIn],
          [1, view.zoomOut],
          [0.5, view.zoomOut],
        ] as const) {
          step()
          expect(view.camera().zoom).toBe(zoom)
          expect(middle().x).toBeCloseTo(was.x, 9)
          expect(middle().y).toBeCloseTo(was.y, 9)
        }
        const corner = toWorld(view.camera(), { x: 0, y: 0 })
        view.zoomTo(4, { x: 0, y: 0 })
        expect(view.camera().zoom).toBe(4)
        expect(toWorld(view.camera(), { x: 0, y: 0 }).x).toBeCloseTo(corner.x, 9)
        expect(toWorld(view.camera(), { x: 0, y: 0 }).y).toBeCloseTo(corner.y, 9)
      })
    })

    describe('fitAll and fitArea', () => {
      it("fits the shown page's frames, clear of the insets", () => {
        const { view } = harness()
        view.setViewport(STAGE)
        const insets = { top: 40, right: 0, bottom: 72, left: 0 }
        view.setInsets(insets)
        view.fitAll()
        const viewport = { width: 1000, height: 800 }
        expect(view.camera()).toEqual(fit(pageFrames(design, 'one').bounds as Rect, viewport, undefined, insets))
        view.showPage('two')
        expect(view.camera()).toEqual(fit(pageFrames(design, 'two').bounds as Rect, viewport, undefined, insets))
      })
    })

    describe('showWhole', () => {
      /** A 400 × 300 frame far right of the stage at 100%. */
      const FAR = { x: 3000, y: 100, width: 400, height: 300 }
      const START = { x: 0, y: 0, zoom: 1 }
      const END = revealWhole(START, FAR, { width: 1000, height: 800 }, NO_INSETS)

      it('glides, eased out over about 300 ms, to the least pan that shows a part off the stage, each step nearer with no overshoot', () => {
        const { view, clock, asked } = glideHarness()
        view.showWhole(FAR)
        expect(view.camera()).toEqual(START)
        const xs = [view.camera().x]
        for (let at = 1000; at <= 1320; at += 16) {
          clock.tick(at)
          xs.push(view.camera().x)
        }
        expect(view.camera()).toEqual(END)
        expect(clock.waiting()).toBe(0)
        for (let i = 1; i < xs.length; i++) {
          expect(xs[i]).toBeLessThanOrEqual(xs[i - 1] as number)
          expect(xs[i]).toBeGreaterThanOrEqual(END.x)
        }
        // Eased out: the first half of the time covers more than half the way.
        expect(xs[10] as number).toBeLessThan(END.x / 2)
        expect(new Set(xs).size).toBeGreaterThan(10)
        expect(asked.length).toBe(new Set(xs).size - 1)
      })

      it('cancels its next step when destroyed', () => {
        const { view, clock } = glideHarness()
        view.showWhole(FAR)
        view.destroy()
        expect(clock.waiting()).toBe(0)
      })
    })
  })
})

describe('sections', () => {
  const sectioned: Design = {
    ...design,
    sections: {
      sale: { pageId: 'one', title: 'Sale', order: 'a0' },
      later: { pageId: 'one', title: 'Later', order: 'a1' },
      gone: { pageId: 'one', title: 'Gone', order: 'a2' },
    },
    frames: {
      ...design.frames,
      'one-sq': { ...(design.frames['one-sq'] as Design['frames'][string]), sectionId: 'sale' },
      'one-story': { ...(design.frames['one-story'] as Design['frames'][string]), sectionId: 'sale' },
      'one-mpu': { ...(design.frames['one-mpu'] as Design['frames'][string]), sectionId: 'later' },
    },
  }
  const { frames } = pageFrames(sectioned, 'one')
  /** Half size, the page's origin 100 px right and 200 px down. */
  const CAMERA: Camera = { x: 100, y: 200, zoom: 0.5 }
  const frame = (id: string) => frames.find((f) => f.id === id) as Frame

  describe('sectionsOn', () => {
    it("lists the page's drawn sections by order, each with its frames as the canvas shows them", () => {
      expect(
        sectionsOn(sectioned, frames).map(({ id, title, frames: held }) => [id, title, held.map((f) => f.id)]),
      ).toEqual([
        ['sale', 'Sale', ['one-sq', 'one-story']],
        ['later', 'Later', ['one-mpu']],
      ])
    })
  })

  describe('outlineAround', () => {
    it('fits round the frames and their labels on screen, padded 24 px, with 36 px more at the top for the title', () => {
      // The square and the story span 0..2360 by 0..1920 on the page: 100..1280 by 200..1160 on screen,
      // their labels 24 px above.
      expect(outlineAround([frame('one-sq'), frame('one-story')], CAMERA)).toEqual({
        x: 100 - 24,
        y: 200 - 24 - 24 - 36,
        width: 1180 + 48,
        height: 960 + 24 + 48 + 36,
      })
    })
  })

  describe('sectionHit', () => {
    const box = { x: 0, y: 0, width: 400, height: 300 }

    it('finds the outline line within 6 px either side of it, along its sides', () => {
      expect(sectionHit(box, { x: 200, y: 0 })).toBe('line')
      expect(sectionHit(box, { x: 200, y: -6 })).toBe('line')
      expect(sectionHit(box, { x: 405, y: 150 })).toBe('line')
      expect(sectionHit(box, { x: 200, y: 294 })).toBe('line')
    })
  })
})

describe('connectors', () => {
  function pointAlong({ from, c1, c2, to }: ConnectorCurve, t: number) {
    const u = 1 - t
    const [a, b, c, d] = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t]
    return { x: a * from.x + b * c1.x + c * c2.x + d * to.x, y: a * from.y + b * c1.y + c * c2.y + d * to.y }
  }

  /** Two 100 square frames side by side on page p1, a third on page p2, and connectors between them. */
  const FRAMES = [
    { id: 'a', pageId: 'p1', name: 'A', x: 0, y: 0, width: 100, height: 100 },
    { id: 'b', pageId: 'p1', name: 'B', x: 300, y: 0, width: 100, height: 100 },
  ]
  const AT_ONE = { x: 0, y: 0, zoom: 1 }
  const design = (connectors: Record<string, { from: string; to: string }>) =>
    ({
      frames: {
        a: { ...FRAMES[0], order: 'a0' },
        b: { ...FRAMES[1], order: 'a1' },
        c: { pageId: 'p2', name: 'C', x: 0, y: 0, width: 100, height: 100, order: 'a2' },
      },
      sections: { s: { pageId: 'p1', title: 'S', order: 'a0' } },
      connectors: Object.fromEntries(
        Object.entries(connectors).map(([id, ends], i) => [id, { pageId: 'p1', order: `a${i}`, ...ends }]),
      ),
    }) as unknown as Design

  describe('connectorsShown', () => {
    it('gives the shown page’s connectors with both ends drawn, by order, each curved between its ends’ boxes', () => {
      const shown = connectorsShown(
        design({ ab: { from: 'a', to: 'b' }, gone: { from: 'a', to: 'x' } }),
        FRAMES,
        [],
        AT_ONE,
      )
      expect(shown.map((c) => c.id)).toEqual(['ab'])
      expect(shown[0]?.curve.from).toEqual({ x: 100 + END_GAP, y: (100 - LABEL_ROOM) / 2 })
    })

    it('takes a section’s end from its outline as drawn', () => {
      const outline = { id: 's', title: 'S', box: { x: 0, y: 400, width: 100, height: 100 }, scale: 1 }
      const withSection = {
        ...design({ as: { from: 'a', to: 's' } }),
        frames: { ...design({}).frames, b: { ...FRAMES[1], order: 'a1', sectionId: 's' } },
      } as unknown as Design
      const [shown] = connectorsShown(withSection, FRAMES, [outline], AT_ONE)
      expect(shown?.curve.to).toEqual({ x: 50, y: 400 - END_GAP })
    })
  })

  describe('connectorCurve', () => {
    const box = (x: number, y: number) => ({ x, y, width: 100, height: 100 })

    it('runs horizontally between the facing sides of ends side by side, either way', () => {
      expect(connectorCurve(box(0, 0), box(300, 40))).toEqual({
        from: { x: 106, y: 50 },
        c1: { x: 200, y: 50 },
        c2: { x: 200, y: 90 },
        to: { x: 294, y: 90 },
      })
      const back = connectorCurve(box(300, 40), box(0, 0))
      expect([back.from, back.to]).toEqual([
        { x: 294, y: 90 },
        { x: 106, y: 50 },
      ])
    })

    it('goes round the outside, from and to the same side of both, when the ends overlap both ways', () => {
      // A frame beside a section, at its height, a little inside its outline: facing sides would send the
      // curve back through both.
      const frame = { x: 480, y: 100, width: 320, height: 200 }
      const section = { x: 0, y: 0, width: 500, height: 400 }
      expect(connectorCurve(frame, section)).toEqual({
        from: { x: 640, y: 306 },
        c1: { x: 640, y: 486 },
        c2: { x: 250, y: 486 },
        to: { x: 250, y: 406 },
      })
    })

    it('never cuts through a frame or the section it joins, at any zoom', () => {
      // A frame just right of the section's bottom-right corner, at its height; the outline's padding
      // and the frame's label row are screen pixels, so how the two boxes meet changes with the zoom.
      const inside = { pageId: 'p', name: 'In', x: 0, y: 0, width: 1080, height: 1080 }
      const beside = { pageId: 'p', name: 'Beside', x: 1200, y: 1000, width: 1080, height: 1080 }
      for (const zoom of [0.13, 0.15, 0.24, 0.27, 0.43, 1, 2.61]) {
        const camera = { x: 0, y: 0, zoom }
        const section = outlineAround([{ ...inside, id: 'in' }], camera)
        if (!section) throw new Error('no outline')
        const frame = frameEndBox({ ...beside, id: 'beside' }, camera)
        for (const curve of [connectorCurve(frame, section), connectorCurve(section, frame)]) {
          for (let i = 0; i <= 200; i++) {
            const p = pointAlong(curve, i / 200)
            const within = (b: typeof frame) =>
              p.x > b.x + 0.5 && p.x < b.x + b.width - 0.5 && p.y > b.y + 0.5 && p.y < b.y + b.height - 0.5
            expect([zoom, within(frame), within(section)]).toEqual([zoom, false, false])
          }
        }
      }
    })
  })

  describe('nearCurve', () => {
    const curve = connectorCurve({ x: 0, y: 0, width: 100, height: 100 }, { x: 300, y: 200, width: 100, height: 100 })

    it('takes a point within 6 screen pixels of the curve, and not one further off', () => {
      expect(nearCurve(curve, { x: 106, y: 55 })).toBe(true)
      expect(nearCurve(curve, { x: 106, y: 57 })).toBe(false)
      // Across the curve's middle, (200, 150), where it runs steeply down.
      expect(nearCurve(curve, { x: 203.6, y: 148.3 })).toBe(true)
      expect(nearCurve(curve, { x: 207.2, y: 146.6 })).toBe(false)
    })
  })
})
