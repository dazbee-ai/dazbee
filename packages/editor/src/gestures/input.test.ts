import { afterEach, describe, expect, it, vi } from 'vitest'

import { cornersOf, HANDLES } from '../layers/transform.ts'
import { runAs } from '../test-platform.ts'
import { inField, labelTextAt } from './dom-input.ts'
import { CORNER_REACH, DOT_REACH, EDGE_REACH, ROTATE_REACH, TOUCH_REACH, zoneAt } from './hit-zones.ts'
import { BODY, Element, harness, keyEvent, mouseEvent, Part, part, pointerEvent } from './test-dom-input.ts'
import { keyInput } from './test-inputs.ts'
import { event, harness as harness_1, SQUARE } from './test-pointer.ts'

describe('dom-input', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  describe('editorDomInput', () => {
    describe("the canvas's pointer events", () => {
      it('sends each of the nine as a pointer input of its type, at its stage point', () => {
        const types = [
          'pointerdown',
          'pointermove',
          'pointerup',
          'pointercancel',
          'lostpointercapture',
          'pointerleave',
          'click',
          'dblclick',
          'wheel',
        ]
        const { log, pointers, send } = harness()
        for (const type of types) send(type, pointerEvent(log))
        expect(pointers.map((e) => e.type)).toEqual(types)
        for (const e of pointers) expect(e.at).toEqual({ x: 100, y: 200 })
        expect(log).toEqual([])
      })

      it('keeps the browser from an event the editor answers was its own, and from no other', () => {
        const own = harness({ handled: true })
        own.send('wheel', mouseEvent(own.log, { deltaX: 0, deltaY: 1, deltaMode: 0 }))
        own.send('pointerdown', pointerEvent(own.log))
        expect(own.log).toEqual(['prevent', 'prevent'])
        const other = harness()
        other.send('pointerdown', pointerEvent(other.log))
        expect(other.log).toEqual([])
      })
    })

    describe("the window's keys", () => {
      it('keeps the browser from a key the editor answers was its own, and from no other', () => {
        const own = harness({ handled: true })
        own.press('Space')
        expect(own.log).toEqual(['prevent'])
        const other = harness()
        other.press('Space')
        expect(other.log).toEqual([])
      })

      it('says a key is pressed in a field', () => {
        const { press } = harness()
        expect(press('KeyA', new Element('INPUT'))?.target).toMatchObject({ field: true, dialog: 'none', stage: false })
        expect(press('KeyA', new Element('TEXTAREA'))?.target).toMatchObject({ field: true })
        expect(press('KeyA', new Element('DIV'))?.target).toMatchObject({ field: false, stage: false })
      })
    })

    describe('paused', () => {
      it('hands the editor no key while paused, Escape included, and keeps the browser from none; then all again', () => {
        let paused = true
        const { log, keys, escapes, hear, press } = harness({ handled: true, escape: true, paused: () => paused })
        press('Delete')
        press('KeyZ', BODY, { key: 'z', ctrlKey: true })
        press('Escape')
        hear('keyup', keyEvent(log, 'Delete'))
        expect([keys, escapes, log]).toEqual([[], [], []])
        paused = false
        press('Delete')
        expect(keys.map((k) => k.code)).toEqual(['Delete'])
        expect(log).toEqual(['prevent'])
      })
    })
  })

  describe('inField', () => {
    it('says a key is typed into a field: an input, a text area, a select or what can be edited in place', () => {
      vi.stubGlobal('HTMLElement', Part)
      for (const tag of ['INPUT', 'TEXTAREA', 'SELECT']) expect(inField(part(tag))).toBe(true)
      expect(inField(part('DIV', null, true))).toBe(true)
      expect(inField(part('BUTTON'))).toBe(false)
      expect(inField(part('DIV'))).toBe(false)
      expect(inField(null)).toBe(false)
    })
  })

  describe('labelTextAt', () => {
    /** A box in client pixels, as getBoundingClientRect gives it. */
    const box = (left: number, top: number, width: number, height = 20) => ({
      left,
      top,
      right: left + width,
      bottom: top + height,
      width,
      height,
    })
    /** A label as the overlay draws one: its row, then its name and its size, each where it shows. */
    const label = (frame: string, row: ReturnType<typeof box>, ...texts: ReturnType<typeof box>[]) => ({
      dataset: { frame },
      getBoundingClientRect: () => row,
      children: texts.map((text) => ({ getBoundingClientRect: () => text })),
    })
    /** An overlay holding labels, in the order it drew them. */
    const overlay = (...labels: ReturnType<typeof label>[]) =>
      ({ querySelectorAll: () => labels }) as unknown as ParentNode
    // A over B's start: A's name at 0–40 and its size at 220–300; B's name at 200–230, its size wrapped
    // onto the hidden second line.
    const a = label('a', box(0, 76, 300), box(0, 76, 40), box(220, 76, 80))
    const b = label('b', box(200, 76, 300), box(200, 76, 30), box(200, 96, 80))

    it('finds the frame whose name or size is under a client point, the last drawn where labels overlap', () => {
      expect(labelTextAt(overlay(a, b), { x: 20, y: 86 })).toBe('a')
      expect(labelTextAt(overlay(a, b), { x: 260, y: 86 })).toBe('a')
      expect(labelTextAt(overlay(a, b), { x: 210, y: 86 })).toBe('b')
    })
  })
})

