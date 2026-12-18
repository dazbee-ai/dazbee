import { afterEach, describe, expect, it, vi } from 'vitest'

import type { CanvasKit } from '@dazbee/canvaskit'
import { openSession } from '@dazbee/doc'
import { openTestStore } from '@dazbee/doc/test-store'
import type { Scene, TextLayout } from '@dazbee/renderer'
import { type DesignInput, type Member, parseDesign } from '@dazbee/schema'

import type { Frame } from '../canvas/frames.ts'
import { keyInput } from '../gestures/test-inputs.ts'
import { openTab } from '../open-tab.ts'
import { WORDS } from '../test-actions.ts'
import { type TestEditor, testEditor } from '../test-editor.ts'
import { type MemorySync, memorySync } from '../test-link.ts'
import type { FieldState } from './field-change.ts'
import { editorTyping, TYPING_PAUSE_MS, type TypingDeps } from './typing.ts'

describe('typing', () => {
  const STYLE = { fontFamily: 'Noto Sans', fontSize: 20, color: '#000000FF' }
  const TITLE = { x: 10, y: 10, width: 200, height: 40, text: 'Hello', boxMode: 'fixed' as const, style: STYLE }
  const LABEL = { x: 10, y: 80, width: 20, height: 24, text: 'Hi', boxMode: 'autoWidth' as const, style: STYLE }
  /**
   * One page with a square frame and a wide one, each with its copy of a text in a fixed box and of
   * one that grows with its words, twice as big in the wide frame.
   */
  const DESIGN: DesignInput = {
    meta: { designId: 'd', name: 'D' },
    pages: { p1: { name: 'One', order: 'a0' } },
    frames: {
      sq: { pageId: 'p1', name: 'Square', width: 1080, height: 1080, x: 0, y: 0, order: 'a0' },
      wide: { pageId: 'p1', name: 'Wide', width: 1200, height: 628, x: 1280, y: 0, order: 'a1' },
    },
    nodes: {
      title: { type: 'text', parentId: 'sq', link: 'title', index: 'a0', name: 'Title', props: TITLE },
      label: { type: 'text', parentId: 'sq', link: 'label', index: 'a1', name: 'Label', props: LABEL },
      'wide-title': { type: 'text', parentId: 'wide', link: 'title', index: 'a0', name: 'Title', props: TITLE },
      'wide-label': {
        type: 'text',
        parentId: 'wide',
        link: 'label',
        index: 'a1',
        name: 'Label',
        props: { ...LABEL, style: { ...STYLE, fontSize: 40 } },
      },
    },
  }
  const FRAMES: Frame[] = [
    { id: 'sq', pageId: 'p1', name: 'Square', x: 0, y: 0, width: 1080, height: 1080 },
    { id: 'wide', pageId: 'p1', name: 'Wide', x: 1280, y: 0, width: 1200, height: 628 },
  ]

  /** A key as the keyboard sends it, which records whether the editor took it. */
  function keyEvent(key: string, mods: { mod?: boolean; shift?: boolean; alt?: boolean } = {}) {
    return keyInput('', { key, ctrlKey: mods.mod ?? false, shiftKey: mods.shift ?? false, altKey: mods.alt ?? false })
  }

  /** Typing over the design on a real session, its scenes the document's layers, logging what it tells. */
  function harness() {
    const parsed = parseDesign(DESIGN)
    if (!parsed.success) throw new Error(parsed.errors.join('\n'))
    const store = openTestStore(parsed.design)
    const session = openSession(store)
    const log: string[] = []
    const deps: TypingDeps = {
      ck: {} as CanvasKit,
      store,
      session,
      resources: { bytes: () => ({ fonts: [], fallbackFamilies: [], images: {} }) },
      scenes: {
        shownScene: () =>
          ({
            layers: Object.entries(session.design().nodes).map(([id, node]) => ({ ...node, id, children: [] })),
          }) as unknown as Scene,
        // Half the font size a character, a line 1.2 times it.
        measure: () => (props) => ({
          width: (props.text.length * props.style.fontSize) / 2,
          height: props.style.fontSize * 1.2,
        }),
        // No paragraphs: the arrows step in reading order, and nothing else here reads the layout.
        layout: () => ({ blocks: [] }) as unknown as TextLayout,
        // Nothing is composed in these tests.
        laidOutLayer: () => undefined,
      },
      // Nothing is laid out in these tests, so no box holds a layer in a flow.
      boxes: { drawnHolders: () => undefined },
      frameOf: (key) => FRAMES.find((f) => f.id === key),
      hug: (ids) => log.push(`hug ${ids.join(',')}`),
      textSelectionChanged: () => log.push('text selection'),
      shownChanged: () => log.push('draw'),
    }
    const typing = editorTyping(deps)
    const textOf = (id: string) => {
      const node = session.design().nodes[id]
      return node?.type === 'text' ? node.props.text : undefined
    }
    /** Presses keys in turn. */
    const type = (...keys: string[]) => keys.map((key) => typing.key(keyEvent(key)))
    return { typing, session, log, textOf, type }
  }

  describe('editorTyping', () => {
    describe('start and stop', () => {
      it('makes everything typed until typing stops one undo step', () => {
        const { typing, session, textOf, type } = harness()
        typing.start('title', 'sq', 5)
        type('!', '!', '?')
        expect(textOf('title')).toBe('Hello!!?')
        typing.stop()
        session.undo()
        expect(textOf('title')).toBe('Hello')
        expect(session.canUndo()).toBe(false)
      })

      it('takes away an empty text the text tool made, in the same undo step, and keeps any other', () => {
        const { typing, session, textOf } = harness()
        const { end } = session.beginGesture()
        const id = session.run('node.create', {
          parentId: 'sq',
          layer: { type: 'text', name: 'New', props: { x: 0, y: 0, width: 100, height: 24, text: '', style: STYLE } },
        })
        typing.start(id, 'sq', 0, end, true)
        typing.stop()
        expect(session.design().nodes[id]).toBeUndefined()
        session.run('text.edit', { id: 'title', op: { kind: 'delete', at: 0, length: 5 } })
        typing.start('title', 'sq', 0)
        typing.stop()
        expect(textOf('title')).toBe('')
      })
    })

    describe('styleRange', () => {
      it('styles a range as one undo step of its own, between the typing before and after it', () => {
        const { typing, session, textOf, type } = harness()
        typing.start('title', 'sq', 5)
        type('!')
        typing.selectText({ start: 0, end: 2 })
        expect(typing.styleSelectedText({ fontWeight: 700 })).toBe(true)
        typing.caretTo(6)
        type('?')
        typing.stop()
        const weights = () => {
          const node = session.design().nodes.title
          return node?.type === 'text' ? node.props.runs.map((r) => r.style.fontWeight) : []
        }
        expect(textOf('title')).toBe('Hello!?')
        expect(weights()).toEqual([700])
        session.undo()
        expect(textOf('title')).toBe('Hello!')
        expect(weights()).toEqual([700])
        session.undo()
        expect(weights()).toEqual([])
        session.undo()
        expect(textOf('title')).toBe('Hello')
      })
    })

    describe('key', () => {
      it('types at the caret, deletes either side of it, and breaks lines', () => {
        const { typing, textOf, type } = harness()
        typing.start('title', 'sq', 5)
        type('!')
        expect(textOf('title')).toBe('Hello!')
        type('Backspace', 'Backspace')
        expect(textOf('title')).toBe('Hell')
        typing.caretTo(0)
        type('Delete', 'Enter')
        expect(textOf('title')).toBe('\nell')
      })
    })

    describe('copy, cut and paste', () => {
      it('pastes a payload’s plain text over the range, its line breaks as paragraphs, and says it took it', () => {
        const { typing, textOf, type } = harness()
        expect(typing.paste({ text: 'A' })).toBe(false)
        typing.start('title', 'sq', 0)
        typing.selectText({ start: 0, end: 4 })
        expect(typing.paste({ text: 'A\r\nB' })).toBe(true)
        expect(textOf('title')).toBe('A\nBo')
        type('!')
        expect(textOf('title')).toBe('A\nB!o')
      })
    })
  })
})

