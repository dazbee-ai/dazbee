import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { WORDS } from '../test-actions.ts'
import { textOf } from '../test-core.ts'
import { testEditor } from '../test-editor.ts'
import { BOX, fake, harness } from './test-overlay.ts'

describe('overlay', () => {
  beforeEach(() => {
    vi.stubGlobal('document', {
      createElement: () => fake(),
      createElementNS: (_ns: string, name: string) => fake(name),
    })
  })
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  describe('editorOverlay', () => {
    describe('draw', () => {
      it('puts an outline over its box in its frame at the camera, turned as the layer is', () => {
        const { overlay, part } = harness({ x: 10, y: 20, zoom: 2, box: { ...BOX, x: 5, y: 5, width: 50, height: 25 } })
        overlay.draw()
        expect(part('selection')?.style).toMatchObject({ left: '20px', top: '30px', width: '100px', height: '50px' })
        expect(part('selection')?.style.transform).toBeUndefined()
        const turned = harness({ box: { ...BOX, rotation: 30 } })
        turned.overlay.draw()
        expect(turned.part('selection')?.style.transform).toBe('rotate(30deg)')
      })

      it("draws each module's parts in order", () => {
        const { overlay, log, drawn } = harness()
        overlay.draw()
        expect(drawn()).toEqual([
          'frame-label',
          'entered',
          'hover',
          'drop-target',
          'selection',
          'selection-size',
          'svg',
          'path-anchor',
          'selection',
          'crop-image',
          'reorder-leave',
          'snap-line',
          'caret',
        ])
        expect(log).toEqual(['replace'])
      })

      it('labels each frame in view over its top with its own name and size, by its id, lit while its layer is selected', () => {
        const { overlay, part } = harness()
        overlay.draw()
        const label = part('frame-label')
        expect(label?.dataset).toEqual({ frame: 'one-sq', active: '' })
        expect(label?.style).toEqual({ left: '8px', top: '76px', width: '1072px' })
        expect(label?.children.map((c) => `${c.className} ${c.textContent}`)).toEqual([
          'frame-title ',
          'frame-size 1080 × 1080',
        ])
      })

      it("draws a selection across frames with its box and handles in the first frame, an outline with none in each other, and every frame's label lit", () => {
        const { overlay, drawn, part, parts } = harness({ copies: ['story-a', 'mpu-a'] })
        overlay.draw()
        expect(part('selection')?.dataset.frame).toBe('one-sq')
        expect(part('selection')?.children.map((c) => `${c.className} ${c.dataset.handle}`)).toEqual(['handle nw'])
        expect(parts('selection-copy').map((p) => p.dataset)).toEqual([
          { frame: 'one-story', count: '1' },
          { frame: 'one-mpu', count: '1' },
        ])
        expect(parts('selection-copy').flatMap((p) => p.children)).toEqual([])
        expect(drawn()).not.toContain('linked-copy')
        expect(parts('frame-label').map((l) => l.dataset)).toEqual([
          { frame: 'one-sq', active: '' },
          { frame: 'one-story', active: '' },
          { frame: 'one-mpu', active: '' },
        ])
      })

      it('gives the selection its handles and size, and leaves them off while text is typed into', () => {
        const shown = harness()
        shown.overlay.draw()
        expect(shown.part('selection')?.dataset).toEqual({ frame: 'one-sq', count: '1', layer: 'a', handles: 'nw' })
        expect(shown.part('selection')?.children.map((h) => `${h.className} ${h.dataset.handle}`)).toEqual([
          'handle nw',
        ])
        expect(shown.part('selection-size')?.textContent).toBe('100 × 100')
        const typing = harness({ editing: { id: 'a', frameId: 'one-sq' } })
        typing.overlay.draw()
        expect(typing.part('selection')?.children).toEqual([])
        expect(typing.drawn()).not.toContain('selection-size')
      })

      describe('the size', () => {
        type Insets = { top: number; right: number; bottom: number; left: number }
        /**
         * Where the size is on the stage, with the page's origin at `x`, `y`: the selection 100 px
         * square from 10 px in (times the zoom), its size 70 px wide; the stage 1000 × 800.
         */
        const sizeAt = ({ insets, ...camera }: { x?: number; y?: number; zoom?: number; insets?: Insets }) => {
          const { overlay, part } = harness({ ...camera, ...(insets && { insets }) })
          overlay.draw()
          return part('selection-size')?.style
        }
        const leftOf = (x: number, insets?: Insets) => sizeAt({ x, ...(insets && { insets }) })?.left

        it('centres under the selection, kept inside the stage by 8 px at either edge', () => {
          expect(leftOf(0)).toBe('25px')
          expect(leftOf(-50)).toBe('8px')
          expect(leftOf(900)).toBe('922px')
        })
      })
    })
  })
})

