import { describe, expect, it, vi } from 'vitest'

import { blankBoardContent, type BoardContent } from '@dazbee/schema'

import type { Camera } from '../canvas/camera.ts'
import { createBoardGestures } from './board-gestures.ts'
import type { BoardTool } from './board-layout.ts'

function fixture(): BoardContent {
  return {
    ...blankBoardContent(),
    pictures: {
      t1: { name: 'Take 1', x: 100, y: 100, width: 200, height: 200, order: 'a0', pageId: 'p1', assetId: 'asset-1' },
      t2: { name: 'Take 2', x: 400, y: 100, width: 200, height: 200, order: 'a1', pageId: 'p1', assetId: 'asset-1' },
    },
  }
}

function setup(content: BoardContent = fixture(), selectedIds: string[] = ['t1']) {
  let camera: Camera = { x: 0, y: 0, zoom: 1 }
  let tool: BoardTool = 'select'
  let selected = [...selectedIds]
  let canEdit = true
  const calls = {
    drag: vi.fn<(ids: readonly string[], dx: number, dy: number, copy: boolean) => void>(),
    resize:
      vi.fn<
        (
          part: string,
          id: string,
          rect: { x: number; y: number; width: number; height: number },
          scale?: number,
        ) => void
      >(),
    rotate: vi.fn<(part: string, id: string, rotation: number) => void>(),
    connector: vi.fn(),
    note: vi.fn(),
    select: vi.fn<(ids: string[]) => void>(),
  }
  const g = createBoardGestures({
    content: () => content,
    pageId: () => 'p1',
    camera: () => camera,
    viewport: () => ({ width: 1200, height: 800 }),
    tool: () => tool,
    selected: () => selected,
    canEdit: () => canEdit,
    setCamera: (next) => (camera = next),
    setSelected: (next) => {
      selected = [...next]
      calls.select(selected)
    },
    setTool: (next) => (tool = next),
    onDragPreview: () => {},
    onDragCommit: calls.drag,
    onResizePreview: () => {},
    onResizeCommit: calls.resize,
    onRotatePreview: () => {},
    onRotateCommit: calls.rotate,
    onCreateNote: calls.note,
    onCreateSection: () => {},
    onCreateConnector: calls.connector,
    onCreateComment: () => {},
    onPickComment: () => {},
    onGestureVisualChange: () => {},
  })
  return {
    g,
    calls,
    camera: () => camera,
    tool: () => tool,
    selected: () => selected,
    setTool: (next: BoardTool) => (tool = next),
    setCanEdit: (next: boolean) => (canEdit = next),
  }
}

const press = (x: number, y: number, keys: { shiftKey?: boolean; altKey?: boolean } = {}) => ({
  screen: { x, y },
  button: 0,
  shiftKey: keys.shiftKey ?? false,
  spaceKey: false,
  altKey: keys.altKey ?? false,
})
const held = (keys: { shiftKey?: boolean; altKey?: boolean } = {}) => ({
  shiftKey: keys.shiftKey ?? false,
  altKey: keys.altKey ?? false,
})

