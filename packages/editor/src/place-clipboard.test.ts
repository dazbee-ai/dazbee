import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  type DesignInput,
  FigmaImport,
  framesOf,
  LAYER_CLIPBOARD_TYPE,
  newFramePosition,
  SYNC_LIMITS,
} from '@dazbee/schema'
import { SVG_TYPE } from '@dazbee/svg'

import type { TabAccess } from './core-interface.ts'
import { firstFrameOf, idsOf } from './selection.ts'
import { type TestEditor, testEditor, type TestEditorOptions } from './test-editor.ts'
import { BLUE, harness, remembering, SVG } from './test-place.ts'
import { FILE, frame, LINK, NO_REPORT, PAGES, placedOf, rect, settled } from './test-place-figma.ts'

describe('place-figma', () => {
  let opened: TestEditor[] = []
  afterEach(() => {
    vi.useRealTimers()
    for (const t of opened) t.end()
    opened = []
  })

  /** Opens `design` (the two pages unless given) in the test editor, ended after the test. */
  async function open(options: TestEditorOptions = {}, design: DesignInput = PAGES) {
    const t = await testEditor(design, options)
    opened.push(t)
    return t
  }

  /** The pages, by name, each with its frames' names, places and fills, in the design's order. */
  function pagesOf(t: TestEditor) {
    const design = t.core.design()
    return Object.entries(design.pages)
      .sort(([, a], [, b]) => (a.order < b.order ? -1 : 1))
      .map(([pageId, page]) => [
        page.name,
        framesOf(design, pageId).map(([, f]) => [
          f.name,
          f.x,
          f.y,
          f.width,
          f.height,
          f.fills[0]?.type === 'solid' ? f.fills[0].color : null,
        ]),
      ])
  }

  describe('placeFigma', () => {
    it('adds a file import’s pages at the end, named as in Figma, with their frames where Figma has them, as one undo step undo takes back whole', async () => {
      const t = await open()
      const before = pagesOf(t)
      const { confirmed } = placedOf(await t.core.placeFigma(FILE))
      expect(pagesOf(t)).toEqual([
        ...before,
        [
          'Covers',
          [
            ['Frame 1:1', -200, 40, 400, 300, '#FFCC00FF'],
            ['Frame 1:5', 600, 40, 400, 300, '#FFCC00FF'],
          ],
        ],
        ['Posts', [['Frame 2:1', 0, 0, 400, 300, '#FFCC00FF']]],
      ])
      expect(await settled(confirmed)).toBe('saved')
      expect(t.core.undoName()).toBe('importFigma')
      const placed = t.core.design()
      t.core.perform('undo')
      expect([pagesOf(t), t.core.canUndo()]).toEqual([before, false])
      t.core.perform('redo')
      expect(t.core.design()).toEqual(placed)
    })

    it('maps every Figma node id to the page, frame or layer it became', async () => {
      const t = await open()
      const { ids } = placedOf(await t.core.placeFigma(FILE))
      const design = t.core.design()
      const named = [...ids].map(([figmaId, id]) => [
        figmaId,
        design.pages[id]?.name ?? design.frames[id]?.name ?? design.nodes[id]?.name,
      ])
      expect(named).toEqual(
        expect.arrayContaining([
          ['0:1', 'Covers'],
          ['0:2', 'Posts'],
          ['1:1', 'Frame 1:1'],
          ['1:5', 'Frame 1:5'],
          ['2:1', 'Frame 2:1'],
          ['1:2', 'Card'],
          ['1:3', 'Rect'],
          ['1:4', 'Text'],
          ['2:2', 'Text'],
          ['2:3', 'Text'],
        ]),
      )
      expect(named).toHaveLength(10)
      expect(design.nodes[ids.get('1:3') ?? '']?.parentId).toBe(ids.get('1:2'))
      expect(design.nodes[ids.get('1:2') ?? '']?.parentId).toBe(ids.get('1:1'))
    })

    it('fits autoWidth and autoHeight texts, and the group holding one, inside the step; a fixed text keeps Figma’s size', async () => {
      const t = await open()
      const { ids } = placedOf(await t.core.placeFigma(FILE))
      const props = (figmaId: string) => t.core.design().nodes[ids.get(figmaId) ?? '']?.props
      const wide = props('1:4')
      expect(wide?.width).toBeGreaterThan(200)
      // The group around the text fits it again.
      expect(props('1:2')?.width).toBeGreaterThanOrEqual((wide?.x ?? 0) + (wide?.width ?? 0) - (props('1:2')?.x ?? 0))
      expect([props('2:2')?.width, (props('2:2')?.height ?? 0) > 5]).toEqual([300, true])
      expect([props('2:3')?.width, props('2:3')?.height]).toEqual([77, 33])
      t.core.perform('undo')
      expect(t.core.canUndo()).toBe(false)
    })

    it('puts a frame link’s frame on the shown page by the frame rule', async () => {
      const t = await open()
      const rule = newFramePosition(framesOf(t.core.design(), 'p1').map(([, f]) => f))
      const { ids } = placedOf(await t.core.placeFigma(LINK))
      const placed = t.core.design().frames[ids.get('3:1') ?? '']
      expect([placed?.pageId, placed?.x, placed?.y, ids.get('0:1')]).toEqual(['p1', rule.x, rule.y, 'p1'])
      expect(t.core.design().nodes[ids.get('3:2') ?? '']?.parentId).toBe(ids.get('3:1'))
    })

    it('places nothing past each of the design’s limits, and says which', async () => {
      const t = await open()
      const before = t.core.design()
      const page = (i: number) => ({ name: `P${i}`, figmaId: `p:${i}`, frames: [frame(`f:${i}`, 0, 0, null)] })
      const imports = {
        designPages: { pages: Array.from({ length: SYNC_LIMITS.designPages }, (_, i) => page(i)) },
        designFrames: {
          pages: [
            {
              ...page(0),
              frames: Array.from({ length: SYNC_LIMITS.designFrames }, (_, i) => frame(`f:${i}`, i, 0, null)),
            },
          ],
        },
        designLayers: {
          pages: [
            {
              ...page(0),
              frames: [
                frame(
                  'f:0',
                  0,
                  0,
                  Object.fromEntries(
                    Array.from({ length: SYNC_LIMITS.designLayers }, (_, i) => [`k${i}`, rect('root', 'a0')]),
                  ),
                  Array.from({ length: SYNC_LIMITS.designLayers }, (_, i) => `k${i}`),
                ),
              ],
            },
          ],
        },
        designBytes: {
          pages: [
            {
              ...page(0),
              frames: [
                frame(
                  'f:0',
                  0,
                  0,
                  {
                    long: {
                      ...rect('root', 'a0'),
                      props: {
                        x: 0,
                        y: 0,
                        width: 40,
                        height: 30,
                        shape: { kind: 'path', d: 'M0 0'.repeat(SYNC_LIMITS.designBytes / 4) },
                      },
                    },
                  },
                  ['long'],
                ),
              ],
            },
          ],
        },
      }
      for (const [limit, pages] of Object.entries(imports)) {
        const figma = FigmaImport.parse({ name: 'Big', target: 'pages', report: NO_REPORT, ...pages })
        expect([limit, await t.core.placeFigma(figma)]).toEqual([limit, { placed: false, why: 'limit', limit }])
        expect([t.core.design(), t.core.canUndo()]).toEqual([before, false])
      }
    })

    it('places nothing in an editor that has ended, or in a tab that may only view the design', async () => {
      const viewOnly: TabAccess = { readOnly: () => true, onChange: () => () => {} }
      const viewing = await open({ access: viewOnly })
      expect(await viewing.core.placeFigma(FILE)).toEqual({ placed: false, why: 'viewOnly' })
      const ended = await open()
      const before = ended.core.design()
      ended.end()
      opened = opened.filter((t) => t !== ended)
      expect(await ended.core.placeFigma(FILE)).toEqual({ placed: false, why: 'ended' })
      expect(ended.core.design()).toEqual(before)
    })

    it('waits for a held drag to be let go, then places the import as an undo step of its own', async () => {
      const t = await open()
      vi.useFakeTimers({ toFake: ['setTimeout'] })
      const from = t.core.stagePoint(150, 150)
      t.mouse.move(from.x, from.y)
      t.mouse.down()
      t.mouse.move(from.x + 60, from.y + 30, { steps: 5 })
      const placing = t.core.placeFigma(FILE)
      await vi.advanceTimersByTimeAsync(4_500)
      expect(Object.keys(t.core.design().pages)).toEqual(['p1', 'p2'])
      t.mouse.up()
      await vi.advanceTimersByTimeAsync(100)
      placedOf(await placing)
      expect(Object.keys(t.core.design().pages)).toHaveLength(4)
      t.core.perform('undo')
      expect([Object.keys(t.core.design().pages), t.core.undoName()]).toEqual([['p1', 'p2'], 'move'])
    })
  })
})