describe('pointer', () => {
  describe('editorPointer', () => {
    describe('gesture', () => {
      it('on a Mac takes a press with Ctrl as the right-click, starting no press', () => {
        runAs(true)
        const { pointer, send, log } = harness_1()
        send('pointerdown', event(10, 10, { ctrlKey: true }))
        expect(pointer.gesture()).toBeNull()
        expect(log).toEqual([])
        send('pointerdown', event(10, 10, { metaKey: true }))
        expect(log).toEqual(['press 10 10', 'shown changed'])
      })

      it('holds the pointer from a press that pans, the middle button or the main one with the hand tool, and not from the right button', () => {
        const select = harness_1()
        select.send('pointerdown', event(10, 10, { button: 2 }))
        expect(select.holds()).toBe(0)
        select.send('pointerdown', event(10, 10, { button: 1 }))
        expect(select.holds()).toBe(1)
        const hand = harness_1('hand')
        hand.send('pointerdown', event(10, 10))
        expect(hand.holds()).toBe(1)
      })

      it("holds the select tool's drag from its press until the pointer goes up, then draws the canvas again", () => {
        const { pointer, send, log, pressed } = harness_1()
        send('pointerdown', event(10, 10))
        expect(pointer.gesture()).toBe(pressed())
        send('pointermove', event(12, 10))
        send('pointermove', event(30, 12))
        send('pointerup')
        expect(pointer.gesture()).toBeNull()
        expect(log).toEqual([
          'press 10 10',
          'shown changed',
          'drag 30 12 snapped',
          'release move',
          'redraw',
          'release press after a drag',
          'shown changed',
        ])
      })

      it('turns snapping off while the deep key is held mid-drag, ⌘ on a Mac and not Ctrl there', () => {
        runAs(false)
        const { send, log } = harness_1()
        send('pointerdown', event(10, 10))
        send('pointermove', event(30, 12, { ctrlKey: true }))
        runAs(true)
        send('pointermove', event(31, 12, { ctrlKey: true }))
        send('pointermove', event(32, 12, { metaKey: true }))
        expect(log.filter((line) => line.startsWith('drag'))).toEqual([
          'drag 30 12',
          'drag 31 12 snapped',
          'drag 32 12',
        ])
      })
    })

    describe('the click slop', () => {
      /** Every drag that waits for the slop, by what the pointer logs of its moves. */
      const WAITING = [
        ['move', 'drag'],
        ['resize', 'drag'],
        ['rotate', 'drag'],
        ['end', 'drag'],
        ['reorder', 'reorder to'],
        ['crop', 'crop to'],
        ['path', 'points to'],
        ['draw', 'draw to'],
        ['textBox', 'textBox to'],
        ['imageBox', 'imageBox to'],
        ['frameDraw', 'frame to'],
        ['frameMove', 'move frame to'],
      ] as const
      /** How far a press wanders and is still a click, and how far it goes and is a drag, by mouse, pen and finger. */
      const WANDERS = [
        ['mouse', 2, 4],
        ['pen', 2, 4],
        ['touch', 7, 9],
      ] as const

      it('hands a move to a drag that waits only once the press has gone past the slop, and tells its release', () => {
        for (const [kind, logged] of WAITING)
          for (const [pointerType, within, past] of WANDERS) {
            const { send, log, pressAs } = harness_1()
            pressAs(kind)
            send('pointerdown', event(50, 50, { pointerType }))
            send('pointermove', event(50 + within, 50, { pointerType }))
            expect(
              log.filter((line) => line.startsWith(logged)),
              `${kind} by ${pointerType}`,
            ).toEqual([])
            send('pointermove', event(50 + past, 50, { pointerType }))
            expect(
              log.filter((line) => line.startsWith(logged)),
              `${kind} by ${pointerType}`,
            ).toHaveLength(1)
          }
      })
    })

    describe("a frame's label", () => {
      it('picks and moves the frame from a press on it, the drag in world units, until the pointer goes up', () => {
        const { pointer, send, log } = harness_1()
        send('pointerdown', event(20, -10))
        expect(pointer.gesture()).toMatchObject({ kind: 'frameMove', frame: SQUARE })
        send('pointermove', event(70, -20, { shiftKey: true }))
        send('pointerup')
        expect(pointer.gesture()).toBeNull()
        expect(log).toEqual([
          'press label of one-sq at 20 -10',
          'shown changed',
          'move frame to 70 -20 along one axis',
          'release frame move',
          'release press after a drag',
          'shown changed',
        ])
      })
    })

    describe('pointerAt and rehover', () => {
      it('outlines the deepest layer under the pointer while Ctrl is held, as a press then picks it', () => {
        runAs(false)
        const { pointer, selection, send, log } = harness_1()
        send('pointermove', event(5, 6, { ctrlKey: true }))
        expect(selection.hovered()).toEqual({ id: 'deep', frameId: 'one-sq' })
        send('pointermove', event(5, 7))
        expect(selection.hovered()).toEqual({ id: 'under picked', frameId: 'one-sq' })
        // Ctrl pressed and let go with the pointer at rest: the next redraw outlines it, with the design
        // as a key such as Ctrl+Z has left it.
        log.length = 0
        pointer.keyDown(keyInput('ControlLeft', { ctrlKey: true }))
        expect(log).toEqual(['redraw'])
        expect(selection.hovered()).toEqual({ id: 'under picked', frameId: 'one-sq' })
        pointer.rehover()
        expect(selection.hovered()).toEqual({ id: 'deep', frameId: 'one-sq' })
        pointer.keyUp(keyInput('ControlLeft', { ctrlKey: false }))
        pointer.rehover()
        expect(selection.hovered()).toEqual({ id: 'under picked', frameId: 'one-sq' })
        pointer.keyDown(keyInput('ControlLeft', { ctrlKey: true }))
        pointer.blur()
        pointer.rehover()
        expect(selection.hovered()).toEqual({ id: 'under picked', frameId: 'one-sq' })
      })
    })

    describe('endDrag', () => {
      it('takes back what a drag in a flow wrote before its release when the browser takes it away, and only then', () => {
        for (const [type, logged] of [
          ['pointerup', ['release reorder']],
          ['pointercancel', ['cancel reorder', 'release reorder']],
          ['lostpointercapture', ['cancel reorder', 'release reorder']],
        ] as const) {
          const { send, log, pressAs } = harness_1()
          pressAs('reorder')
          send('pointerdown', event(50, 50))
          send('pointermove', event(80, 50))
          send(type)
          expect(
            log.filter((line) => line === 'cancel reorder' || line === 'release reorder'),
            type,
          ).toEqual(logged)
        }
      })
    })

    describe('wheel', () => {
      it('pans with a scroll, sideways with Shift, and zooms about the pointer with Ctrl', () => {
        const { send, log } = harness_1()
        send('wheel', event(100, 200, { deltaX: 3, deltaY: 4 }))
        send('wheel', event(100, 200, { deltaY: 10, shiftKey: true }))
        send('wheel', event(100, 200, { deltaY: -10, ctrlKey: true }))
        expect(log).toEqual(['camera -3 -4', 'camera -13 -4', `zoom ${Math.exp(0.1).toFixed(3)} at 100 200`])
      })
    })
  })
})

