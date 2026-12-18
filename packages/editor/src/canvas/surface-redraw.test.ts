import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { CanvasKit, SkPicture } from '@dazbee/canvaskit'
import type { Session } from '@dazbee/doc'
import { makeResources, type Resources } from '@dazbee/renderer'
import { loadCanvasKit } from '@dazbee/renderer/node'
import { parseDesign } from '@dazbee/schema'

import type { DrawInfo, NoticeDetail } from '../core-interface.ts'
import type { Gesture } from '../gestures/pointer.ts'
import { editorLeftOut } from '../layers-left-out.ts'
import type { EditorResources } from '../resources.ts'
import type { Frame } from './frames.ts'
import { editorRedraw, type Paint, type RedrawDeps } from './redraw.ts'
import { frameScenes } from './scenes.ts'
import { editorSurface } from './surface.ts'
import { design } from './test-design.ts'
import { editorView } from './view.ts'

describe('surface', () => {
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
    })
  })
})

describe('redraw', () => {
  const SQUARE: Frame = { id: 'one-sq', pageId: 'one', name: 'Sale', x: 0, y: 0, width: 1080, height: 1080 }
  const STORY: Frame = { id: 'one-story', pageId: 'one', name: 'Story', x: 1280, y: 0, width: 1080, height: 1920 }
  /** What the screen draws with, by identity. */
  const SCREEN = {} as Resources
  const picture = (name: string) => ({ name }) as unknown as SkPicture

  /** The scenes that log what they are asked and give pictures by name, and the resources they are asked with. */
  function loggedScenes(log: string[], outlinePaths: () => number): Pick<RedrawDeps, 'scenes' | 'resources'> {
    return {
      resources: {
        screen: (current, frameIds) => {
          // The screen is asked for the images of the shown frames only.
          const shownFrames = frameIds?.join() === [SQUARE, STORY].map((f) => f.id).join()
          log.push(
            `${current === design ? 'screen' : 'screen of another design'}${shownFrames ? '' : ' of other frames'}`,
          )
          return SCREEN
        },
        show: (uses, pixelsPerUnit) => log.push(`show ${uses.size} images at ${pixelsPerUnit}`),
      },
      scenes: {
        shownScene: (frame) => ({ frameId: frame.id, width: frame.width, height: frame.height, fills: [], layers: [] }),
        pictures: (all, inView, screen) => {
          log.push(
            `pictures ${inView.map((f) => f.id).join()} of ${all.length}${screen === SCREEN ? '' : ' unscreened'}`,
          )
          return { pictures: inView.map((frame) => ({ frame, picture: picture(frame.id) })), recorded: 1 }
        },
        ghost: (frame, ids, screen) => {
          log.push(`ghost ${ids.join()} in ${frame.id}${screen === SCREEN ? '' : ' unscreened'}`)
          return picture('ghost')
        },
        outlinePaths,
      },
    }
  }

  /**
   * The redraw pass over modules that log what they are asked, in order: a page of two frames with the
   * square in view, one picture recorded, and two outline paths made while what is shown is built.
   * `gesture` is the drag held; `leftOut` the layers the design leaves out; `drawing` the scenes and
   * resources the pass records with, in place of the logged ones.
   */
  function harness({
    gesture = null,
    leftOut = 0,
    drawing,
  }: { gesture?: Gesture | null; leftOut?: number; drawing?: Pick<RedrawDeps, 'scenes' | 'resources'> } = {}) {
    const log: string[] = []
    const reports: DrawInfo[] = []
    let outlinePaths = 0
    const deps: RedrawDeps = {
      ...(drawing ?? loggedScenes(log, () => outlinePaths)),
      view: {
        update: () => log.push('update'),
        design: () => design,
        previewed: () => design,
        frames: () => [SQUARE, STORY],
        camera: () => ({ x: 0, y: 0, zoom: 0.5 }),
        dpr: () => 2,
        findInView: () => {
          log.push('find in view')
          return [SQUARE]
        },
        inView: () => [SQUARE],
        redraw: () => log.push('redraw asked'),
      },
      selection: {
        keep: () => log.push('keep'),
        tellListeners: () => log.push('tell listeners'),
        pickedSection: () => null,
        pickedConnector: () => null,
      },
      typing: { stopWhenGone: () => log.push('stop when gone') },
      pointer: {
        gesture: () => gesture,
        rehover: () => {
          log.push('rehover')
          return false
        },
      },
      sections: () => ({ outlines: [], lit: null }),
      leftOut: editorLeftOut({
        session: { leftOut: () => Array.from({ length: leftOut }, () => ({ part: 'layer' })) } as unknown as Session,
        listening: () => true,
        notify: (...told: NoticeDetail<'layersLeftOut'>) => log.push(`notice ${JSON.stringify(told)}`),
      }),
      report: (drawn, _at, info) => {
        log.push(drawn === design ? 'report' : 'report of another design')
        reports.push(info)
      },
    }
    const pass = editorRedraw(deps)
    pass.onShown(() => {
      outlinePaths += 2
      log.push('shown')
    })
    /** A paint that logs what it is handed and answers `painted`. */
    const paint =
      (painted: boolean): Paint =>
      (pictures, ghost) => {
        const names = pictures.map((p) => (p.picture as unknown as { name: string }).name).join()
        log.push(`paint ${names}${ghost ? ` and ${(ghost.picture as unknown as { name: string }).name}` : ''}`)
        return painted
      }
    return { pass, log, reports, paint }
  }

  const BEFORE_PICTURES = ['update', 'keep', 'stop when gone', 'find in view', 'show 0 images at 1', 'screen']
  const BEFORE_PAINT = [...BEFORE_PICTURES, 'pictures one-sq of 2']
  const AFTER_PAINT = ['rehover', 'shown', 'tell listeners', 'report']

  describe('editorRedraw', () => {
    describe('redraw', () => {
      it('runs the whole pass in order with no paint, and gives what it did', () => {
        const { pass, log, reports } = harness()
        const info = pass.redraw()
        expect(log).toEqual([...BEFORE_PAINT, ...AFTER_PAINT])
        expect(info).toMatchObject({ outlined: 2, drawn: 1, frames: 2, recorded: 1 })
        expect(info?.ms).toBeGreaterThanOrEqual(0)
        expect(reports).toEqual([info])
      })

      it('stops once a paint answers false: no hover check, nothing shown, no listener told and no report', () => {
        const { pass, log, reports, paint } = harness({ leftOut: 1 })
        expect(pass.redraw(paint(false))).toBeNull()
        expect(log).toEqual([...BEFORE_PAINT, 'paint one-sq'])
        expect(reports).toEqual([])
      })

      it("records what a move carries before the frames' pictures and hands both to the paint, asking for the resources once", () => {
        const gesture = { kind: 'move', frame: SQUARE, roots: ['a', 'b'] } as unknown as Gesture
        const { pass, log, paint } = harness({ gesture })
        pass.redraw(paint(true))
        expect(log).toEqual([
          ...BEFORE_PICTURES,
          'ghost a,b in one-sq',
          'pictures one-sq of 2',
          'paint one-sq and ghost',
          ...AFTER_PAINT,
        ])
        expect(log.filter((line) => line === 'screen')).toHaveLength(1)
      })

      it("hands a paint pictures it can draw, the frames' and the ghost, while the brand kit's variables are a new object each time they are read", async () => {
        const ck = await loadCanvasKit()
        const screen = makeResources(ck, { fonts: [], fallbackFamilies: [], images: {} })
        const resources = {
          resources: () => screen,
          bytes: () => ({ variables: {} }),
          alpha: () => undefined,
          onArrive: () => () => true,
        } as unknown as EditorResources
        const parsed = parseDesign({
          ...design,
          nodes: {
            out: {
              type: 'graphic',
              parentId: 'one-sq',
              link: 'out',
              index: 'a0',
              name: 'Out',
              props: {
                x: -40,
                y: 10,
                width: 100,
                height: 100,
                shape: { kind: 'rect' },
                fills: [{ type: 'solid', color: '#FF0000FF' }],
              },
            },
            inside: {
              type: 'graphic',
              parentId: 'one-sq',
              link: 'inside',
              index: 'a1',
              name: 'Inside',
              props: {
                x: 40,
                y: 40,
                width: 100,
                height: 100,
                shape: { kind: 'rect' },
                fills: [{ type: 'solid', color: '#00FF00FF' }],
              },
            },
          },
        })
        if (!parsed.success) throw new Error(parsed.errors.join('\n'))
        const scenes = frameScenes({ ck, resources, drawn: () => parsed.design, changes: () => 0 })
        const gesture = { kind: 'move', frame: SQUARE, roots: ['out'] } as unknown as Gesture
        const { pass } = harness({ gesture, drawing: { scenes, resources: { screen: () => screen, show: () => {} } } })
        const surface = ck.MakeSurface(16, 16)
        if (!surface) throw new Error('no surface')
        let drawn = 0
        const info = pass.redraw((pictures, ghost) => {
          for (const { picture } of [...pictures, ...(ghost ? [ghost] : [])]) {
            surface.getCanvas().drawPicture(picture)
            drawn++
          }
          return true
        })
        expect(drawn).toBe(2)
        expect(info).toMatchObject({ recorded: 1 })
        // Layers strictly inside the frame need no ghost picture.
        expect(scenes.ghost(SQUARE, ['inside'], screen)).toBeNull()
        surface.delete()
        scenes.destroy()
      })
    })
  })
})