describe('place-clipboard', () => {
  describe('editorPlace', () => {
    describe('copy, cut and paste', () => {
      it('copies the selected layers as a payload, as they are, with their link ids and the page and frame they came from', () => {
        const { place, selection, wide } = harness()
        selection.select(['wide-a'], wide.id)
        const payload = place.copy()
        const copied = JSON.parse(payload?.data?.[LAYER_CLIPBOARD_TYPE] ?? '')
        expect(copied).toMatchObject({
          kind: 'dazbee.layers',
          designId: 'd',
          pageId: 'p1',
          frameId: 'wide',
          tree: { roots: ['wide-a'] },
        })
        expect(copied.tree.nodes['wide-a']).toMatchObject({ link: 'a', props: { fills: [BLUE] } })
        expect(payload?.text).toBe('Rect')
      })

      it('cuts the selected layers: given as a copy gives them, then deleted, as one undo step called cut', () => {
        const { place, session, selection, square, log } = harness()
        selection.select(['a'], square.id)
        const copied = place.copy()
        expect(place.cut()).toEqual(copied)
        expect(copied?.text).toBe('Rect')
        expect(log).toEqual(['delete'])
        expect(session.design().nodes.a).toBeUndefined()
        expect(session.undoName()).toBe('cut')
      })

      it('pastes copied layers where they were, in the selection’s frame, selected, as one undo step called paste', () => {
        const { place, session, selection, square, boxOf } = harness()
        selection.select(['a'], square.id)
        const copied = place.copy() ?? {}
        expect(place.paste(copied, () => null)).toBe(true)
        const [pasted] = idsOf(selection.current())
        expect(pasted).toBeDefined()
        expect(pasted).not.toBe('a')
        expect(boxOf(pasted ?? '')).toEqual(boxOf('a'))
        // A new layer in the frame, with a link id of its own.
        expect(session.design().nodes[pasted ?? '']?.parentId).toBe('sq')
        expect(session.design().nodes[pasted ?? '']?.link).not.toBe('a')
        expect(session.undoName()).toBe('paste')
        session.undo()
        expect(session.design().nodes[pasted ?? '']).toBeUndefined()
      })

      it('pastes onto another frame of the page as linked copies, keeping link ids the frame doesn’t hold', () => {
        const { place, session, selection, square, wide } = harness()
        session.run('node.delete', { ids: ['wide-a'] })
        selection.select(['a', 'line'], square.id)
        const copied = place.copy() ?? {}
        selection.select(['wide-words'], wide.id)
        place.paste(copied, () => null)
        const pasted = idsOf(selection.current())
        const links = pasted.map((id) => session.design().nodes[id]?.link)
        // The wide frame lacks the square's first square, so its copy is linked; it holds the line already.
        expect(links[0]).toBe('a')
        expect(links[1]).not.toBe('line')
        expect(pasted.map((id) => session.design().nodes[id]?.parentId)).toEqual(['wide', 'wide'])
        session.undo()
        expect(session.design().nodes[pasted[0] ?? '']).toBeUndefined()
      })

      it('pastes into another frame moved the least that puts the layers inside it, centred along a side they are longer than', () => {
        const { place, session, selection, square, wide, boxOf } = harness()
        // The box sits at 100, 500, 300 by 300: below the wide frame's 628 bottom where it was.
        selection.select(['box'], square.id)
        const box = place.copy() ?? {}
        selection.select(['wide-words'], wide.id)
        place.paste(box, () => null)
        const [moved = ''] = idsOf(selection.current())
        expect(boxOf(moved)).toMatchObject({ x: 100, y: 328, width: 300, height: 300 })
        // What it holds moves with it, by the same step, in the frame's space.
        const [inside = ''] = Object.keys(session.design().nodes).filter(
          (id) => session.design().nodes[id]?.parentId === moved,
        )
        expect(boxOf(inside)).toMatchObject({ x: 0, y: -172 })
        // Taller than the wide frame and off its left: centred top to bottom, and pulled in at the left.
        session.run('node.update', { ids: ['a'], patch: { x: -40, y: 0, height: 700 } })
        selection.select(['a'], square.id)
        const tall = place.copy() ?? {}
        selection.select(['wide-words'], wide.id)
        place.paste(tall, () => null)
        const [fitted = ''] = idsOf(selection.current())
        expect(boxOf(fitted)).toMatchObject({ x: 0, y: -36, width: 100, height: 700 })
      })

      it('pastes centred on the pointer after Mod+Shift+V, and where the layers were after Mod+V', () => {
        const { place, selection, square, boxOf, stage } = harness()
        selection.select(['a'], square.id)
        const copied = place.copy() ?? {}
        place.aimPaste(true)
        place.paste(copied, () => stage(square, 600, 600))
        const [centred] = idsOf(selection.current())
        expect(boxOf(centred ?? '')).toMatchObject({ x: 550, y: 550 })
        place.aimPaste(false)
        place.paste(copied, () => stage(square, 600, 600))
        const [inPlace] = idsOf(selection.current())
        expect(boxOf(inPlace ?? '')).toMatchObject({ x: 100, y: 100 })
      })

      it('pastes SVG markup as layers, brought as plain text or in its own type, centred on the pointer after Mod+Shift+V', async () => {
        const { place, session, selection, square, wide, boxOf, stage } = harness()
        expect(place.paste({ text: SVG }, () => null)).toBe(true)
        await vi.waitFor(() => expect(firstFrameOf(selection.current())).toBe(wide.id))
        const [group] = idsOf(selection.current())
        expect(session.design().nodes[group ?? '']).toMatchObject({ type: 'group', name: 'SVG' })
        selection.select(['a'], square.id)
        place.aimPaste(true)
        expect(place.paste({ data: { [SVG_TYPE]: SVG } }, () => stage(square, 600, 600))).toBe(true)
        await vi.waitFor(() => expect(idsOf(selection.current())).not.toEqual(['a']))
        const [atPointer = ''] = idsOf(selection.current())
        expect(boxOf(atPointer)).toEqual({ x: 550, y: 575, width: 100, height: 50 })
      })

      it('says to add a frame first, and pastes nothing, on a page with no frames', () => {
        const remembered = remembering()
        const copied = harness(false, { remembered })
        copied.selection.select(['a'], copied.square.id)
        const payload = copied.place.copy() ?? {}
        const { place, session, log } = harness(false, { emptyPage: true, remembered })
        expect(place.paste(payload, () => null)).toBe(true)
        expect(log).toEqual(['pasteNeedsFrame'])
        expect(place.paste({ text: SVG }, () => null)).toBe(true)
        expect(place.paste({ text: 'From outside' }, () => null)).toBe(true)
        expect(log).toEqual(['pasteNeedsFrame', 'pasteNeedsFrame', 'pasteNeedsFrame'])
        // Paste in a menu, with the copy kept on this device.
        expect(copied.place.copyLayers()).not.toBeNull()
        expect(place.pasteLayers(() => null)).toBe(false)
        expect(log).toEqual(['pasteNeedsFrame', 'pasteNeedsFrame', 'pasteNeedsFrame', 'pasteNeedsFrame'])
        expect(session.canUndo()).toBe(false)
      })
    })
  })
})
