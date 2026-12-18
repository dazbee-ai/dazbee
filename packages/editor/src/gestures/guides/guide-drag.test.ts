import { afterEach, describe, expect, it } from 'vitest'

import type { DesignInput, Guide } from '@dazbee/schema'

import { type TestEditor, testEditor } from '../../test-editor.ts'
import { layer, shape } from '../select/test-snap-drag.ts'

/**
 * A square frame at the page's origin holding a dot from 10 to 50 on both axes and a box from 301 to
 * 501 across and 201 to 301 down, and a wide frame beside it; the square's guides as given.
 */
function design(guides?: Guide[], extra: Partial<DesignInput['nodes']> = {}): DesignInput {
  return {
    meta: { designId: 'd', name: 'D' },
    pages: { p1: { name: 'One', order: 'a0' } },
    frames: {
      sq: {
        pageId: 'p1',
        name: 'Square',
        width: 1080,
        height: 1080,
        x: 0,
        y: 0,
        order: 'a0',
        ...(guides && { guides }),
      },
      wide: { pageId: 'p1', name: 'Wide', width: 1200, height: 628, x: 1280, y: 0, order: 'a1' },
    },
    nodes: {
      dot: layer('graphic', 'sq', 'a0', shape(10, 10, 40, 40)),
      box: layer('graphic', 'sq', 'a1', shape(301, 201, 200, 100)),
      ...extra,
    } as DesignInput['nodes'],
  }
}

let ed: TestEditor | undefined

/** The editor on a design, at half size with the page's origin 100 px in from the stage's corner, the rulers shown. */
async function open(given: DesignInput = design(), { rulers = true } = {}) {
  ed = await testEditor(given)
  ed.core.setCamera({ x: 100, y: 100, zoom: 0.5 })
  if (rulers) ed.press('toggleRulers')
  ed.core.redraw()
  return ed
}
/** Where a point of the square is on the stage. */
const at = (x: number, y: number) => ({ x: 100 + x / 2, y: 100 + y / 2 })
/** A frame's guides now. */
const guidesOf = (editor: TestEditor, frameId = 'sq') => editor.core.design().frames[frameId]?.guides

afterEach(() => {
  ed?.end()
  ed = undefined
})

describe('editorGuideDrag', () => {
  describe('a drag out of a ruler', () => {
    it('adds a horizontal guide from the top ruler where it is let go on a frame, as one undo step', async () => {
      const editor = await open()
      editor.mouse.drag({ x: 300, y: 10 }, at(700, 400))
      expect(guidesOf(editor)).toEqual([{ axis: 'y', at: 400 }])
      editor.press('undo')
      expect(guidesOf(editor)).toBeUndefined()
    })

    it('adds nothing let go back on its ruler, and nothing while Escape drops the drag', async () => {
      const editor = await open()
      editor.mouse.drag({ x: 300, y: 10 }, { x: 300, y: 12 })
      editor.mouse.move(300, 10)
      editor.mouse.down()
      editor.mouse.move(...xy(at(700, 400)), { steps: 4 })
      editor.keys.press('Escape')
      editor.mouse.up()
      expect(guidesOf(editor)).toBeUndefined()
      expect(editor.core.canUndo()).toBe(false)
    })
  })

  describe('a drag on a guide', () => {
    it('moves it along its axis, as one undo step, and picks it', async () => {
      const editor = await open(design([{ axis: 'y', at: 400 }]))
      editor.mouse.drag(at(700, 400), at(700, 700))
      expect(guidesOf(editor)).toEqual([{ axis: 'y', at: 700 }])
      expect(editor.modules.guideDrag.selected()).toEqual({ frameId: 'sq', index: 0, axis: 'y', at: 700 })
      editor.press('undo')
      expect(guidesOf(editor)).toEqual([{ axis: 'y', at: 400 }])
    })

    it('with Alt at the press adds a copy and leaves the guide where it is', async () => {
      const editor = await open(design([{ axis: 'x', at: 200 }]))
      editor.mouse.drag(at(200, 700), at(800, 700), { alt: true })
      expect(guidesOf(editor)).toEqual([
        { axis: 'x', at: 200 },
        { axis: 'x', at: 800 },
      ])
    })

    it('removes it let go on its own ruler', async () => {
      const editor = await open(
        design([
          { axis: 'x', at: 200 },
          { axis: 'y', at: 400 },
        ]),
      )
      editor.mouse.drag(at(200, 700), { x: 8, y: 400 })
      expect(guidesOf(editor)).toEqual([{ axis: 'y', at: 400 }])
    })
  })

  describe('a picked guide', () => {
    it('is picked by a click, which lets the layers go; Delete removes it', async () => {
      const editor = await open(
        design([
          { axis: 'y', at: 400 },
          { axis: 'x', at: 200 },
        ]),
      )
      editor.core.select(['dot'])
      editor.mouse.click(...xy(at(700, 400)))
      expect(editor.core.selection()).toEqual([])
      expect(editor.modules.guideDrag.selected()).toMatchObject({ axis: 'y', at: 400 })
      editor.keys.press('Delete')
      expect(guidesOf(editor)).toEqual([{ axis: 'x', at: 200 }])
      expect(editor.modules.guideDrag.selected()).toBeNull()
    })
  })

  it('starts nothing in a tab that may only view', async () => {
    ed = await testEditor(design(), { access: { readOnly: () => true, onChange: () => () => {} } })
    ed.core.setCamera({ x: 100, y: 100, zoom: 0.5 })
    ed.press('toggleRulers')
    ed.mouse.drag({ x: 300, y: 10 }, at(700, 400))
    expect(guidesOf(ed)).toBeUndefined()
  })
})

/** A point as the two numbers the mouse takes. */
function xy(p: { x: number; y: number }): [number, number] {
  return [p.x, p.y]
}