describe('typing-variants', () => {
  const HEADLINE: DesignInput = {
    meta: { designId: 'd', name: 'D' },
    pages: { p1: { name: 'One', order: 'a0' } },
    frames: { sq: { pageId: 'p1', name: 'Square', width: 1080, height: 1080, x: 0, y: 0, order: 'a0' } },
    nodes: {
      headline: {
        type: 'text',
        parentId: 'sq',
        link: 'headline',
        index: 'a0',
        name: 'Headline',
        props: {
          x: 80,
          y: 100,
          width: 920,
          height: 160,
          text: 'Fresh roast',
          style: { fontFamily: 'Noto Sans', fontSize: 96, fontWeight: 400, color: '#15121AFF' },
        },
      },
    },
  }

  describe('typing on a var:*-bound text with a variant shown', () => {
    it('writes a Frame override without detaching the binding', async () => {
      const editor = await testEditor(HEADLINE)
      try {
        const { core } = editor
        const frameId = 'sq'
        core.session.run('node.bind', {
          ids: ['headline'],
          property: 'text',
          ref: 'var:product_name',
          value: 'Fallback',
        })
        await core.setVariantVariables({ [frameId]: { 'var:product_name': 'Matcha Latte' } }, [], 'row_1')
        core.redraw()

        core.select(['headline'])
        editor.press('goIn')
        editor.keys.press('End')
        editor.keys.press('!')
        editor.keys.press('Escape')

        const design = core.session.design()
        expect(design.nodes.headline?.bindings?.text).toBe('var:product_name')
        expect(design.nodes.headline?.type === 'text' ? design.nodes.headline.props.text : '').toBe('Fallback')
        expect(design.meta.variants?.frameOverrides?.row_1?.[frameId]?.product_name).toBe('Matcha Latte!')
      } finally {
        editor.end()
      }
    })
  })
})

