import { describe, expect, it, vi } from 'vitest'

import { blankBoardContent, type BoardContent } from '@dazbee/schema'

import type { Camera } from '../canvas/camera.ts'
import { createBoardGestures } from './board-gestures.ts'
import type { BoardTool } from './board-layout.ts'

function fixture(): BoardContent {
  const base = blankBoardContent()
  return {
    ...base,
    pictures: {
      t1: {
        name: 'Take 1',
        x: 100,
        y: 100,
        width: 200,
        height: 200,
        order: 'a0',
        pageId: 'p1',
        assetId: 'asset-1',
      },
      t2: {
        name: 'Take 2',
        x: 400,
        y: 100,
        width: 200,
        height: 200,
        order: 'a1',
        pageId: 'p1',
        assetId: 'asset-1',
      },
    },
  }
}

describe('board-gestures', () => {
  it('supports pan, select + drag commit, Shift multi-select, connector drag, and reviewer view-only guard', () => {
    const content = fixture()
    let camera: Camera = { x: 0, y: 0, zoom: 1 }
    let tool: BoardTool = 'select'
    let selected: string[] = []
    let canEdit = true

    const onDragCommit = vi.fn()
    const onCreateConnector = vi.fn()
    const onCreateNote = vi.fn()

    const g = createBoardGestures({
      content: () => content,
      pageId: () => 'p1',
      camera: () => camera,
      viewport: () => ({ width: 1200, height: 800 }),
      tool: () => tool,
      selected: () => selected,
      canEdit: () => canEdit,
      setCamera: (next) => {
        camera = next
      },
      setSelected: (next) => {
        selected = next
      },
      setTool: (next) => {
        tool = next
      },
      onDragPreview: () => {},
      onDragCommit,
      onResizePreview: () => {},
      onResizeCommit: () => {},
      onCreateNote,
      onCreateSection: () => {},
      onCreateConnector,
      onCreateComment: () => {},
      onPickComment: () => {},
      onGestureVisualChange: () => {},
    })

    // Select & drag t1
    g.pointerDown({ screen: { x: 150, y: 150 }, button: 0, shiftKey: false, spaceKey: false })
    expect(selected).toEqual(['t1'])
    g.pointerMove({ x: 200, y: 170 })
    g.pointerUp({ x: 200, y: 170 })
    expect(onDragCommit).toHaveBeenCalledWith(['t1'], 50, 20, false)

    // Shift-click adds t2
    g.pointerDown({ screen: { x: 450, y: 150 }, button: 0, shiftKey: true, spaceKey: false })
    g.pointerUp({ x: 450, y: 150 })
    expect(selected).toEqual(['t1', 't2'])

    // Connector drag from t1 to t2
    tool = 'connector'
    g.pointerDown({ screen: { x: 150, y: 150 }, button: 0, shiftKey: false, spaceKey: false })
    g.pointerMove({ x: 450, y: 150 })
    g.pointerUp({ x: 450, y: 150 })
    expect(onCreateConnector).toHaveBeenCalledWith('t1', 't2')
    expect(tool).toBe('select')

    // Hand pan
    tool = 'hand'
    g.pointerDown({ screen: { x: 100, y: 100 }, button: 0, shiftKey: false, spaceKey: false })
    g.pointerMove({ x: 140, y: 125 })
    g.pointerUp({ x: 140, y: 125 })
    expect(camera).toEqual({ x: 40, y: 25, zoom: 1 })

    // Reviewer cannot create notes or drag items
    canEdit = false
    tool = 'note'
    g.pointerDown({ screen: { x: 200, y: 200 }, button: 0, shiftKey: false, spaceKey: false })
    expect(onCreateNote).not.toHaveBeenCalled()
  })
})

/** Gestures over `content` at zoom 1 with t1 picked, recording what they commit. */
function picked(content: BoardContent, selected: string[] = ['t1']) {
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
  }
  const g = createBoardGestures({
    content: () => content,
    pageId: () => 'p1',
    camera: () => ({ x: 0, y: 0, zoom: 1 }),
    viewport: () => ({ width: 1200, height: 800 }),
    tool: () => 'select',
    selected: () => selected,
    canEdit: () => true,
    setCamera: () => {},
    setSelected: (next) => {
      selected = next
    },
    setTool: () => {},
    onDragPreview: () => {},
    onDragCommit: calls.drag,
    onResizePreview: () => {},
    onResizeCommit: calls.resize,
    onRotatePreview: () => {},
    onRotateCommit: calls.rotate,
    onCreateNote: () => {},
    onCreateSection: () => {},
    onCreateConnector: () => {},
    onCreateComment: () => {},
    onPickComment: () => {},
    onGestureVisualChange: () => {},
  })
  return { g, calls, selected: () => selected }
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