describe('hidden-shown', () => {
  describe('hiddenShown', () => {
    const rect = (parentId: string, index: string, x: number, y: number, props: Record<string, unknown> = {}) => ({
      type: 'graphic' as const,
      parentId,
      index,
      name: index,
      props: {
        x,
        y,
        width: 100,
        height: 100,
        shape: { kind: 'rect' as const },
        fills: [{ type: 'solid' as const, color: '#FF0000FF' }],
        ...props,
      },
    })
    /** Two frames: a shown square and a hidden one in the first, a hidden group holding a hidden square, and a hidden square in the second. */
    const HIDDEN = {
      meta: { designId: 'd', name: 'D' },
      pages: { p1: { name: 'One', order: 'a0' } },
      frames: {
        sq: { pageId: 'p1', name: 'Square', width: 400, height: 400, x: 0, y: 0, order: 'a0' },
        two: { pageId: 'p1', name: 'Two', width: 400, height: 400, x: 500, y: 0, order: 'a1' },
      },
      nodes: {
        shown: { ...rect('sq', 'a0', 20, 20), link: 'shown' },
        faded: { ...rect('sq', 'a1', 200, 200, { visible: false }), link: 'faded' },
        hiddenGroup: {
          type: 'group' as const,
          parentId: 'sq',
          link: 'hiddenGroup',
          index: 'a2',
          name: 'Group',
          props: { x: 20, y: 250, width: 100, height: 100, visible: false },
        },
        deep: { ...rect('hiddenGroup', 'a0', 20, 250, { visible: false }), link: 'deep' },
        far: { ...rect('two', 'a0', 100, 100, { visible: false }), link: 'far' },
      },
    }
    const idsIn = (layers: readonly { id: string; children: readonly unknown[] }[]): string[] =>
      layers.flatMap((layer) => [layer.id, ...idsIn(layer.children as typeof layers)])

    it('draws every hidden layer on the stage alone: no write, no undo step, and the export and the page picture as they were', async () => {
      const editor = await testEditor(HIDDEN)
      const { core, modules } = editor
      core.redraw()
      const before = { design: core.design(), pixels: core.exportPixels('sq'), page: core.pageThumbnail('p1') }
      const heard: boolean[] = []
      core.onView(() => heard.push(core.hiddenShown()))
      expect(core.hiddenShown()).toBe(false)
      core.setHiddenShown(true)
      core.setHiddenShown(true)
      core.redraw()
      expect(heard).toEqual([true])
      const [sq, two] = core.frames()
      if (!sq || !two) throw new Error('two frames')
      expect(idsIn(modules.scenes.shownScene(sq).layers)).toEqual(['shown', 'faded', 'hiddenGroup', 'deep'])
      expect(idsIn(modules.scenes.shownScene(two).layers)).toEqual(['far'])
      expect(idsIn(modules.scenes.scene(sq).layers)).toEqual(['shown'])
      expect(core.design()).toBe(before.design)
      expect(core.canUndo()).toBe(false)
      expect(Buffer.from(core.exportPixels('sq')).equals(Buffer.from(before.pixels))).toBe(true)
      expect(core.pageThumbnail('p1')).toBe(before.page)
      core.perform('toggleHiddenShown')
      expect([core.hiddenShown(), heard]).toEqual([false, [true, false]])
      editor.end()
    })

    it('lets a faded layer be clicked, marqueed and moved, and it stays hidden; turned off, a click there misses it', async () => {
      const editor = await testEditor(HIDDEN)
      const { core, mouse } = editor
      core.redraw()
      core.setHiddenShown(true)
      core.redraw()
      const on = core.stagePoint(250, 250, 'sq')
      mouse.click(on.x, on.y)
      expect(core.selection()).toEqual(['faded'])
      mouse.drag(on, core.stagePoint(300, 250, 'sq'))
      expect(core.design().nodes.faded?.props).toMatchObject({ x: 250, visible: false })
      core.select([])
      mouse.drag(core.stagePoint(180, 180, 'sq'), core.stagePoint(395, 395, 'sq'))
      expect(core.selection()).toEqual(['faded'])
      core.select([])
      core.setHiddenShown(false)
      core.redraw()
      const moved = core.stagePoint(300, 250, 'sq')
      mouse.click(moved.x, moved.y)
      expect(core.selection()).toEqual([])
      editor.end()
    })

    it('never turns on where the hidden layers may not show, as in a version viewed', async () => {
      const editor = await testEditor(HIDDEN, { hiddenShowable: false })
      const { core } = editor
      expect(core.actionReady('toggleHiddenShown')).toBe(false)
      core.setHiddenShown(true)
      expect(core.perform('toggleHiddenShown')).toBe(false)
      expect(core.hiddenShown()).toBe(false)
      editor.end()
    })

    it('lets a click pick a hidden layer that is faint itself, as it would pick it shown', async () => {
      const faint = rect('sq', 'a1', 200, 200, { visible: false, opacity: 0.3 })
      const editor = await testEditor({
        ...HIDDEN,
        nodes: { shown: HIDDEN.nodes.shown, faint: { ...faint, link: 'faint' } },
      })
      const { core, mouse } = editor
      core.setHiddenShown(true)
      core.redraw()
      const on = core.stagePoint(250, 250, 'sq')
      mouse.click(on.x, on.y)
      expect(core.selection()).toEqual(['faint'])
      editor.end()
    })
  })

  describe('typing in a hidden text', () => {
    it('starts on a double click while hidden layers are shown, and the text stays hidden', async () => {
      const words = WORDS.nodes.words
      if (words?.type !== 'text') throw new Error('no words')
      const editor = await testEditor({
        ...WORDS,
        nodes: { ...WORDS.nodes, words: { ...words, props: { ...words.props, visible: false } } },
      })
      const { core, modules, keys } = editor
      core.setHiddenShown(true)
      core.redraw()
      const on = core.stagePoint(180, 850, 'sq')
      editor.mouse.dblclick(on.x, on.y)
      expect(modules.typing.editing()?.id).toBe('words')
      keys.press('KeyA')
      expect(core.design().nodes.words?.props).toMatchObject({ visible: false })
      expect(textOf(editor)).not.toBe('Hello there')
      editor.end()
    })
  })
})