describe('hit-zones', () => {
  const quad = (x: number, y: number, width: number, height: number, rotation = 0) =>
    cornersOf({ x, y, width, height, rotation })
  /** A 100 × 60 box at (100, 100). */
  const BOX = quad(100, 100, 100, 60)
  const ALL = { handles: HANDLES, rotate: true }

  describe('zoneAt', () => {
    it('grabs each corner within CORNER_REACH, outside it and inside', () => {
      expect(zoneAt(BOX, { x: 100, y: 100 }, ALL)).toMatchObject({ kind: 'resize', handle: 'nw' })
      expect(zoneAt(BOX, { x: 200 + 5, y: 100 - 5 }, ALL)).toMatchObject({ kind: 'resize', handle: 'ne' })
      expect(zoneAt(BOX, { x: 200 - 5, y: 160 - 5 }, ALL)).toMatchObject({ kind: 'resize', handle: 'se' })
      expect(zoneAt(BOX, { x: 100 - CORNER_REACH, y: 160 }, ALL)).toMatchObject({ kind: 'resize', handle: 'sw' })
    })

    it('grabs each edge within EDGE_REACH either side, along its whole length between the corners', () => {
      expect(zoneAt(BOX, { x: 150, y: 100 - EDGE_REACH }, ALL)).toMatchObject({ kind: 'resize', handle: 'n' })
      expect(zoneAt(BOX, { x: 150, y: 100 + EDGE_REACH }, ALL)).toMatchObject({ kind: 'resize', handle: 'n' })
      expect(zoneAt(BOX, { x: 203, y: 130 }, ALL)).toMatchObject({ kind: 'resize', handle: 'e' })
      expect(zoneAt(BOX, { x: 150, y: 157 }, ALL)).toMatchObject({ kind: 'resize', handle: 's' })
      expect(zoneAt(BOX, { x: 98, y: 130 }, ALL)).toMatchObject({ kind: 'resize', handle: 'w' })
      expect(zoneAt(BOX, { x: 150, y: 100 - EDGE_REACH - 1 }, ALL)).toBeNull()
      expect(zoneAt(BOX, { x: 150, y: 130 }, ALL)).toBeNull()
    })

    it('turns all round a corner outside the layer, within ROTATE_REACH, where no corner or edge reaches', () => {
      const grab = zoneAt(BOX, { x: 200 + 10, y: 160 + 10 }, ALL)
      expect(grab?.kind).toBe('rotate')
      // The turn's cursor faces from the centre towards the nearest corner.
      expect(grab?.kind === 'rotate' && Math.round(grab.angle)).toBe(Math.round((Math.atan2(30, 50) * 180) / Math.PI))
      expect(zoneAt(BOX, { x: 200 + ROTATE_REACH, y: 160 }, ALL)?.kind).toBe('rotate')
      expect(zoneAt(BOX, { x: 200 + ROTATE_REACH + 1, y: 160 }, ALL)).toBeNull()
      // Beside the corner along either side, towards the middle of the edge, as well as past it.
      expect(zoneAt(BOX, { x: 100 + 10, y: 100 - 12 }, ALL)).toMatchObject({ kind: 'rotate' })
      expect(zoneAt(BOX, { x: 100 - 12, y: 100 + 10 }, ALL)).toMatchObject({ kind: 'rotate' })
      expect(zoneAt(BOX, { x: 200 - 10, y: 160 + 12 }, ALL)).toMatchObject({ kind: 'rotate' })
      // Inside the layer, off its corners and edges, a press moves it.
      expect(zoneAt(BOX, { x: 190, y: 150 }, ALL)).toBeNull()
      // Without turning, nothing past the corner.
      expect(zoneAt(BOX, { x: 210, y: 170 }, { handles: HANDLES, rotate: false })).toBeNull()
    })

    it('moves a layer under SMALL_BOX across from a press on it, and resizes it from just outside', () => {
      const tiny = quad(100, 100, 6, 6)
      expect(zoneAt(tiny, { x: 103, y: 103 }, ALL)).toBeNull()
      expect(zoneAt(tiny, { x: 98, y: 98 }, ALL)).toMatchObject({ kind: 'resize', handle: 'nw' })
      expect(zoneAt(tiny, { x: 109, y: 109 }, ALL)).toMatchObject({ kind: 'resize', handle: 'se' })
      const thin = quad(100, 100, 80, 4)
      expect(zoneAt(thin, { x: 140, y: 108 }, ALL)).toMatchObject({ kind: 'resize', handle: 's' })
      expect(zoneAt(thin, { x: 140, y: 102 }, ALL)).toBeNull()
    })

    it('finds a line by its two ends, which move it, and turns it past them', () => {
      const line = quad(100, 100, 100, 0)
      const ends = { handles: HANDLES, rotate: true, line: true }
      expect(zoneAt(line, { x: 102, y: 101 }, ends)).toMatchObject({ kind: 'end', end: 'w' })
      expect(zoneAt(line, { x: 198, y: 99 }, ends)).toMatchObject({ kind: 'end', end: 'e' })
      // Along the line, between its ends, a press moves it.
      expect(zoneAt(line, { x: 150, y: 102 }, ends)).toBeNull()
      expect(zoneAt(line, { x: 214, y: 100 }, ends)?.kind).toBe('rotate')
      expect(zoneAt(line, { x: 195, y: 112 }, ends)?.kind).toBe('rotate')
    })

    it('finds the same handles on a layer turned by 30° and by a half turn', () => {
      for (const rotation of [30, 180]) {
        const turned = quad(100, 100, 100, 60, rotation)
        const [nw, ne, se] = turned as [(typeof turned)[0], (typeof turned)[0], (typeof turned)[0]]
        expect(zoneAt(turned, nw, ALL), `${rotation}°`).toMatchObject({ kind: 'resize', handle: 'nw' })
        expect(zoneAt(turned, se, ALL), `${rotation}°`).toMatchObject({ kind: 'resize', handle: 'se' })
        const mid = { x: (ne.x + se.x) / 2, y: (ne.y + se.y) / 2 }
        expect(zoneAt(turned, mid, ALL), `${rotation}°`).toMatchObject({ kind: 'resize', handle: 'e' })
        // Past the north east corner, away from the centre.
        const c = { x: 150, y: 130 }
        const out = { x: ne.x + (ne.x - c.x) * 0.2, y: ne.y + (ne.y - c.y) * 0.2 }
        expect(zoneAt(turned, out, ALL)?.kind, `${rotation}°`).toBe('rotate')
      }
    })

    it('reaches TOUCH_REACH from a corner for a finger', () => {
      expect(zoneAt(BOX, { x: 200 + TOUCH_REACH, y: 100 }, { ...ALL, touch: true })).toMatchObject({
        kind: 'resize',
        handle: 'ne',
      })
      const touch = { ...ALL, touch: true }
      expect(zoneAt(BOX, { x: 200 + 15, y: 100 }, touch)).toMatchObject({ kind: 'resize', handle: 'ne' })
      expect(zoneAt(BOX, { x: 200 + 15, y: 100 }, ALL)?.kind).toBe('rotate')
    })

    // A sweep of 22,500 presses, each picked and grabbed: 0.7 s on a PC, 2.5 to 5.5 s on CI's shared runners.
    it('grabs a radius dot within DOT_REACH of its centre, over the layer, its corner from the top left clockwise', () => {
      const box = quad(100, 100, 200, 120)
      const dots = [
        { x: 112, y: 112 },
        { x: 288, y: 112 },
        { x: 288, y: 208 },
        { x: 112, y: 208 },
      ]
      const options = { ...ALL, dots }
      dots.forEach((dot, corner) => {
        expect(zoneAt(box, dot, options)).toEqual({ kind: 'radius', corner, drawn: true })
        expect(zoneAt(box, { x: dot.x, y: dot.y + DOT_REACH }, options)).toEqual({
          kind: 'radius',
          corner,
          drawn: true,
        })
        const inward = dot.x < 200 ? 1 : -1
        expect(zoneAt(box, { x: dot.x + inward * (DOT_REACH + 1), y: dot.y }, options)).toBeNull()
        expect(zoneAt(box, dot, ALL)).toBeNull()
      })
    })
  })
})
