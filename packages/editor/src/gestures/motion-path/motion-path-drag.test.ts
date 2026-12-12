import { describe, expect, it, vi } from 'vitest'

import { openSession } from '@dazbee/doc'
import { openTestStore } from '@dazbee/doc/test-store'
import type { DesignInput } from '@dazbee/schema'

import type { Frame } from '../../canvas/frames.ts'
import type { PointerInput } from '../inputs.ts'
import { editorMotionPathDrag } from './motion-path-drag.ts'

function motionHarness(selectedClipId: string | null = null) {
  const input: DesignInput = {
    meta: { designId: 'd-mp', name: 'Motion Path Test' },
    pages: { p1: { name: 'Page 1', order: 'a0' } },
    frames: {
      f1: {
        pageId: 'p1',
        name: 'Square',
        width: 1000,
        height: 1000,
        x: 0,
        y: 0,
        fills: [{ type: 'solid', color: '#FFFFFFFF' }],
        order: 'a0',
      },
    },
    nodes: {
      box: {
        type: 'graphic',
        parentId: 'f1',
        link: 'lk1',
        index: 'a0',
        name: 'Box',
        props: {
          x: 200,
          y: 200,
          width: 100,
          height: 100,
          shape: { kind: 'rect' },
          fills: [{ type: 'solid', color: '#FF5A36FF' }],
          motion: {
            clips: [
              {
                id: 'tr1',
                kind: 'transform',
                start: 0,
                duration: 1,
                dx: 150,
                dy: 0,
                ease: 'power2.out',
                holdAfter: true,
              },
            ],
            path: {
              points: [
                { x: 0, y: 0, inX: 0, inY: 0, outX: 60, outY: 0 },
                { x: 200, y: 0, inX: -60, inY: 0, outX: 60, outY: 0 },
                { x: 400, y: 0, inX: -60, inY: 0, outX: 0, outY: 0 },
              ],
            },
          },
        },
      },
    },
  }
  const session = openSession(openTestStore(input))
  const frame: Frame = { id: 'f1', x: 0, y: 0, width: 1000, height: 1000, name: 'Square', pageId: 'p1' }
  const drag = editorMotionPathDrag({
    session,
    view: {
      camera: () => ({ x: 0, y: 0, zoom: 1 }),
      frameOf: (id) => (id === 'f1' ? frame : undefined),
    },
    selection: {
      current: () => [{ id: 'box', frameId: 'f1' }],
    },
    playback: {
      selectedClipId: () => selectedClipId,
      isPlaying: () => false,
    },
    hold: vi.fn(),
    shownChanged: vi.fn(),
  })
  return { session, drag }
}

function ptr(type: PointerInput['type'], x: number, y: number, extra: Partial<PointerInput> = {}): PointerInput {
  return {
    type,
    at: { x, y },
    button: 0,
    buttons: 1,
    pointerType: 'mouse',
    shiftKey: false,
    altKey: false,
    ctrlKey: false,
    metaKey: false,
    detail: 1,
    ...extra,
  }
}

describe('editorMotionPathDrag', () => {
  it('drags waypoints, mirrored vs Alt-broken tangent handles, splits on double-click, and deletes waypoints', () => {
    const { session, drag } = motionHarness()
    // Layer anchor is (200 + 50, 200 + 50) = (250, 250). Waypoint 1 is at (250 + 200, 250) = (450, 250).
    const g1 = drag.press(ptr('pointerdown', 450, 250))
    expect(g1?.target).toEqual({ kind: 'waypoint', index: 1 })
    if (!g1) return
    drag.drag(g1, ptr('pointermove', 470, 220))
    drag.release(g1)
    expect(session.design().nodes['box']?.props.motion?.path?.points[1]).toMatchObject({ x: 220, y: -30 })

    // Drag waypoint 1's out-handle (currently at 250 + 220 + 60 = 530, 250 - 30 = 220) without Alt -> mirrors in-handle!
    const g2 = drag.press(ptr('pointerdown', 530, 220))
    expect(g2?.target).toEqual({ kind: 'handleOut', index: 1 })
    if (!g2) return
    drag.drag(g2, ptr('pointermove', 550, 240))
    drag.release(g2)
    expect(session.design().nodes['box']?.props.motion?.path?.points[1]).toMatchObject({
      outX: 80,
      outY: 20,
      inX: -80,
      inY: -20,
    })

    // Drag out-handle WITH Alt -> breaks symmetry (keeps in-handle untouched)
    const g3 = drag.press(ptr('pointerdown', 550, 240, { altKey: true }))
    expect(g3?.target).toEqual({ kind: 'handleOut', index: 1 })
    if (!g3) return
    drag.drag(g3, ptr('pointermove', 560, 260, { altKey: true }))
    drag.release(g3)
    expect(session.design().nodes['box']?.props.motion?.path?.points[1]).toMatchObject({
      outX: 90,
      outY: 40,
      inX: -80,
      inY: -20,
    })

    // Delete selected waypoint 1 -> drops from 3 to 2 points
    expect(drag.deleteWaypoint()).toBe(true)
    expect(session.design().nodes['box']?.props.motion?.path?.points).toHaveLength(2)
    // Pressing Delete again on a 2-point path consumes the key rather than deleting the whole layer
    expect(drag.deleteWaypoint()).toBe(true)
    expect(session.design().nodes['box']?.props.motion?.path?.points).toHaveLength(2)

    // Clicking the curve itself claims the press (keeping the layer selected) before double-click splits it
    const curvePress = drag.press(ptr('pointerdown', 450, 250))
    expect(curvePress?.target).toEqual({ kind: 'curve' })
    if (curvePress) drag.release(curvePress)
    expect(drag.doubleClick(ptr('dblclick', 450, 250))).toBe(true)
    expect(session.design().nodes['box']?.props.motion?.path?.points).toHaveLength(3)
    session.destroy()
  })

  it('drags on-canvas TransformClip destination ghost handle to update dx and dy in one undo step', () => {
    const { session, drag } = motionHarness('tr1')
    // Ghost handle is at anchor (250, 250) + (dx=150, dy=0) = (400, 250)
    const g = drag.press(ptr('pointerdown', 400, 250))
    expect(g?.target).toEqual({ kind: 'ghost', clipId: 'tr1', clipKind: 'transform' })
    if (!g) return
    drag.drag(g, ptr('pointermove', 440, 210))
    drag.release(g)
    const clip = session.design().nodes['box']?.props.motion?.clips[0]
    expect(clip?.kind === 'transform' ? { dx: clip.dx, dy: clip.dy } : null).toEqual({ dx: 190, dy: -40 })
    session.undo()
    const undone = session.design().nodes['box']?.props.motion?.clips[0]
    expect(undone?.kind === 'transform' ? { dx: undone.dx, dy: undone.dy } : null).toEqual({ dx: 150, dy: 0 })
    session.destroy()
  })
})