describe('board-gestures moving and resizing', () => {
  it("snaps a moving item's edge to a nearby item's edge and shows the line", () => {
    const { g, calls } = picked(fixture())
    g.pointerDown(press(150, 150))
    // t1's top would land at 103, 3 from t2's top at 100: it snaps there.
    g.pointerMove({ x: 160, y: 153 }, held())
    const mode = g.mode()
    expect(mode.kind === 'drag' && mode.snapLines.some((line) => line.axis === 'y' && line.at === 100)).toBe(true)
    g.pointerUp({ x: 160, y: 153 }, held())
    expect(calls.drag).toHaveBeenCalledWith(['t1'], 10, 0, false)
  })

  it('keeps a Shift-drag in a straight line along the axis it went furthest', () => {
    const { g, calls } = picked(fixture())
    g.pointerDown(press(150, 150))
    g.pointerMove({ x: 150, y: 260 }, held({ shiftKey: true }))
    g.pointerUp({ x: 170, y: 260 }, held({ shiftKey: true }))
    expect(calls.drag).toHaveBeenCalledWith(['t1'], 0, 110, false)
  })

  it('drags every picked item when Shift is held from the press on one of them', () => {
    const { g, calls, selected } = picked(fixture(), ['t1', 't2'])
    g.pointerDown(press(150, 150, { shiftKey: true }))
    g.pointerMove({ x: 150, y: 260 }, held({ shiftKey: true }))
    g.pointerUp({ x: 150, y: 260 }, held({ shiftKey: true }))
    expect(calls.drag).toHaveBeenCalledWith(['t1', 't2'], 0, 110, false)
    expect(selected()).toEqual(['t1', 't2'])
  })

  it('unpicks a picked item on a Shift-click that does not move', () => {
    const { g, calls, selected } = picked(fixture(), ['t1', 't2'])
    g.pointerDown(press(150, 150, { shiftKey: true }))
    g.pointerUp({ x: 150, y: 150 }, held({ shiftKey: true }))
    expect(calls.drag).not.toHaveBeenCalled()
    expect(selected()).toEqual(['t2'])
  })

  it('copies on an Alt-drag', () => {
    const { g, calls } = picked(fixture())
    g.pointerDown(press(150, 150, { altKey: true }))
    g.pointerMove({ x: 150, y: 450 }, held({ altKey: true }))
    g.pointerUp({ x: 150, y: 450 }, held({ altKey: true }))
    expect(calls.drag).toHaveBeenCalledWith(['t1'], 0, 300, true)
  })

  it('resizes the picked picture from its corner, keeping its shape and the opposite corner', () => {
    const content = fixture()
    if (content.pictures.t1) content.pictures.t1 = { ...content.pictures.t1, height: 100 }
    const { g, calls } = picked(content)
    // t1 is 200 by 100 at (100, 100); its south-east corner is at (300, 200).
    g.pointerDown(press(300, 200))
    expect(g.mode().kind).toBe('resize')
    g.pointerMove({ x: 340, y: 210 }, held())
    g.pointerUp({ x: 340, y: 210 }, held())
    expect(calls.resize).toHaveBeenCalledWith('picture', 't1', { x: 100, y: 100, width: 240, height: 120 })
    expect(calls.drag).not.toHaveBeenCalled()
  })

  it("resizes a section's box freely from its corner", () => {
    const content: BoardContent = {
      ...fixture(),
      sections: { s1: { title: 'Picnic', x: 0, y: 0, width: 700, height: 400, order: 'a0', pageId: 'p1' } },
    }
    const { g, calls } = picked(content, ['s1'])
    g.pointerDown(press(0, 0))
    g.pointerMove({ x: 50, y: -30 }, held())
    g.pointerUp({ x: 50, y: -30 }, held())
    expect(calls.resize).toHaveBeenCalledWith('section', 's1', { x: 50, y: -30, width: 650, height: 430 })
  })

  it("doesn't resize a locked item", () => {
    const content = fixture()
    if (content.pictures.t1) content.pictures.t1 = { ...content.pictures.t1, locked: true }
    const { g, calls } = picked(content)
    g.pointerDown(press(300, 300))
    g.pointerMove({ x: 340, y: 340 }, held())
    g.pointerUp({ x: 340, y: 340 }, held())
    expect(calls.resize).not.toHaveBeenCalled()
  })

  it('resizes a text box width from its side edge without scaling font size, and scales font from a corner', () => {
    const content: BoardContent = {
      ...fixture(),
      notes: {
        tx: {
          x: 100,
          y: 100,
          width: 180,
          height: 60,
          scale: 1,
          order: 'a0',
          text: 'Hello world',
          kind: 'text',
          pageId: 'p1',
        },
      },
    }
    const { g, calls } = picked(content, ['tx'])
    // East edge at (280, 130) shows ew-resize cursor and changes width while keeping scale = 1
    expect(g.cursorAt({ x: 280, y: 130 })).toBe('ew-resize')
    g.pointerDown(press(280, 130))
    g.pointerMove({ x: 360, y: 130 }, held())
    g.pointerUp({ x: 360, y: 130 }, held())
    expect(calls.resize).toHaveBeenLastCalledWith('note', 'tx', { x: 100, y: 100, width: 260, height: 60 }, 1)

    // South-east corner at (280, 160) shows nwse-resize cursor and scales font scale proportionally
    expect(g.cursorAt({ x: 280, y: 160 })).toBe('nwse-resize')
    g.pointerDown(press(280, 160))
    g.pointerMove({ x: 460, y: 220 }, held())
    g.pointerUp({ x: 460, y: 220 }, held())
    expect(calls.resize).toHaveBeenLastCalledWith('note', 'tx', { x: 100, y: 100, width: 360, height: 120 }, 2)
  })

  it('rotates a picked picture from outside its corner, showing the rotate cursor and snapping with Shift', () => {
    const content = fixture()
    const { g, calls } = picked(content, ['t1'])
    // t1 is (100, 100) 200x200; just outside SE corner (300, 300) at (312, 312) is the rotate ring
    expect(g.cursorAt({ x: 312, y: 312 })).toContain('data:image/svg+xml')
    g.pointerDown(press(312, 312))
    expect(g.mode().kind).toBe('rotate')
    // Move around centre (200, 200) from +45° to ~+90° (directly below centre) with Shift snapping to 45°
    g.pointerMove({ x: 200, y: 340 }, held({ shiftKey: true }))
    g.pointerUp({ x: 200, y: 340 }, held({ shiftKey: true }))
    expect(calls.rotate).toHaveBeenCalledWith('picture', 't1', 45)
  })
})
