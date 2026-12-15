// Unit tests for Board motion choreography, hover dimming, and reduced-motion mode (#493).
import { describe, expect, it } from 'vitest'

import { blankBoardContent, DEFAULT_BOARD_PAGE_ID } from '@dazbee/schema'

import { BOARD_MOTION, createBoardMotion } from './board-motion.ts'

describe('createBoardMotion (#493)', () => {
  it('ignores initial items on open and animates newly arriving sections, staggered takes, connectors, blur-up landings, and done pulse', () => {
    const initial = blankBoardContent()
    initial.sections.oldSec = { title: 'Existing', x: 0, y: 0, width: 400, height: 300, order: 'a0' }
    const motion = createBoardMotion(initial)

    // Initial section is already settled (progress = 1) and board is idle (active = false).
    const f0 = motion.step(initial, DEFAULT_BOARD_PAGE_ID, 1000, false)
    expect(f0.sectionOutlineProgress('oldSec')).toBe(1)
    expect(f0.active).toBe(false)

    // A new child section + connector + 2 waiting takes arrive at t = 2000.
    const arriving = structuredClone(initial)
    arriving.sections.newSec = { title: 'More like Take 1', x: 600, y: 0, width: 600, height: 300, order: 'a1' }
    arriving.connectors.c1 = { from: 'oldSec', to: 'newSec', label: 'More like this', order: 'a0' }
    arriving.pictures.t1 = {
      name: 'Take 1',
      x: 632,
      y: 64,
      width: 200,
      height: 200,
      order: 'a0',
      sectionId: 'newSec',
      ai: { state: 'waiting', versions: [] },
    }
    arriving.pictures.t2 = {
      name: 'Take 2',
      x: 880,
      y: 64,
      width: 200,
      height: 200,
      order: 'a1',
      sectionId: 'newSec',
      ai: { state: 'waiting', versions: [] },
    }

    motion.syncContent(arriving, 2000)

    // Halfway through outline (130ms): outline at 0.5, connector hasn't started yet (waits for outline 260ms).
    const f1 = motion.step(arriving, DEFAULT_BOARD_PAGE_ID, 2000 + BOARD_MOTION.outline / 2, false)
    expect(f1.sectionOutlineProgress('newSec')).toBeCloseTo(0.5, 2)
    expect(f1.connectorProgress('c1')).toBe(0)
    expect(f1.takeSlotIndex('t1')).toBe(0)
    expect(f1.takeSlotIndex('t2')).toBe(1)
    expect(f1.active).toBe(true)

    // After outline + half connector: outline = 1, connector = 0.5, take 1 further along than staggered take 2.
    const f2 = motion.step(
      arriving,
      DEFAULT_BOARD_PAGE_ID,
      2000 + BOARD_MOTION.outline + BOARD_MOTION.connector / 2,
      false,
    )
    expect(f2.sectionOutlineProgress('newSec')).toBe(1)
    expect(f2.connectorProgress('c1')).toBeCloseTo(0.5, 2)
    expect(f2.takeEntranceAlpha('t1')).toBeGreaterThanOrEqual(f2.takeEntranceAlpha('t2'))

    // Both takes settle to ready at t = 4000 -> blur-up landing (420ms) + section done pulse (700ms).
    const landed = structuredClone(arriving)
    const lt1 = landed.pictures.t1
    const lt2 = landed.pictures.t2
    if (!lt1 || !lt2) throw new Error('expected t1 and t2')
    lt1.ai = { state: 'ready', versions: [] }
    lt1.assetId = 'asset-1'
    lt2.ai = { state: 'ready', versions: [] }
    lt2.assetId = 'asset-2'
    motion.syncContent(landed, 4000)

    const fLand = motion.step(landed, DEFAULT_BOARD_PAGE_ID, 4000 + BOARD_MOTION.land / 2, false)
    expect(fLand.takeLandProgress('t1')).toBeCloseTo(0.5, 2)
    expect(fLand.sectionDonePulse('newSec')).toBeCloseTo(BOARD_MOTION.land / 2 / BOARD_MOTION.pulse, 2)
    expect(fLand.active).toBe(true)

    // After done pulse finishes, board returns to idle (active = false -> zero wasted GPU frames).
    const fSettled = motion.step(landed, DEFAULT_BOARD_PAGE_ID, 4000 + BOARD_MOTION.pulse + 50, false)
    expect(fSettled.takeLandProgress('t1')).toBe(1)
    expect(fSettled.sectionDonePulse('newSec')).toBeNull()
    expect(fSettled.active).toBe(false)
  })

  it('dims non-highlighted sections to 0.4 opacity and disables pulse/stagger under prefers-reduced-motion', () => {
    const content = blankBoardContent()
    content.sections.s1 = { title: 'One', x: 0, y: 0, width: 400, height: 300, order: 'a0' }
    content.sections.s2 = { title: 'Two', x: 600, y: 0, width: 400, height: 300, order: 'a1' }
    const motion = createBoardMotion(content)

    // Hovering s1 from chat under reduced motion snaps immediately to 0.4 dim on s2.
    motion.setHighlight('s1', 'chat')
    const fReduced = motion.step(content, DEFAULT_BOARD_PAGE_ID, 1000, true)
    expect(fReduced.dimOf('s1')).toBe(1)
    expect(fReduced.dimOf('s2')).toBeCloseTo(0.4, 3)

    // Board pointerleave does NOT cancel an active chat hover.
    motion.setHighlight(null, 'board')
    expect(motion.highlightId()).toBe('s1')

    // Chat mouseleave clears it.
    motion.setHighlight(null, 'chat')
    const fCleared = motion.step(content, DEFAULT_BOARD_PAGE_ID, 1050, true)
    expect(fCleared.dimOf('s2')).toBe(1)
  })
})