describe('createBoardGestures', () => {
  it('supports select, Shift multi-select/unpick, connector drag, hand pan, and view-only guard', () => {
    const s = setup(fixture(), [])
    s.g.pointerDown(press(150, 150))
    expect(s.selected()).toEqual(['t1'])
    s.g.pointerMove({ x: 200, y: 170 })
    s.g.pointerUp({ x: 200, y: 170 })
    expect(s.calls.drag).toHaveBeenCalledWith(['t1'], 50, 20, false)

    // Shift-click adds t2, Shift-drag moves both, Shift-click without move unpicks t1
    s.g.pointerDown(press(450, 150, { shiftKey: true }))
    s.g.pointerUp({ x: 450, y: 150 }, held({ shiftKey: true }))
    expect(s.selected()).toEqual(['t1', 't2'])
    s.g.pointerDown(press(150, 150, { shiftKey: true }))
    s.g.pointerMove({ x: 150, y: 260 }, held({ shiftKey: true }))
    s.g.pointerUp({ x: 150, y: 260 }, held({ shiftKey: true }))
    expect(s.calls.drag).toHaveBeenLastCalledWith(['t1', 't2'], 0, 110, false)
    s.g.pointerDown(press(150, 150, { shiftKey: true }))
    s.g.pointerUp({ x: 150, y: 150 }, held({ shiftKey: true }))
    expect(s.selected()).toEqual(['t2'])

    // Connector drag resets tool to select
    s.setTool('connector')
    s.g.pointerDown(press(150, 150))
    s.g.pointerMove({ x: 450, y: 150 })
    s.g.pointerUp({ x: 450, y: 150 })
    expect(s.calls.connector).toHaveBeenCalledWith('t1', 't2')
    expect(s.tool()).toBe('select')

    // Hand pan & reviewer guard
    s.setTool('hand')
    s.g.pointerDown(press(100, 100))
    s.g.pointerMove({ x: 140, y: 125 })
    s.g.pointerUp({ x: 140, y: 125 })
    expect(s.camera()).toEqual({ x: 40, y: 25, zoom: 1 })

    s.setCanEdit(false)
    s.setTool('note')
    s.g.pointerDown(press(200, 200))
    expect(s.calls.note).not.toHaveBeenCalled()
  })

  it('snaps dragged edges with snap lines, axis-locks with Shift, and duplicates with Alt', () => {
    const { g, calls } = setup()
    g.pointerDown(press(150, 150))
    g.pointerMove({ x: 160, y: 153 }, held())
    const mode = g.mode()
    expect(mode.kind === 'drag' && mode.snapLines.some((line) => line.axis === 'y' && line.at === 100)).toBe(true)
    g.pointerUp({ x: 160, y: 153 }, held())
    expect(calls.drag).toHaveBeenLastCalledWith(['t1'], 10, 0, false)

    g.pointerDown(press(150, 150))
    g.pointerMove({ x: 150, y: 260 }, held({ shiftKey: true }))
    g.pointerUp({ x: 170, y: 260 }, held({ shiftKey: true }))
    expect(calls.drag).toHaveBeenLastCalledWith(['t1'], 0, 110, false)

    g.pointerDown(press(150, 150, { altKey: true }))
    g.pointerMove({ x: 150, y: 450 }, held({ altKey: true }))
    g.pointerUp({ x: 150, y: 450 }, held({ altKey: true }))
    expect(calls.drag).toHaveBeenLastCalledWith(['t1'], 0, 300, true)
  })

  it('resizes pictures (aspect-locked), sections (free), text boxes (side width vs corner font scale), skips locked, and rotates with Shift snap', () => {
    const content: BoardContent = {
      ...fixture(),
      sections: { s1: { title: 'Picnic', x: 0, y: 0, width: 700, height: 400, order: 'a0', pageId: 'p1' } },
      notes: {
        tx: {
          x: 100,
          y: 100,
          width: 180,
          height: 60,
          scale: 1,
          order: 'a0',
          text: 'Hello',
          kind: 'text',
          pageId: 'p1',
        },
      },
    }
    if (content.pictures.t1) content.pictures.t1.height = 100
    const pic = setup(content, ['t1'])
    pic.g.pointerDown(press(300, 200))
    expect(pic.g.mode().kind).toBe('resize')
    pic.g.pointerMove({ x: 340, y: 210 }, held())
    pic.g.pointerUp({ x: 340, y: 210 }, held())
    expect(pic.calls.resize).toHaveBeenCalledWith('picture', 't1', { x: 100, y: 100, width: 240, height: 120 })
    expect(pic.calls.drag).not.toHaveBeenCalled()

    const sec = setup(content, ['s1'])
    sec.g.pointerDown(press(0, 0))
    sec.g.pointerMove({ x: 50, y: -30 }, held())
    sec.g.pointerUp({ x: 50, y: -30 }, held())
    expect(sec.calls.resize).toHaveBeenCalledWith('section', 's1', { x: 50, y: -30, width: 650, height: 430 })

    const tx = setup(content, ['tx'])
    expect(tx.g.cursorAt({ x: 280, y: 130 })).toBe('ew-resize')
    tx.g.pointerDown(press(280, 130))
    tx.g.pointerMove({ x: 360, y: 130 }, held())
    tx.g.pointerUp({ x: 360, y: 130 }, held())
    expect(tx.calls.resize).toHaveBeenLastCalledWith('note', 'tx', { x: 100, y: 100, width: 260, height: 60 }, 1)
    expect(tx.g.cursorAt({ x: 280, y: 160 })).toBe('nwse-resize')
    tx.g.pointerDown(press(280, 160))
    tx.g.pointerMove({ x: 460, y: 220 }, held())
    tx.g.pointerUp({ x: 460, y: 220 }, held())
    expect(tx.calls.resize).toHaveBeenLastCalledWith('note', 'tx', { x: 100, y: 100, width: 360, height: 120 }, 2)

    // Locked item refuses resize; unlocked picture rotates from outside SE corner with Shift 45° snap
    const locked = fixture()
    if (locked.pictures.t1) locked.pictures.t1.locked = true
    const l = setup(locked, ['t1'])
    l.g.pointerDown(press(300, 300))
    l.g.pointerMove({ x: 340, y: 340 }, held())
    l.g.pointerUp({ x: 340, y: 340 }, held())
    expect(l.calls.resize).not.toHaveBeenCalled()

    const rot = setup(fixture(), ['t1'])
    expect(rot.g.cursorAt({ x: 312, y: 312 })).toContain('data:image/svg+xml')
    rot.g.pointerDown(press(312, 312))
    expect(rot.g.mode().kind).toBe('rotate')
    rot.g.pointerMove({ x: 200, y: 340 }, held({ shiftKey: true }))
    rot.g.pointerUp({ x: 200, y: 340 }, held({ shiftKey: true }))
    expect(rot.calls.rotate).toHaveBeenCalledWith('picture', 't1', 45)
  })

  it('skips drag mode for locked items, deduplicates marquee selection updates, and fast-paths cursorAt', () => {
    const locked = fixture()
    if (locked.pictures.t1) locked.pictures.t1.locked = true
    const l = setup(locked, [])
    l.g.pointerDown(press(150, 150))
    expect(l.selected()).toEqual(['t1'])
    expect(l.g.mode().kind).toBe('idle')
    l.g.pointerMove({ x: 250, y: 250 })
    l.g.pointerUp({ x: 250, y: 250 })
    expect(l.calls.drag).not.toHaveBeenCalled()
    // Shift-clicking a selected locked item still unpicks it without entering drag mode
    l.g.pointerDown(press(150, 150, { shiftKey: true }))
    expect(l.selected()).toEqual([])

    // Marquee only calls setSelected when selection actually changes
    const m = setup(fixture(), [])
    m.g.pointerDown(press(10, 10))
    m.calls.select.mockClear()
    m.g.pointerMove({ x: 20, y: 20 })
    m.g.pointerMove({ x: 30, y: 30 })
    expect(m.calls.select).not.toHaveBeenCalled()
    m.g.pointerMove({ x: 150, y: 150 })
    m.g.pointerMove({ x: 160, y: 160 })
    expect(m.calls.select).toHaveBeenCalledTimes(1)
    expect(m.selected()).toEqual(['t1'])

    // cursorAt skips multi-selection, empty selection, and off-page items
    expect(setup(fixture(), []).g.cursorAt({ x: 300, y: 300 })).toBe('')
    expect(setup(fixture(), ['t1', 't2']).g.cursorAt({ x: 300, y: 300 })).toBe('')
    const otherPage = fixture()
    if (otherPage.pictures.t1) otherPage.pictures.t1.pageId = 'p2'
    expect(setup(otherPage, ['t1']).g.cursorAt({ x: 300, y: 300 })).toBe('')
  })
})
