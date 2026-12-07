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

describe('stageAfter & closeLink', () => {
  it('keeps identity on camera/viewport-only changes, updates on state changes, and flushes typing before closing link', () => {
    const shown = stageAfter(engine, engine)
    expect(
      stageAfter(shown, { ...engine, camera: { x: 10, y: 4, zoom: 2.5 }, viewport: { width: 900, height: 700 } }),
    ).toBe(shown)
    expect(stageAfter(engine, { ...engine, tool: 'note' }).tool).toBe('note')
    expect(stageAfter(engine, { ...engine, selectedIds: ['n1'] }).selectedIds).toEqual(['n1'])
    expect(stageAfter(engine, { ...engine, pageId: 'p2' }).pageId).toBe('p2')

    const calls: string[] = []
    closeLink({ destroy: () => calls.push('destroy') }, { editNote: (id) => calls.push(`editNote ${String(id)}`) })
    expect(calls).toEqual(['editNote null', 'destroy'])
  })
})
