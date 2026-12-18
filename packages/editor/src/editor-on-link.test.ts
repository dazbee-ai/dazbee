import { afterEach, describe, expect, it } from 'vitest'

import { CommandError, openSession, VIEW_ONLY } from '@dazbee/doc'
import { openTestStore } from '@dazbee/doc/test-store'
import type { Member } from '@dazbee/schema'

import type { TabAccess } from './core-interface.ts'
import { openTab } from './open-tab.ts'
import type { ResourceSources } from './resources.ts'
import { DESIGN, WORDS } from './test-actions.ts'
import { openPhotoPages } from './test-core.ts'
import { type TestEditor, testEditor } from './test-editor.ts'
import { type MemorySync, memorySync } from './test-link.ts'
import { editorViewOnly } from './view-only.ts'

describe('editor-on-link', () => {
  const ANN: Member = { userId: 'ann', workspaceId: 'w1' }
  const VIC: Member = { userId: 'vic', workspaceId: 'w1' }

  let mem: MemorySync
  const editors: TestEditor[] = []
  const closing: (() => Promise<void>)[] = []

  afterEach(async () => {
    for (const e of editors.splice(0)) e.end()
    for (const close of closing.splice(0)) await close()
  })

  /**
   * An editor on a tab of the server in memory, as `token`'s member, or as the member the token it gives
   * names; a dropped connection comes back at once.
   */
  async function editorOn(
    token: string | (() => string | Promise<string>) = 'ann',
    member = ANN,
    sources: ResourceSources = {},
  ) {
    const tab = await openTab({
      designId: 'd',
      member,
      url: 'ws://s',
      token: () => Promise.resolve(typeof token === 'string' ? token : token()),
      socket: mem.socket,
      random: () => 0,
    })
    closing.push(() => tab.close())
    const editor = await testEditor(WORDS, { tab, sources })
    editors.push(editor)
    return Object.assign(editor, { tab })
  }

  /** Lets every message on its way land, and what it set going run. */
  async function settle() {
    for (let n = 0; n < 5; n++) {
      await mem.settle()
      await new Promise((resolve) => setTimeout(resolve, 0))
    }
  }

  /** Waits for the open steps' previews, which a tab sends at most every 33 ms, to reach the other tabs. */
  async function previewsLand() {
    await new Promise((resolve) => setTimeout(resolve, 80))
    await settle()
  }

  /** The middle of layer `id` of the square frame, as a stage point. */
  function middleOf(e: TestEditor, id: string) {
    const box = e.core.design().nodes[id]?.props as { x: number; y: number; width: number; height: number }
    return e.core.stagePoint(box.x + box.width / 2, box.y + box.height / 2, 'sq')
  }

  const textOf = (e: TestEditor, id: string) => (e.core.design().nodes[id]?.props as { text: string }).text
  const xOf = (e: TestEditor, id: string) => (e.core.design().nodes[id]?.props as { x: number }).x

  /**
   * Ann's editor, whose token from `demote` on gives the Reviewer's role, as the API signs it once she is
   * moved down; `demote` then has the server ask for a fresh one, as it does before her token expires.
   */
  async function demotable() {
    let token = 'ann'
    const e = await editorOn(() => token)
    const demote = () => {
      token = 'viewer'
      mem.sockets.at(-1)?.deliver({ type: 'token' })
    }
    return Object.assign(e, { demote })
  }

  /** What the editor told the page that says the tab now only views and its unsaved changes weren't kept. */
  const notKept = (e: TestEditor) =>
    e.told.filter(
      ([notice, detail]) => notice === 'nowViewOnly' || (notice === 'rejected' && detail.reason === 'viewOnly'),
    )

  /** Goes into text `id` with the caret at its end, typing nothing yet. */
  function caretAtEnd(e: TestEditor, id: string) {
    e.core.select([id])
    e.press('goIn')
    e.keys.press('End')
  }

  describe('two editors on one design', () => {
    it("shows a drag in the other tab's design only once it ends (K17), and drawn as a preview while it is open (D7)", async () => {
      mem = memorySync(WORDS)
      const a = await editorOn()
      const b = await editorOn('bob', { userId: 'bob', workspaceId: 'w1' })
      const from = middleOf(a, 'a')
      const before = xOf(b, 'a')
      a.mouse.move(from.x, from.y)
      a.mouse.down()
      a.mouse.move(from.x + 60, from.y, { steps: 6 })
      await previewsLand()
      expect(xOf(a, 'a')).not.toBe(xOf(b, 'a'))
      expect(xOf(b, 'a')).toBe(before)
      // B draws A's open drag: the layer where A has it, in the design B's canvas draws.
      b.core.redraw()
      expect(b.modules.view.previewed().nodes.a?.props.x).toBe(xOf(a, 'a'))
      a.mouse.up()
      await settle()
      expect(xOf(b, 'a')).toBe(xOf(a, 'a'))
      b.core.redraw()
      expect(b.modules.view.previewed()).toBe(b.modules.view.design())
    })

    it('tells the page another tab is typing in the text it starts editing (C47), once a start', async () => {
      mem = memorySync(WORDS)
      const a = await editorOn()
      const b = await editorOn('bob', { userId: 'bob', workspaceId: 'w1' })
      caretAtEnd(a, 'words')
      a.keys.press('!')
      await previewsLand()
      caretAtEnd(b, 'words')
      b.keys.press('?')
      b.keys.press('?')
      const told = () => b.told.filter(([notice]) => notice === 'editingElsewhere')
      expect(told()).toEqual([['editingElsewhere', { name: expect.any(String) }]])
      // Each start tells once, not each key; with A's step landed, a start tells nothing.
      b.keys.press('Escape')
      caretAtEnd(b, 'words')
      expect(told()).toHaveLength(2)
      b.keys.press('Escape')
      a.keys.press('Escape')
      await settle()
      caretAtEnd(b, 'words')
      expect(told()).toHaveLength(2)
    })

    it('moves a waiting caret along with a change from the other tab, and the next key keeps that change (D4)', async () => {
      mem = memorySync(WORDS)
      const a = await editorOn()
      const b = await editorOn('bob', { userId: 'bob', workspaceId: 'w1' })
      caretAtEnd(a, 'words')
      b.core.select(['words'])
      b.press('goIn')
      b.keys.press('Home')
      for (const key of ['H', 'o', 't', ' ']) b.keys.press(key)
      b.keys.press('Escape')
      await settle()
      expect(textOf(a, 'words')).toBe('Hot Hello there')
      a.keys.press('!')
      a.keys.press('Escape')
      await settle()
      expect(textOf(a, 'words')).toBe('Hot Hello there!')
      expect(textOf(b, 'words')).toBe('Hot Hello there!')
    })

    it('changes nothing from a Reviewer’s editor, says View only once, and sends the server nothing', async () => {
      mem = memorySync(WORDS)
      const viewer = await editorOn('viewer', VIC)
      const before = JSON.stringify(viewer.core.design())
      const from = middleOf(viewer, 'a')
      viewer.mouse.drag(from, { x: from.x + 80, y: from.y })
      await settle()
      viewer.core.select(['a'])
      viewer.press('nudgeRight')
      await settle()
      expect(JSON.stringify(viewer.core.design())).toBe(before)
      expect(viewer.told.filter(([kind]) => kind === 'viewOnly')).toEqual([['viewOnly']])
      expect(mem.sockets.flatMap((s) => s.sent).filter((m) => m.type === 'changes')).toEqual([])
    })

    it('says the tab now only views and the typing not yet saved wasn’t kept, when a renewal moves its member down to Reviewer', async () => {
      mem = memorySync(WORDS)
      const a = await demotable()
      caretAtEnd(a, 'words')
      a.keys.press('!')
      a.demote()
      await settle()
      expect(a.core.readOnly()).toBe(true)
      expect(notKept(a)).toHaveLength(1)
      expect(textOf(a, 'words')).toBe('Hello there')
      expect((mem.state().nodes.words as { props: { text: string } }).props.text).toBe('Hello there')
    })
  })
})

