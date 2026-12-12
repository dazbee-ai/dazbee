import { describe, expect, it } from 'vitest'

import { parseDesign } from '@dazbee/schema'

import {
  adaptiveRulerStep,
  anchoredScrollLeft,
  collectSnapTargets,
  formatShortSeconds,
  formatTimecode,
  frameIndexAt,
  playheadFollowScrollLeft,
  snapTime,
} from './timeline-snap.ts'

describe('timeline-snap', () => {
  it('snaps within the 6px magnetic capture threshold and returns the guide timestamp', () => {
    // At 100 px/s, 6px = 0.06s threshold.
    expect(snapTime(1.04, 100, [0, 1, 2, 5], 0, 5)).toEqual({ time: 1, guideAt: 1 })
    expect(snapTime(1.08, 100, [0, 1, 2, 5], 0, 5)).toEqual({ time: 1.08, guideAt: null })
    // Alt-bypass (`disabled = true`) skips snapping completely.
    expect(snapTime(1.02, 100, [0, 1, 2, 5], 0, 5, true)).toEqual({ time: 1.02, guideAt: null })
    // Clamps strictly to [min, max].
    expect(snapTime(-0.5, 100, [0, 5], 0, 5)).toEqual({ time: 0, guideAt: 0 })
    expect(snapTime(6.2, 100, [0, 5], 0, 5)).toEqual({ time: 5, guideAt: 5 })
  })

  it('collects frame bounds, playhead, sibling trims, and clip edges while excluding the actively dragged clip', () => {
    const parsed = parseDesign({
      meta: { designId: 'snap', name: 'Snap' },
      pages: { p1: { name: 'Page 1', order: 'a0' } },
      frames: { f1: { pageId: 'p1', name: 'Square', width: 1080, height: 1080, x: 0, y: 0, order: 'a0' } },
      nodes: {
        a: {
          type: 'graphic',
          parentId: 'f1',
          link: 'a',
          index: 'a0',
          name: 'A',
          props: {
            x: 0,
            y: 0,
            width: 100,
            height: 100,
            shape: { kind: 'rect' },
            fills: [{ type: 'solid', color: '#FFFFFFFF' }],
            motion: {
              trimStart: 0.25,
              trimEnd: 4.5,
              clips: [{ id: 'c1', kind: 'enter', style: 'fadeIn', start: 0.25, duration: 0.6 }],
            },
          },
        },
        b: {
          type: 'graphic',
          parentId: 'f1',
          link: 'b',
          index: 'a1',
          name: 'B',
          props: {
            x: 0,
            y: 0,
            width: 100,
            height: 100,
            shape: { kind: 'rect' },
            fills: [{ type: 'solid', color: '#FFFFFFFF' }],
            motion: {
              clips: [{ id: 'c2', kind: 'enter', style: 'slideIn', start: 1.2, duration: 0.5 }],
            },
          },
        },
      },
    })
    if (!parsed.success) throw new Error(parsed.errors.join('\n'))
    const targets = collectSnapTargets(parsed.design, ['a', 'b'], 5, 2.5, 'b', 'c2')
    expect(targets).toEqual([0, 0.25, 0.85, 2.5, 4.5, 5])
    // Dragging layer `a`'s own span excludes BOTH `a`'s trims AND `a`'s own clips so it never self-snaps.
    const spanTargets = collectSnapTargets(parsed.design, ['a', 'b'], 5, 0, 'a')
    expect(spanTargets).toEqual([0, 1.2, 1.7, 5])
  })

  it('adapts ruler tick steps and formats tabular timecodes cleanly', () => {
    expect(adaptiveRulerStep(240)).toEqual({ majorSec: 0.5, minorDivisions: 5 })
    expect(adaptiveRulerStep(110)).toEqual({ majorSec: 1, minorDivisions: 4 })
    expect(adaptiveRulerStep(60)).toEqual({ majorSec: 2, minorDivisions: 4 })
    expect(adaptiveRulerStep(40)).toEqual({ majorSec: 5, minorDivisions: 5 })

    expect(formatShortSeconds(1.42)).toBe('1.4s')
    expect(formatTimecode(0)).toBe('00:00.00')
    expect(formatTimecode(65.42)).toBe('01:05.42')
    expect(frameIndexAt(1.4, 30)).toBe(42)
  })

  it('anchors zoom scroll position and auto-follows the playhead when zoomed in', () => {
    // At 2s anchored 120px into viewport, zooming to 200 px/s puts 2s at 20 + 400 = 420 -> scrollLeft = 300.
    expect(anchoredScrollLeft(2, 200, 120, 600, 20)).toBe(300)
    // Clamps to [0, maxScroll].
    expect(anchoredScrollLeft(0, 200, 120, 600, 20)).toBe(0)
    expect(anchoredScrollLeft(5, 200, 50, 600, 20)).toBe(600)

    // No follow when viewport doesn't overflow horizontally or playhead is comfortably inside view.
    expect(playheadFollowScrollLeft(250, 0, 500, 0, 20)).toBeNull()
    expect(playheadFollowScrollLeft(250, 0, 500, 400, 20)).toBeNull()
    // Advances when needle enters the trailing 80px margin (500 - 80 = 420).
    expect(playheadFollowScrollLeft(450, 0, 500, 400, 20)).toBe(30)
    // Loops back smoothly when playhead jumps behind the leading edge.
    expect(playheadFollowScrollLeft(20, 200, 500, 400, 20)).toBe(0)
  })
})
