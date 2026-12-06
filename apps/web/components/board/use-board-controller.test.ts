import { describe, expect, it } from 'vitest'

import type { BoardEngineSnapshot } from '@dazbee/editor/board'

import { closeLink, stageAfter } from './use-board-controller.ts'

const engine: BoardEngineSnapshot = {
  pageId: 'p1',
  camera: { x: 0, y: 0, zoom: 1 },
  viewport: { width: 1200, height: 800 },
  tool: 'select',
  selectedIds: [],
  ready: true,
  error: null,
  dragOffset: null,
}

describe('stageAfter', () => {
  it('keeps the stage the same object when only the camera moved, so a zoom renders no stage', () => {
    const shown = stageAfter(engine, engine)
    const zoomed = { ...engine, camera: { x: 10, y: 4, zoom: 2.5 }, viewport: { width: 900, height: 700 } }
    expect(stageAfter(shown, zoomed)).toBe(shown)
  })

  it('takes the new stage when what it shows changed', () => {
    expect(stageAfter(engine, { ...engine, tool: 'note' })).toMatchObject({ tool: 'note' })
    const picked = { ...engine, selectedIds: ['n1'] }
    expect(stageAfter(engine, picked).selectedIds).toEqual(['n1'])
    expect(stageAfter(engine, { ...engine, pageId: 'p2' }).pageId).toBe('p2')
  })
})

describe('closeLink', () => {
  it('writes the open typing session through the link before closing it', () => {
    const calls: string[] = []
    const link = { destroy: () => calls.push('destroy') }
    const engine = { editNote: (id: string | null) => calls.push(`editNote ${String(id)}`) }
    closeLink(link, engine)
    expect(calls).toEqual(['editNote null', 'destroy'])
  })
})
