import { describe, expect, it } from 'vitest'

import type { DesignInput } from '@dazbee/schema'

import { type Frame, pageFrames } from './canvas/frames.ts'
import { testMotion } from './canvas/test-motion.ts'
import { editorView } from './canvas/view.ts'
import type { Remembered } from './clipboard.ts'
import { editorFrameActions } from './frame-actions.ts'
import { sessionOf, testBoxes } from './layers/test-boxes.ts'
import { editorLinkedCopies, linkedMenu } from './linked-copies.ts'
import { editorSelection, idsOf } from './selection.ts'

describe('frame-actions', () => {
  const rect = (parentId: string, index: string, box: { x: number; y: number; width: number; height: number }) => ({
    type: 'graphic' as const,
    parentId,
    index,
    name: 'Rect',
    props: { ...box, shape: { kind: 'rect' as const } },
  })
  /** One page with a square frame holding a square and a row laid out by auto layout, and a wide frame holding a copy of the square. */
  const DESIGN: DesignInput = {
    meta: { designId: 'd', name: 'D' },
    pages: { p1: { name: 'One', order: 'a0' } },
    frames: {
      sq: { pageId: 'p1', name: 'Square', width: 1080, height: 1080, x: 0, y: 0, order: 'a0' },
      wide: { pageId: 'p1', name: 'Wide', width: 1200, height: 628, x: 1280, y: 0, order: 'a1' },
    },
    nodes: {
      a: { ...rect('sq', 'a0', { x: 100, y: 100, width: 100, height: 100 }), link: 'a' },
      row: {
        type: 'box',
        parentId: 'sq',
        link: 'row',
        index: 'a1',
        name: 'Row',
        props: { x: 100, y: 500, width: 300, height: 100, layout: { direction: 'row' } },
      },
      inRow: { ...rect('row', 'a0', { x: 0, y: 0, width: 50, height: 50 }), link: 'inRow' },
      'wide-a': { ...rect('wide', 'a0', { x: 100, y: 100, width: 100, height: 100 }), link: 'a' },
    },
  }

  /** A 1000 × 800 stage under a 60 px row of chrome, with a 300 px panel over its right side. */
  const STAGE = { width: 1000, height: 800 }
  const INSETS = { top: 60, right: 300, bottom: 0, left: 0 }

  /**
   * The frame actions on a real session, selection and view, on STAGE, logging what they ask of the
   * view and the tools, each time they tell that what is shown changed, and each text they fit, which
   * the fit makes 50 tall. `glided` runs the view's glide to its end, giving each step's camera.
   */
  function harness(design: DesignInput = DESIGN) {
    const session = sessionOf(design)
    const frames = pageFrames(session.design(), 'p1').frames
    const [frame, wide] = frames as [Frame, Frame]
    const log: string[] = []
    const selection = editorSelection({ drawn: () => session.design(), frames: () => frames, changed: () => {} })
    const clock = testMotion()
    const view = editorView({ session, onZoom: () => {}, motion: clock.motion })
    view.setViewport({ ...STAGE, dpr: 1 })
    view.setInsets(INSETS)
    const glided = () => clock.runOut(view)
    const frameActions = editorFrameActions({
      session,
      view: {
        page: () => 'p1',
        camera: () => view.camera(),
        showWhole: (area) => {
          log.push(`showWhole ${JSON.stringify(area)}`)
          view.showWhole(area)
        },
      },
      tools: { setTool: (tool) => log.push(`tool ${tool}`) },
      frameName: (width, height) => `Size ${width}×${height}`,
      selection,
      typing: {
        fitText: (id) => {
          log.push(`fit ${id}`)
          const width = session.design().nodes[id]?.props.width ?? 0
          session.run('text.fit', { id, width, height: 50 })
        },
      },
      rename: (item) => log.push(`rename ${item.kind} ${item.id}`),
      shownChanged: () => log.push('overlay'),
    })
    /** The layers whose parent is a frame. */
    const layersOf = (frameId: string) => Object.values(session.design().nodes).filter((n) => n.parentId === frameId)
    return { frameActions, session, selection, frame, wide, log, layersOf, view, glided }
  }

  describe('editorFrameActions', () => {
    describe('addFrame', () => {
      it('adds an empty transparent frame of a size to the shown page, named from its size, past its rightmost frame, picks it and shows it, the select tool back, as one undo step', () => {
        const { frameActions, session, selection, log } = harness()
        selection.select(['a'], 'sq')
        const layers = Object.keys(session.design().nodes).length
        const id = frameActions.addFrame({ width: 300, height: 250 }) ?? ''
        // 200 px past the wide frame, which ends at 2480, its top lined up with the wide frame's.
        expect(session.design().frames[id]).toMatchObject({
          pageId: 'p1',
          name: 'Size 300×250',
          width: 300,
          height: 250,
          x: 2680,
          y: 0,
          fills: [],
        })
        expect(Object.keys(session.design().nodes)).toHaveLength(layers)
        expect(selection.pickedFrame()).toBe(id)
        expect(selection.current()).toBeNull()
        expect(log).toEqual([
          'tool select',
          `showWhole ${JSON.stringify({ x: 2680, y: 0, width: 300, height: 250 })}`,
          'overlay',
        ])
        session.undo()
        expect(session.design().frames[id]).toBeUndefined()
        expect(session.canUndo()).toBe(false)
        session.redo()
        expect(session.design().frames[id]).toMatchObject({ width: 300, height: 250, x: 2680, y: 0 })
      })

      it('adds nothing for a size past the limits, leaving the tool and the picked frame be', () => {
        const { frameActions, session, selection, wide, log } = harness()
        selection.pickFrame(wide.id)
        for (const size of [
          { width: 49, height: 600 },
          { width: 8001, height: 1000 },
          { width: 50, height: 601 },
          { width: 300.5, height: 250 },
        ])
          expect(frameActions.addFrame(size)).toBeNull()
        expect(Object.keys(session.design().frames).sort()).toEqual(['sq', 'wide'])
        expect(selection.pickedFrame()).toBe(wide.id)
        expect(log).toEqual([])
        expect(session.canUndo()).toBe(false)
      })
    })

    describe('addSize', () => {
      it('adds a size of a frame, named as a new frame of its size is, holding linked copies of its layers laid out to fit, and picks it and shows it, as one undo step', () => {
        const { frameActions, session, selection, frame, log, layersOf } = harness()
        selection.pickFrame(frame.id)
        const id = frameActions.addSize(frame.id, { width: 540, height: 1080 }) ?? ''
        expect(session.design().frames[id]).toMatchObject({
          pageId: 'p1',
          name: 'Size 540×1080',
          width: 540,
          height: 1080,
          x: 2680,
        })
        const copies = layersOf(id)
        expect(copies.map((node) => node.link).sort()).toEqual(['a', 'row'])
        // Half as wide: A scales by the smaller ratio about the frame's top left, and keeps to the top left it is near.
        expect(copies.find((node) => node.link === 'a')?.props).toMatchObject({ x: 50, y: 50, width: 50, height: 50 })
        expect(selection.pickedFrame()).toBe(id)
        expect(log).toEqual([
          'tool select',
          `showWhole ${JSON.stringify({ x: 2680, y: 0, width: 540, height: 1080 })}`,
          'overlay',
        ])
        session.undo()
        expect(session.design().frames[id]).toBeUndefined()
        expect(layersOf(id)).toEqual([])
        expect(session.canUndo()).toBe(false)
        session.redo()
        expect(
          layersOf(id)
            .map((node) => node.link)
            .sort(),
        ).toEqual(['a', 'row'])
      })

      /** A text in the square frame, at 72 px unless told another, its link its index. */
      const text = (index: string, box: { x: number; y: number; width: number; height: number }, fontSize = 72) => ({
        type: 'text' as const,
        parentId: 'sq',
        link: index,
        index,
        name: 'Text',
        props: { ...box, text: 'Summer sale', style: { fontFamily: 'Noto Sans', fontSize, color: '#111111FF' } },
      })

      it('fits a text the placing made wider to its words, and only it, in the same undo step', () => {
        const { frameActions, session, frame, log, layersOf } = harness({
          ...DESIGN,
          // The headline is guessed left and right; the tag, small at the top left, left and top.
          nodes: {
            headline: text('a0', { x: 90, y: 260, width: 900, height: 160 }),
            tag: text('a1', { x: 60, y: 60, width: 200, height: 40 }),
          },
        })
        const id = frameActions.addSize(frame.id, { width: 1200, height: 628 }) ?? ''
        const headline = layersOf(id).find((node) => node.link === 'a0')
        const fitted = Object.keys(session.design().nodes).find((key) => session.design().nodes[key] === headline)
        expect(log.filter((line) => line.startsWith('fit'))).toEqual([`fit ${fitted}`])
        expect(headline?.props).toMatchObject({ x: 52.33, width: 1095.33, height: 50 })
        expect(session.undoName()).toBe('addSize')
        session.undo()
        expect(session.design().frames[id]).toBeUndefined()
        expect(session.canUndo()).toBe(false)
      })
    })

    describe('resizeFrame', () => {
      /** The square frame with a layer set to its right edge beside one left at the top left. */
      const RIGHT_SET: DesignInput = {
        ...DESIGN,
        nodes: {
          a: { ...rect('sq', 'a0', { x: 100, y: 100, width: 100, height: 100 }), link: 'a' },
          right: {
            ...rect('sq', 'a1', { x: 880, y: 100, width: 100, height: 100 }),
            link: 'right',
            props: {
              x: 880,
              y: 100,
              width: 100,
              height: 100,
              shape: { kind: 'rect' },
              constraints: { horizontal: 'right', vertical: 'top' },
            },
          },
        },
      }

      it('resizes a frame from its top left, a layer set to its right moving by the growth and one at the left staying, as one undo step called resize', () => {
        const { frameActions, session } = harness(RIGHT_SET)
        expect(frameActions.resizeFrame('sq', { width: 1200, height: 1080 })).toBe(true)
        expect(session.design().frames.sq).toMatchObject({ x: 0, y: 0, width: 1200, height: 1080 })
        expect(session.design().nodes.right?.props).toMatchObject({ x: 1000, y: 100, width: 100 })
        expect(session.design().nodes.a?.props).toMatchObject({ x: 100, y: 100, width: 100 })
        expect(session.undoName()).toBe('resize')
        session.undo()
        expect(session.design().frames.sq).toMatchObject({ width: 1080, height: 1080 })
        expect(session.design().nodes.right?.props).toMatchObject({ x: 880 })
        expect(session.canUndo()).toBe(false)
      })

      it('writes nothing and returns false for a frame gone, a size past the limits or one not whole', () => {
        const { frameActions, session, log } = harness(RIGHT_SET)
        const before = session.design()
        expect(frameActions.resizeFrame('gone', { width: 1200, height: 1080 })).toBe(false)
        for (const size of [
          { width: 49, height: 1080 },
          { width: 8001, height: 1080 },
          { width: 50, height: 601 },
          { width: 1200.5, height: 1080 },
        ])
          expect(frameActions.resizeFrame('sq', size), JSON.stringify(size)).toBe(false)
        expect(session.design()).toBe(before)
        expect(session.canUndo()).toBe(false)
        expect(log).toEqual([])
      })
    })

    describe('showAdded', () => {
      it('picks a frame just added and shows it whole beside the chrome, the select tool back', () => {
        const { frameActions, selection, wide, log } = harness()
        selection.select(['a'], 'sq')
        frameActions.showAdded(wide.id)
        expect(selection.pickedFrame()).toBe(wide.id)
        expect(selection.current()).toBeNull()
        expect(log).toEqual([
          'tool select',
          `showWhole ${JSON.stringify({ x: 1280, y: 0, width: 1200, height: 628 })}`,
          'overlay',
        ])
      })
    })
  })
})

