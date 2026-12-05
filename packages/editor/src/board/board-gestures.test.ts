import { describe, expect, it, vi } from 'vitest'

import { blankBoardContent, type BoardContent } from '@dazbee/schema'

import type { Camera } from '../canvas/camera.ts'
import { createBoardGestures } from './board-gestures.ts'
import type { BoardTool } from './board-layout.ts'

function fixture(): BoardContent {
  const base = blankBoardContent()
  return {
    ...base,
    takes: {
      t1: {
        name: 'Take 1',
        x: 100,
        y: 100,
        width: 200,
        height: 200,
        order: 'a0',
        pageId: 'p1',
        state: 'ready',
        versions: [],
      },
      t2: {
        name: 'Take 2',
        x: 400,
        y: 100,
        width: 200,
        height: 200,
        order: 'a1',
        pageId: 'p1',
        state: 'ready',
        versions: [],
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
      onCreateNote,
      onCreateSection: () => {},
      onCreateConnector,
      onCreateComment: () => {},
      onPickComment: () => {},
      onRequestRefUpload: () => {},
      onGestureVisualChange: () => {},
    })

    // Select & drag t1
    g.pointerDown({ screen: { x: 150, y: 150 }, button: 0, shiftKey: false, spaceKey: false })
    expect(selected).toEqual(['t1'])
    g.pointerMove({ x: 200, y: 170 })
    g.pointerUp({ x: 200, y: 170 })
    expect(onDragCommit).toHaveBeenCalledWith(['t1'], 50, 20)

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