describe('view-only', () => {
  function testAccess() {
    let readOnly = false
    let quiet = false
    const listeners = new Set<() => void>()
    const access: TabAccess = {
      readOnly: () => readOnly,
      quiet: () => quiet,
      onChange(listener) {
        listeners.add(listener)
        return () => listeners.delete(listener)
      },
    }
    return {
      access,
      set(to: boolean) {
        readOnly = to
        for (const listener of listeners) listener()
      },
      /** The tab's link ended: it may only view, and the page says why already. */
      end() {
        readOnly = quiet = true
        for (const listener of listeners) listener()
      },
    }
  }

  /** Lets the refused calls end, as the browser's next turn does. */
  const turn = () => new Promise((resolve) => setTimeout(resolve, 0))

  /** An SVG file on the clipboard. */
  const SVG_FILE = {
    name: 'star.svg',
    type: 'image/svg+xml',
    text: () =>
      Promise.resolve(
        '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10"/></svg>',
      ),
    bytes: () => Promise.resolve(new Uint8Array()),
  }

  let editor: TestEditor | undefined
  afterEach(() => editor?.end())

  /** The middle of layer `id` of the square frame, as a stage point. */
  function middleOf(e: TestEditor, id: string) {
    const box = e.core.design().nodes[id]?.props as { x: number; y: number; width: number; height: number }
    return e.core.stagePoint(box.x + box.width / 2, box.y + box.height / 2, 'sq')
  }

  describe('a Reviewer’s editor', () => {
    it('selects with a click, goes into a text, selects in it and copies, with no notice', async () => {
      const { access, set } = testAccess()
      editor = await testEditor(WORDS, { access })
      set(true)
      const { core } = editor
      const on = middleOf(editor, 'words')
      editor.mouse.click(on.x, on.y)
      expect(core.selection()).toEqual(['words'])
      editor.press('goIn')
      editor.keys.press('End')
      editor.keys.press('Shift+ArrowLeft')
      editor.keys.press('Shift+ArrowLeft')
      expect(core.textSelection()).toMatchObject({ id: 'words' })
      expect(editor.clipboard.copy()).toMatchObject({ text: 're' })
      await turn()
      expect(editor.told).toEqual([])
    })

    it('changes nothing for any edit, throws nothing, ends the drag and the typing, and says View only once', async () => {
      const { access, set } = testAccess()
      editor = await testEditor(WORDS, { access })
      const { core } = editor
      // A step to undo, made while the tab could edit.
      core.select(['a'])
      editor.press('nudgeRight')
      const copied = editor.clipboard.copy() ?? {}
      set(true)
      const before = JSON.stringify(core.design())
      const unchanged = () => expect(JSON.stringify(core.design())).toBe(before)

      // A drag past the slop: dropped, with no gesture open after.
      const from = middleOf(editor, 'b')
      editor.mouse.drag(from, { x: from.x + 80, y: from.y + 40 })
      await turn()
      unchanged()
      expect(core.gesturing()).toBe(false)

      // Typing into a text: the first key is refused, and typing ends.
      core.select(['words'])
      editor.press('goIn')
      editor.keys.press('a')
      await turn()
      unchanged()
      expect(core.textSelection()).toBeNull()
      expect(core.gesturing()).toBe(false)

      // Keys, the clipboard, a drop, a font picked, an SVG file and text pasted, the page's own edits, a brand kit change, undo.
      core.select(['a'])
      editor.press('nudgeRight')
      editor.press('flipHorizontal')
      editor.press('delete')
      expect(() => editor?.clipboard.paste(copied)).not.toThrow()
      core.placeImage({ id: 'img', name: 'Photo', width: 10, height: 10 })
      core.select(['words'])
      await core.setFont('Noto Sans', 700)
      editor.clipboard.paste({ files: [SVG_FILE] })
      editor.clipboard.paste({ text: 'From outside' })
      core.setProps(['a'], () => ({ x: 1 }))
      core.renameLayer('a', 'Mine')
      expect(
        core.session.run('page.add', { name: 'Page 2', frame: { name: 'Square', width: 100, height: 100 } }),
      ).toBeUndefined()
      expect(core.session.undo()).toBeUndefined()
      expect(core.session.redo()).toBeUndefined()
      expect(core.session.batch(() => core.session.run('node.rename', { id: 'a', name: 'Batched' }))).toBeUndefined()
      await core.setVariables({ 'brand:heading': 'Noto Sans' })
      editor.press('undo')
      await turn()
      unchanged()
      expect(core.gesturing()).toBe(false)
      expect(editor.told).toEqual([['viewOnly']])
    })

    it('picks a frame whose label is double-clicked, and asks the page to rename nothing', async () => {
      const { access, set } = testAccess()
      editor = await testEditor(DESIGN, { access })
      const { core } = editor
      const renames: string[] = []
      core.onFrameRename((id) => renames.push(id))
      set(true)
      core.renameFrame('sq')
      expect(renames).toEqual([])
      expect(core.pickedFrame()).toBe('sq')
      set(false)
      core.renameFrame('sq')
      expect(renames).toEqual(['sq'])
    })

    it('keeps the picked frame picked when Delete, by its key or perform, is refused', async () => {
      const { access, set } = testAccess()
      editor = await testEditor(DESIGN, { access })
      const { core } = editor
      set(true)
      core.pickFrame('sq')
      editor.press('delete')
      core.perform('delete')
      await turn()
      expect(core.pickedFrame()).toBe('sq')
      expect(core.design().frames.sq).toBeDefined()
    })

    it('takes only the tools that look, and ends a drawing tool, a crop and a path edit once the tab turns to view only', async () => {
      const { access, set } = testAccess()
      editor = await openPhotoPages({ access })
      const { core, modules, mouse } = editor
      const onPhoto = core.stagePoint(250, 440, 'sq')
      mouse.dblclick(onPhoto.x, onPhoto.y)
      expect(modules.selection.cropping()).not.toBeNull()
      editor.press('toolText')
      set(true)
      expect([core.tool(), modules.selection.cropping()]).toEqual(['select', null])
      // The access is told again with nothing changed: what the Reviewer has open stays.
      editor.press('toolHand')
      set(true)
      expect(core.tool()).toBe('hand')
      for (const tool of ['toolText', 'toolRect', 'toolFrame', 'toolPen'] as const) editor.press(tool)
      core.armImage({ id: 'img', name: 'Photo', width: 10, height: 10 })
      expect([core.tool(), core.imageArmed()]).toEqual(['hand', false])
      editor.press('toolSelect')
      // A double click on the photo selects it, and starts no crop; nor does Enter or the Crop item.
      mouse.dblclick(onPhoto.x, onPhoto.y)
      expect([modules.selection.cropping(), core.selection()]).toEqual([null, ['photo']])
      editor.press('goIn')
      expect(modules.selection.cropping()).toBeNull()
      core.perform('editPoints')
      expect(modules.selection.cropping()).toBeNull()
      await turn()
      expect(editor.told).toEqual([])
    })

    it('says View only again only after the tab could edit in between', async () => {
      const { access, set } = testAccess()
      editor = await testEditor(DESIGN, { access })
      const { core } = editor
      set(true)
      core.select(['a'])
      editor.press('nudgeRight')
      await turn()
      editor.press('nudgeRight')
      await turn()
      expect(editor.told).toEqual([['viewOnly']])
      set(false)
      editor.press('nudgeRight')
      expect(core.design().nodes.a?.props).toMatchObject({ x: 101 })
      set(true)
      editor.press('nudgeRight')
      await turn()
      expect(editor.told).toEqual([['viewOnly'], ['viewOnly']])
    })

    it('tells the page whether it may only view and when that changes, and View only once for what the page turns away', async () => {
      const { access, set, end } = testAccess()
      editor = await testEditor(DESIGN, { access })
      const { core } = editor
      const heard: boolean[] = []
      const stop = core.onAccess(() => heard.push(core.readOnly()))
      expect(core.readOnly()).toBe(false)
      set(true)
      expect(heard).toEqual([true])
      core.tellViewOnly()
      core.select(['a'])
      editor.press('nudgeRight')
      await turn()
      // A drop the page turned away and a refused key share the once.
      expect(editor.told).toEqual([['viewOnly']])
      set(false)
      stop()
      set(true)
      expect(heard).toEqual([true, false])
      // A tab whose link ended is never told, though it could edit in between.
      end()
      core.tellViewOnly()
      expect(editor.told).toEqual([['viewOnly']])
    })

    it('changes nothing and says nothing once the link ended, as the page shows why already', async () => {
      const { access, end } = testAccess()
      editor = await testEditor(DESIGN, { access })
      const { core } = editor
      end()
      core.select(['a'])
      editor.press('nudgeRight')
      await turn()
      expect(core.design().nodes.a?.props).toMatchObject({ x: 100 })
      expect(editor.told).toEqual([])
    })
  })

  describe('editorViewOnly’s guard', () => {
    it('ends a refusal, thrown or in a promise, as what it is given, and throws anything else on', async () => {
      const session = openSession(openTestStore())
      const { access } = testAccess()
      const ending = new AbortController()
      const { guard } = editorViewOnly({ session, access, endOpen: () => {}, notify: () => {}, signal: ending.signal })
      const refusal = new CommandError('node.rename', { kind: 'refused', reason: VIEW_ONLY })
      expect(
        guard(() => {
          throw refusal
        }, 'refused')(),
      ).toBe('refused')
      await expect(guard(() => Promise.reject(refusal))()).resolves.toBeUndefined()
      const other = new Error('a bug')
      expect(() =>
        guard(() => {
          throw other
        })(),
      ).toThrow(other)
      await expect(guard(() => Promise.reject(other))()).rejects.toBe(other)
      ending.abort()
      session.destroy()
    })
  })
})