describe('linked-copies', () => {
  const RED = '#E0262BFF'
  const BLUE = '#1F4FE0FF'
  const rect = (parentId: string, link: string, index: string, color = RED) => ({
    type: 'graphic' as const,
    parentId,
    link,
    index,
    name: link,
    props: {
      x: 100,
      y: 100,
      width: 200,
      height: 100,
      shape: { kind: 'rect' as const },
      fills: [{ type: 'solid' as const, color }],
    },
  })
  const words = (parentId: string, link: string, index: string, text: string, fontSize: number) => ({
    type: 'text' as const,
    parentId,
    link,
    index,
    name: link,
    props: {
      x: 100,
      y: 400,
      width: 600,
      height: 100,
      text,
      style: { fontFamily: 'Noto Sans', fontSize, color: '#111111FF' },
    },
  })
  /**
   * A square frame and a wide one linked to it on one page, and a frame linked to neither. The square
   * holds a background, a title with a bold first word and a badge; the wide frame holds copies of
   * the background and of the title, with its own shorter text at half the size.
   */
  const DESIGN: DesignInput = {
    meta: { designId: 'd', name: 'D' },
    pages: { p1: { name: 'One', order: 'a0' } },
    frames: {
      sq: { pageId: 'p1', name: 'Square', width: 1080, height: 1080, x: 0, y: 0, order: 'a0' },
      wide: { pageId: 'p1', name: 'Wide', width: 1200, height: 628, x: 1280, y: 0, order: 'a1' },
      other: { pageId: 'p1', name: 'Other', width: 500, height: 500, x: 2680, y: 0, order: 'a2' },
    },
    nodes: {
      bg: rect('sq', 'bg', 'a0'),
      title: {
        ...words('sq', 'title', 'a1', 'Big sale', 80),
        props: {
          ...words('sq', 'title', 'a1', 'Big sale', 80).props,
          runs: [{ start: 0, end: 3, style: { fontWeight: 800, fontSize: 80 } }],
        },
      },
      badge: { ...rect('sq', 'badge', 'a2', BLUE), props: { ...rect('sq', 'badge', 'a2', BLUE).props, x: 900, y: 40 } },
      'wide-bg': rect('wide', 'bg', 'a0'),
      'wide-title': words('wide', 'title', 'a1', 'Sale', 40),
      'other-bg': rect('other', 'x', 'a0'),
    },
  }

  /** The values kept on a device, held in a map. */
  function remembering(): Remembered {
    const items = new Map<string, string>()
    return { get: (key) => items.get(key) ?? null, set: (key, value) => void items.set(key, value) }
  }

  /** The linked-copy actions on a real session and selection, logging the texts they fit and each time they tell that what is shown changed. */
  function harness(remembered = remembering()) {
    const session = sessionOf(DESIGN)
    const frames = pageFrames(session.design(), 'p1').frames
    const selection = editorSelection({ drawn: () => session.design(), frames: () => frames, changed: () => {} })
    const log: string[] = []
    const linked = editorLinkedCopies({
      session,
      remembered,
      selection,
      typing: { fitText: (id) => log.push(`fit ${id}`) },
      boxes: testBoxes(session, selection, frames),
      resources: { loadFamilies: (families) => families.map(() => undefined) },
      signal: new AbortController().signal,
      shownChanged: () => log.push('overlay'),
    })
    const node = (id: string) => session.design().nodes[id]
    const fill = (id: string) => (node(id)?.props as { fills?: { color: string }[] }).fills?.[0]?.color
    const select = (...ids: string[]) => {
      const frameId = ids[0]?.startsWith('wide') ? 'wide' : ids[0]?.startsWith('other') ? 'other' : 'sq'
      selection.select(ids, frameId)
    }
    return { session, selection, linked, log, node, fill, select }
  }

  describe('editorLinkedCopies', () => {
    it('copies one layer’s style and pastes it on others, as one undo step', () => {
      const { linked, session, select, fill, node } = harness()
      select('bg', 'badge')
      expect(linked.perform('copyStyle')).toBe(false)
      select('badge')
      expect(linked.perform('copyStyle')).toBe(true)
      expect(linked.menu()?.pasteStyle).toBe('hasStyle')
      select('bg', 'title')
      expect(linked.menu()?.pasteStyle).toBe('ready')
      expect(linked.perform('pasteStyle')).toBe(true)
      expect(fill('bg')).toBe(BLUE)
      expect(node('bg')?.props).toMatchObject({ x: 100, width: 200 })
      expect(fill('wide-bg')).toBe(RED)
      session.undo()
      expect(fill('bg')).toBe(RED)
    })

    it('writes the selected layer’s style into every linked copy, as one undo step', () => {
      const { linked, session, select, fill } = harness()
      session.run('node.update', { ids: ['bg'], patch: { fills: [{ type: 'solid', color: BLUE }], visible: true } })
      session.run('node.update', { ids: ['wide-bg'], patch: { visible: false } })
      select('bg')
      expect(linked.perform('styleToLinked')).toBe(true)
      expect(fill('wide-bg')).toBe(BLUE)
      expect(linked.menu()?.style).toBe('copiesHaveStyle')
      expect(linked.perform('styleToLinked')).toBe(false)
      session.undo()
      expect(fill('wide-bg')).toBe(RED)
    })

    it('writes a text’s characters and runs into its copies, run sizes scaled to each copy, refitting them', () => {
      const { linked, session, select, node, log } = harness()
      select('title')
      expect(linked.perform('textToLinked')).toBe(true)
      expect(node('wide-title')?.props).toMatchObject({
        text: 'Big sale',
        runs: [{ start: 0, end: 3, style: { fontWeight: 800, fontSize: 40 } }],
        style: { fontSize: 40 },
      })
      expect(log).toContain('fit wide-title')
      expect(linked.menu()?.text).toBe('copiesHaveText')
      session.undo()
      expect(node('wide-title')?.props).toMatchObject({ text: 'Sale', runs: [] })
    })

    it('copies a layer into the linked frames that lack it, keeping the selection, as one undo step', () => {
      const { linked, session, select, selection } = harness()
      select('badge')
      expect(linked.perform('layerToLinked')).toBe(true)
      const copy = Object.entries(session.design().nodes).find(([, n]) => n.link === 'badge' && n.parentId === 'wide')
      expect(copy).toBeDefined()
      expect(idsOf(selection.current())).toEqual(['badge'])
      expect(linked.menu()?.layer).toBe('everyFrame')
      expect(linked.perform('layerToLinked')).toBe(false)
      session.undo()
      expect(session.design().nodes[copy?.[0] ?? '']).toBeUndefined()
    })

    it('deletes the layer and its copies in all frames but a copy locked against it, as one undo step', () => {
      const { linked, session, select, node, selection } = harness()
      select('bg')
      expect(linked.perform('deleteLinked')).toBe(true)
      expect([node('bg'), node('wide-bg')]).toEqual([undefined, undefined])
      expect(idsOf(selection.current())).toEqual([])
      session.undo()
      expect(node('bg')).toBeDefined()
      expect(node('wide-bg')).toBeDefined()
      session.run('node.lock', { ids: ['wide-bg'], lock: { delete: true } })
      select('bg')
      linked.perform('deleteLinked')
      expect([node('bg'), node('wide-bg')?.link]).toEqual([undefined, 'bg'])
      session.run('node.lock', { ids: ['badge'], lock: { delete: true } })
      select('badge')
      expect(linked.menu()?.delete).toBe('selectionLocked')
      expect(linked.perform('deleteLinked')).toBe(false)
    })

    it('deletes no copy while the selected layer itself is locked against deleting', () => {
      const { linked, session, select, node } = harness()
      session.run('node.lock', { ids: ['bg'], lock: { delete: true } })
      select('bg')
      expect(linked.perform('deleteLinked')).toBe(false)
      expect([node('bg')?.link, node('wide-bg')?.link]).toEqual(['bg', 'bg'])
    })
  })

  describe('linkedMenu', () => {
    it('says what each item would do for the selection, and why one has nothing to do', () => {
      const { session } = harness()
      const design = session.design()
      expect(linkedMenu(design, ['bg'], null)).toEqual({
        frames: 1,
        reach: 1,
        copyStyle: 'ready',
        pasteStyle: 'nothingCopied',
        style: 'copiesHaveStyle',
        text: 'hidden',
        motion: 'copiesHaveMotion',
        layer: 'everyFrame',
        lock: 'lock',
        hide: 'hide',
        delete: 'ready',
        select: 'ready',
      })
      expect(linkedMenu(design, ['title'], null)).toMatchObject({
        style: 'copiesHaveStyle',
        text: 'ready',
        layer: 'everyFrame',
      })
      expect(linkedMenu(design, ['badge'], null)).toMatchObject({ style: 'noCopies', layer: 'ready' })
      expect(linkedMenu(design, ['other-bg'], null)).toMatchObject({
        frames: 0,
        reach: 0,
        style: 'noCopies',
        layer: 'noFrames',
      })
      expect(linkedMenu(design, ['bg', 'badge'], null)).toMatchObject({ copyStyle: 'several', layer: 'ready' })
    })
  })
})