describe('typing-composition', () => {
  const ANN: Member = { userId: 'ann', workspaceId: 'w1' }
  const BOB: Member = { userId: 'bob', workspaceId: 'w1' }

  let mem: MemorySync
  const editors: TestEditor[] = []
  const closing: (() => Promise<void>)[] = []

  afterEach(async () => {
    for (const e of editors.splice(0)) e.end()
    for (const close of closing.splice(0)) await close()
  })

  /** An editor on a tab of the server in memory, as Ann or Bob. */
  async function editorOn(token: 'ann' | 'bob' = 'ann') {
    const tab = await openTab({
      designId: 'd',
      member: token === 'ann' ? ANN : BOB,
      url: 'ws://s',
      token: () => Promise.resolve(token),
      socket: mem.socket,
      random: () => 0,
    })
    closing.push(() => tab.close())
    const editor = await testEditor(WORDS, { tab })
    editors.push(editor)
    return editor
  }

  /** Lets every message on its way land, and what it set going run. */
  async function settle() {
    for (let n = 0; n < 5; n++) {
      await mem.settle()
      await new Promise((resolve) => setTimeout(resolve, 0))
    }
  }

  /** Waits past the time a tab sends its open step's preview in. */
  async function previewsLand() {
    await new Promise((resolve) => setTimeout(resolve, 80))
    await settle()
  }

  const textOf = (e: TestEditor, id = 'words') => (e.core.design().nodes[id]?.props as { text: string }).text

  /** Goes into the words with the caret at their end. */
  function typingAtEnd(e: TestEditor) {
    e.core.select(['words'])
    e.press('goIn')
    e.keys.press('End')
  }

  /**
   * The field as an input method leaves it, from what it was given: `composed` in place of its
   * selection, the field's caret after it.
   */
  function composedIn(given: FieldState, composed: string): FieldState {
    const value = given.value.slice(0, given.start) + composed + given.value.slice(given.end)
    const caret = given.start + composed.length
    return { value, start: caret, end: caret }
  }

  /**
   * Composes each of `steps` in turn into what the field was given, as an input method does, and
   * commits `commit` (cancels with ''), drawing after each; gives what the field then holds.
   */
  function compose(e: TestEditor, given: FieldState, steps: string[], commit: string) {
    for (const typed of steps) {
      e.core.input.fieldChanged(composedIn(given, typed), typed)
      e.core.redraw()
    }
    const held = composedIn(given, commit)
    e.core.input.fieldChanged(held, null)
    e.core.redraw()
    return held
  }

  /** The field's text for the text being edited, as the stage field takes it; with `start`, typing starts at the words' end first. */
  function fieldOf(e: TestEditor, start = false) {
    if (start) typingAtEnd(e)
    const given = e.core.input.fieldText()
    if (!given) throw new Error('no text is edited')
    return given
  }

  /** The text of a layer as the frame's picture draws it now. */
  const drawnText = (e: TestEditor, id = 'words') =>
    (e.modules.view.previewed().nodes[id]?.props as { text: string }).text

  /** What a tab sent its server of the kinds given. */
  const sentOf = (kinds: string[]) =>
    mem.sockets.flatMap((s) => s.sent).filter((message) => kinds.includes(message.type))

  describe('a composition', () => {
    it('writes, sends and undoes nothing while composing, and types its commit once', async () => {
      mem = memorySync(WORDS)
      const a = await editorOn()
      const b = await editorOn('bob')
      const given = fieldOf(a, true)
      await settle()
      const sentBefore = sentOf(['changes', 'preview']).length
      const design = a.core.session.design()
      const changes = a.core.session.changes()
      for (const typed of ['n', 'ni', 'nih', 'niha', 'nihao']) {
        expect(a.core.input.fieldChanged(composedIn(given, typed), typed)).toBe(true)
        a.core.redraw()
      }
      expect(a.core.session.design()).toBe(design)
      expect(a.core.session.changes()).toBe(changes)
      expect(a.core.session.canUndo()).toBe(false)
      await previewsLand()
      expect(sentOf(['changes', 'preview'])).toHaveLength(sentBefore)
      expect(textOf(b)).toBe('Hello there')

      a.core.input.fieldChanged(composedIn(given, '你好'), null)
      // A late end of the same composition types nothing more.
      a.core.input.fieldChanged(composedIn(given, '你好'), null)
      expect(textOf(a)).toBe('Hello there你好')
      a.keys.press('Escape')
      await settle()
      expect(textOf(b)).toBe('Hello there你好')
    })

    describe('in the typing step', () => {
      afterEach(() => {
        vi.useRealTimers()
      })

      it('makes commits and keys inside the pause one undo step, and a pause while composing writes nothing', async () => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
        const e = await testEditor(WORDS)
        editors.push(e)
        const { session } = e.core
        compose(e, fieldOf(e, true), ['ni'], '你')
        e.keys.press('!')
        compose(e, fieldOf(e), ['hao'], '好')
        compose(e, fieldOf(e), ['ma'], '吗')
        e.keys.press('?')
        const given = fieldOf(e)
        e.core.input.fieldChanged(composedIn(given, 'a'), 'a')
        const changes = session.changes()
        vi.advanceTimersByTime(TYPING_PAUSE_MS)
        expect(session.changes()).toBe(changes)
        compose(e, given, ['a'], '啊')
        expect(textOf(e)).toBe('Hello there你!好吗?啊')
        e.core.stopEditing()
        session.undo()
        expect(textOf(e)).toBe('Hello there你!好吗?')
        session.undo()
        expect(textOf(e)).toBe('Hello there')
        expect(session.canUndo()).toBe(false)
      })
    })

    describe('over a selected range', () => {
      /** Typing in the words, "there" bold and selected, with the field given its text. */
      async function overBoldWord() {
        const e = await testEditor(WORDS)
        editors.push(e)
        typingAtEnd(e)
        e.modules.typing.styleRange({ id: 'words', range: { start: 6, end: 11 } }, { fontWeight: 700 })
        e.modules.typing.selectText({ start: 6, end: 11 })
        const runs = () => (e.core.design().nodes.words?.props as { runs: unknown[] }).runs
        return { e, runs, given: fieldOf(e) }
      }

      it('gives back the text and the range as they were when the input method cancels', async () => {
        const { e, given } = await overBoldWord()
        const design = e.core.session.design()
        compose(e, given, ['wo', 'wom'], '')
        expect(e.core.session.design()).toBe(design)
        expect(drawnText(e)).toBe('Hello there')
        expect(e.modules.typing.selectedText()?.range).toEqual({ start: 6, end: 11 })
        // What the field holds after the cancel still stands for the range.
        e.core.input.fieldChanged({ value: 'Hello x', start: 7, end: 7 }, null)
        expect(textOf(e)).toBe('Hello x')
      })
    })

    describe('with another tab', () => {
      it('keeps an edit the other tab makes before the composition, drawing it where the text moved it', async () => {
        mem = memorySync(WORDS)
        const a = await editorOn()
        const b = await editorOn('bob')
        const given = fieldOf(a, true)
        a.core.input.fieldChanged(composedIn(given, 'nihao'), 'nihao')
        b.core.select(['words'])
        b.press('goIn')
        b.keys.press('Home')
        for (const key of ['H', 'o', 't', ' ']) b.keys.press(key)
        b.keys.press('Escape')
        await settle()
        a.core.redraw()
        expect(drawnText(a)).toBe('Hot Hello therenihao')
        compose(a, given, [], '你好')
        a.keys.press('Escape')
        await settle()
        expect(textOf(a)).toBe('Hot Hello there你好')
        expect(textOf(b)).toBe('Hot Hello there你好')
      })

      it('ends typing with nothing landed when the other tab deletes the text', async () => {
        mem = memorySync(WORDS)
        const a = await editorOn()
        const b = await editorOn('bob')
        const given = fieldOf(a, true)
        a.core.input.fieldChanged(composedIn(given, 'nihao'), 'nihao')
        b.core.select(['words'])
        b.press('delete')
        await settle()
        a.core.redraw()
        expect(a.modules.typing.editing()).toBeNull()
        expect(a.core.input.fieldChanged(composedIn(given, '你好'), null)).toBe(false)
        expect(a.core.design().nodes.words).toBeUndefined()
        expect(a.modules.view.previewed()).toBe(a.modules.view.design())
      })
    })
  })
})
