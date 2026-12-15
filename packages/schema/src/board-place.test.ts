// Tree layout placement and immutability invariant tests (Spec B, #493).
import { describe, expect, it } from 'vitest'

import { blankBoardContent, DEFAULT_BOARD_PAGE_ID } from './board.ts'
import {
  rowAsTreeChild,
  rowInEmptySpace,
  TREE_COL_GAP,
  TREE_COLLISION_PAD,
  TREE_ROW_GAP,
  wholeBox,
} from './board-place.ts'
import type { Rect } from './primitives.ts'

function rectsOverlap(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
}

describe('tree layout placement (#493)', () => {
  it('stacks root briefs downward with TREE_ROW_GAP and branches children to the right with TREE_COL_GAP and zero overlap', () => {
    const content = blankBoardContent()
    const takeSize = { width: 1080, height: 1350 }

    // Round 1 (root brief) on empty page lands at origin (0, 0).
    const r1 = rowInEmptySpace(content, DEFAULT_BOARD_PAGE_ID, [takeSize, takeSize, takeSize, takeSize])
    expect(r1.section.x).toBe(0)
    expect(r1.section.y).toBe(0)
    content.sections.s1 = { title: 'Brief 1', ...wholeBox(r1.section), order: 'a0' }
    r1.items.forEach((rect, i) => {
      content.pictures[`r1-${i}`] = {
        name: `Take ${i + 1}`,
        ...wholeBox(rect),
        order: `a${i}`,
        sectionId: 's1',
        ai: { state: 'ready', versions: [] },
      }
    })

    // Child 1 (`More like this` off s1) lands to the right of s1 at x = s1.x + s1.width + TREE_COL_GAP.
    const c1 = rowAsTreeChild(content, DEFAULT_BOARD_PAGE_ID, content.sections.s1, [
      takeSize,
      takeSize,
      takeSize,
      takeSize,
    ])
    expect(c1.section.x).toBe(content.sections.s1.x + content.sections.s1.width + TREE_COL_GAP)
    expect(c1.section.y).toBe(content.sections.s1.y)
    expect(rectsOverlap(c1.section, content.sections.s1)).toBe(false)
    content.sections.c1 = { title: 'More like Take 1', ...wholeBox(c1.section), order: 'a1' }

    // Child 2 (`Other sizes` off s1) collides with c1 at the same y, so it slides downward clear of c1 by >= TREE_COLLISION_PAD.
    const otherSizes = [
      { width: 1080, height: 1920 },
      { width: 1080, height: 1080 },
    ]
    const c2 = rowAsTreeChild(content, DEFAULT_BOARD_PAGE_ID, content.sections.s1, otherSizes)
    expect(c2.section.x).toBe(content.sections.s1.x + content.sections.s1.width + TREE_COL_GAP)
    expect(c2.section.y).toBeGreaterThanOrEqual(content.sections.c1.y + content.sections.c1.height + TREE_COLLISION_PAD)
    expect(rectsOverlap(c2.section, content.sections.c1)).toBe(false)
    // Mixed aspect ratio items are bottom-aligned onto one baseline inside the section.
    const item0 = c2.items[0]
    const item1 = c2.items[1]
    if (!item0 || !item1) throw new Error('expected 2 resized items')
    expect(item0.y + item0.height).toBe(item1.y + item1.height)
    content.sections.c2 = { title: 'Other sizes', ...wholeBox(c2.section), order: 'a2' }

    // Round 2 (new root brief) stacks downward below the lowest item on the page by TREE_ROW_GAP at x = 0.
    const lowest = Math.max(
      content.sections.s1.y + content.sections.s1.height,
      content.sections.c1.y + content.sections.c1.height,
      content.sections.c2.y + content.sections.c2.height,
    )
    const r2 = rowInEmptySpace(content, DEFAULT_BOARD_PAGE_ID, [takeSize, takeSize, takeSize, takeSize])
    expect(r2.section.x).toBe(0)
    expect(r2.section.y).toBe(lowest + TREE_ROW_GAP)
  })

  it('invariant: after 3 rounds plus manually moving items, every person-placed item keeps its exact (x, y)', () => {
    const content = blankBoardContent()
    const square = { width: 1080, height: 1080 }

    // Person places a sticky note and an uploaded picture on the board.
    content.notes.personNote = {
      x: 420,
      y: 310,
      width: 240,
      height: 180,
      order: 'a0',
      text: 'Hero copy direction',
    }
    content.pictures.personUpload = {
      name: 'Bottle Packshot',
      x: 5200,
      y: 120,
      width: 800,
      height: 1000,
      order: 'a1',
      assetId: 'asset-bottle',
    }

    // Snapshot original person-placed coordinates.
    const savedNote = { x: content.notes.personNote.x, y: content.notes.personNote.y }
    const savedUpload = { x: content.pictures.personUpload.x, y: content.pictures.personUpload.y }

    // Round 1 (root)
    const r1 = rowInEmptySpace(content, DEFAULT_BOARD_PAGE_ID, [square, square, square, square])
    content.sections.s1 = { title: 'Round 1', ...wholeBox(r1.section), order: 'a2' }
    r1.items.forEach((rect, i) => {
      content.pictures[`r1-${i}`] = {
        name: `Take ${i + 1}`,
        ...wholeBox(rect),
        order: `b${i}`,
        sectionId: 's1',
        ai: { state: 'ready', versions: [] },
      }
    })

    // User manually moves Take 2 out of the way (directly into where a child branch would want to sit!).
    const r1Second = content.pictures['r1-1']
    if (!r1Second) throw new Error('expected r1-1')
    const manualPos = {
      x: content.sections.s1.x + content.sections.s1.width + TREE_COL_GAP + 50,
      y: content.sections.s1.y + 40,
    }
    const movedTake = { ...r1Second, x: manualPos.x, y: manualPos.y, sectionId: undefined }
    content.pictures['r1-1'] = movedTake

    // Round 2 (child branch off s1): must dodge the manually moved picture AND personUpload!
    const r2 = rowAsTreeChild(content, DEFAULT_BOARD_PAGE_ID, content.sections.s1, [square, square, square, square])
    expect(rectsOverlap(r2.section, movedTake)).toBe(false)
    expect(rectsOverlap(r2.section, content.pictures.personUpload)).toBe(false)
    content.sections.s2 = { title: 'More like Take 1', ...wholeBox(r2.section), order: 'a3' }

    // Round 3 (new root brief)
    const r3 = rowInEmptySpace(content, DEFAULT_BOARD_PAGE_ID, [square, square, square, square])
    expect(rectsOverlap(r3.section, content.notes.personNote)).toBe(false)
    expect(rectsOverlap(r3.section, movedTake)).toBe(false)
    expect(rectsOverlap(r3.section, content.sections.s1)).toBe(false)
    expect(rectsOverlap(r3.section, content.sections.s2)).toBe(false)
    content.sections.s3 = { title: 'Round 3', ...wholeBox(r3.section), order: 'a4' }

    // Every single person-placed and manually moved item kept its exact (x, y).
    expect({ x: content.notes.personNote.x, y: content.notes.personNote.y }).toEqual(savedNote)
    expect({ x: content.pictures.personUpload.x, y: content.pictures.personUpload.y }).toEqual(savedUpload)
    expect({ x: content.pictures['r1-1'].x, y: content.pictures['r1-1'].y }).toEqual(manualPos)
  })
})
