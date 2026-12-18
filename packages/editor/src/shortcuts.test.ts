import { describe, expect, it } from 'vitest'

import { STEP_NAMES } from '@dazbee/doc'

import { keyInput, keyTarget } from './gestures/test-inputs.ts'
import { editorKeys, type KeysDeps } from './keys.ts'
import {
  keptFromBrowser,
  matchesKey,
  pressFor,
  rightClick,
  SHORTCUT_GROUPS,
  shortcutFor,
  SHORTCUTS,
  shortcutsList,
  type StageAction,
  stepOf,
  viewAction,
} from './shortcuts.ts'

describe('shortcuts', () => {
  const key = (
    key: string,
    code: string,
    mods: { ctrl?: boolean; meta?: boolean; shift?: boolean; alt?: boolean } = {},
  ) => ({
    key,
    code,
    ctrlKey: Boolean(mods.ctrl),
    metaKey: Boolean(mods.meta),
    shiftKey: Boolean(mods.shift),
    altKey: Boolean(mods.alt),
  })

  describe('shortcuts', () => {
    it('match letters by the character typed and other keys by their code, with exact modifiers', () => {
      expect(shortcutFor(key('d', 'KeyD', { ctrl: true }))).toBe('duplicate')
      expect(shortcutFor(key('d', 'KeyD', { meta: true }))).toBe('duplicate')
      expect(shortcutFor(key('d', 'KeyD'))).toBeNull()
      expect(shortcutFor(key('}', 'BracketRight', { ctrl: true, shift: true }))).toBe('bringToFront')
      expect(shortcutFor(key(']', 'BracketRight', { ctrl: true }))).toBe('bringForward')
      expect(shortcutFor(key('!', 'Digit1', { shift: true }))).toBe('zoomToFit')
      expect(shortcutFor(key('ArrowLeft', 'ArrowLeft', { shift: true }))).toBe('nudgeLeftFar')
      expect(shortcutFor(key('Z', 'KeyZ', { ctrl: true, shift: true }))).toBe('redo')
      // With Alt a Mac types another character; the key's place still names it.
      expect(shortcutFor(key('å', 'KeyA', { alt: true }))).toBe('alignLeft')
      expect(shortcutFor(key('H', 'KeyH', { alt: true, shift: true }))).toBe('distributeHorizontal')
      expect(shortcutFor(key('R', 'KeyR', { shift: true }))).toBe('toggleRulers')
    })

    it('give the text styles Ctrl+B, I and U, and Ctrl+Shift+X for strikethrough, ⌘ on a Mac', () => {
      expect(shortcutFor(key('b', 'KeyB', { ctrl: true }))).toBe('bold')
      expect(shortcutFor(key('i', 'KeyI', { meta: true }))).toBe('italic')
      expect(shortcutFor(key('u', 'KeyU', { ctrl: true }))).toBe('underline')
      expect(shortcutFor(key('X', 'KeyX', { ctrl: true, shift: true }))).toBe('strikethrough')
      // Without Ctrl the letters do their own: I opens Assets.
      expect(shortcutFor(key('i', 'KeyI'))).toBe('assets')
      expect(pressFor('strikethrough')).toBe('Control+Shift+KeyX')
    })

    it('give each key one action, the keys kept from the browser too', () => {
      const specs = SHORTCUTS.flatMap((s) => [...s.keys, ...('kept' in s ? s.kept : [])])
      expect(new Set(specs).size).toBe(specs.length)
    })

    it('put every action in a group of the shortcuts list, and name the undo step of each that writes', () => {
      expect(SHORTCUTS.filter((s) => !SHORTCUT_GROUPS.includes(s.group))).toEqual([])
      expect(SHORTCUTS.flatMap((s) => ('step' in s && !STEP_NAMES.includes(s.step) ? [s.action] : []))).toEqual([])
      expect(stepOf('alignLeft')).toBe('align')
      expect(stepOf('distributeVertical')).toBe('distribute')
      expect(stepOf('duplicate')).toBe('duplicate')
      expect(stepOf('nudgeLeftFar')).toBe('move')
      expect(stepOf('cut')).toBe('cut')
      expect(stepOf('paste')).toBe('paste')
      // Actions that change no design have no step: undo, the view, the tools, the selection.
      for (const action of ['undo', 'redo', 'zoomIn', 'toolPen', 'selectAll', 'copy', 'shortcuts'] as const)
        expect(stepOf(action)).toBeNull()
    })
  })

  describe('matchesKey', () => {
    it('matches a letter by the character it types, and with byPlace by its place on any keyboard layout too', () => {
      // Ctrl and the K key type ن on an Arabic keyboard, and ⌘ and it type л on a Russian one.
      const arabic = key('ن', 'KeyK', { ctrl: true })
      const russian = key('л', 'KeyK', { meta: true })
      expect(matchesKey('Mod+K', key('k', 'KeyK', { ctrl: true }))).toBe(true)
      expect(matchesKey('Mod+K', arabic)).toBe(false)
      expect(matchesKey('Mod+K', arabic, { byPlace: true })).toBe(true)
      expect(matchesKey('Mod+K', russian, { byPlace: true })).toBe(true)
      // By its place, still with exactly its modifiers, and only for a letter's key.
      expect(matchesKey('Mod+K', key('ن', 'KeyK'), { byPlace: true })).toBe(false)
      expect(matchesKey('Mod+K', key('ن', 'KeyK', { ctrl: true, shift: true }), { byPlace: true })).toBe(false)
      expect(matchesKey('Mod+K', key('ل', 'KeyG', { ctrl: true }), { byPlace: true })).toBe(false)
      expect(matchesKey('Mod+BracketRight', key('ج', 'BracketRight', { ctrl: true }), { byPlace: true })).toBe(true)
    })
  })

  describe('keptFromBrowser', () => {
    it('keeps Alt with an arrow, the browser’s Back and Forward, from the browser while the stage has the keys', () => {
      for (const code of ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown']) {
        expect(keptFromBrowser(keyInput(code, { altKey: true }))).toBe(true)
        expect(keptFromBrowser(keyInput(code, { altKey: true, shiftKey: true }))).toBe(true)
        expect(keptFromBrowser(keyInput(code))).toBe(false)
        expect(keptFromBrowser(keyInput(code, { altKey: true, target: keyTarget({ stage: false }) }))).toBe(false)
      }
      expect(keptFromBrowser(keyInput('KeyA', { key: 'a', altKey: true }))).toBe(false)
    })
  })

  describe('rightClick', () => {
    it('says a press is the right-click: the right button, or on a Mac the left one with Ctrl', () => {
      expect(rightClick({ button: 2, ctrlKey: false }, false)).toBe(true)
      expect(rightClick({ button: 0, ctrlKey: true }, false)).toBe(false)
      expect(rightClick({ button: 0, ctrlKey: true }, true)).toBe(true)
      expect(rightClick({ button: 0, ctrlKey: false }, true)).toBe(false)
    })
  })

  describe('shortcutsList', () => {
    it('lists every action with a key once, in its group, groups and rows in the table’s order', () => {
      const listed = shortcutsList()
      expect(listed.map(({ group }) => group)).toEqual([...SHORTCUT_GROUPS])
      expect(listed.flatMap(({ rows }) => rows.map((row) => row.action))).toEqual(
        SHORTCUTS.filter((s) => s.keys.length > 0).map((s) => s.action),
      )
      for (const { group, rows } of listed) for (const row of rows) expect(row.group).toBe(group)
    })
  })

  describe('viewAction', () => {
    it('keeps the actions that only look, select, copy or move the view, and none that writes or edits', () => {
      const kept = SHORTCUTS.filter((s) => viewAction(s.action)).map((s) => s.action)
      expect(kept).toEqual([
        'copy',
        'copyPng',
        'selectAll',
        'selectSameFill',
        'selectSameFont',
        'findReplace',
        'deselect',
        'goIn',
        'goOut',
        'nextLayer',
        'previousLayer',
        'selectLayer',
        'copyStyle',
        'toolSelect',
        'toolHand',
        'selectLinkedCopies',
        'playPause',
        'toggleTimeline',
        'stepFrameBack',
        'stepFrameForward',
        'jumpTimelineStart',
        'zoomIn',
        'zoomOut',
        'zoomToFit',
        'zoomToSelection',
        'zoomTo100',
        'toggleRulers',
        'toggleHiddenShown',
        'showVersions',
        'assets',
        'quickActions',
        'shortcuts',
      ])
      for (const s of SHORTCUTS) if ('step' in s) expect(viewAction(s.action)).toBe(false)
    })
  })
})

describe('keys', () => {
  const thrown = new Error('the command could not be applied')

  /**
   * The keys over a pointer that takes Space pressed, and Alt pressed while typing and let go, typing that takes single characters while `editing`, and
   * actions that all run but `refused` and throw `thrown` for those in `throwing`; each logs what it is asked.
   */
  function harness({ editing = false, refused = [] as StageAction[], throwing = [] as StageAction[] } = {}) {
    const log: string[] = []
    const deps: KeysDeps = {
      place: { aimPaste: (atPointer) => log.push(`aim paste${atPointer ? ' at the pointer' : ''}`) },
      typing: {
        editing: () => (editing ? { id: 'words', frameId: 'sq' } : null),
        key: (e) => {
          log.push(`type ${e.key}`)
          return e.key.length === 1
        },
      },
      pointer: {
        keyDown: (e) => {
          log.push(`pointer down ${e.code}`)
          return e.code === 'Space'
        },
        keyUp: (e) => {
          log.push(`pointer up ${e.code}`)
          return e.key === 'Alt'
        },
        followKey: (e) => {
          log.push(`pointer follows ${e.code}`)
          return e.key === 'Alt'
        },
      },
      // No guide picked: every key goes on to the shortcuts.
      guideDrag: { key: () => false },
      perform: (action) => {
        log.push(`perform ${action}`)
        if (throwing.includes(action)) throw thrown
        return !refused.includes(action)
      },
    }
    return { keys: editorKeys(deps), log }
  }

  describe('editorKeys', () => {
    describe('key', () => {
      it('leaves a key pressed in a field to the field, undo and Space too', () => {
        const { keys, log } = harness()
        const field = keyTarget({ field: true, stage: false })
        expect(keys.key(keyInput('KeyZ', { key: 'z', ctrlKey: true, target: field }))).toEqual({ handled: false })
        expect(keys.key(keyInput('Space', { key: ' ', target: field }))).toEqual({ handled: false })
        expect(log).toEqual([])
      })

      it('undoes and redoes from anywhere but a field, in a dialog and while typing too, as its own key', () => {
        for (const target of [
          keyTarget(),
          keyTarget({ dialog: 'modal', stage: false }),
          keyTarget({ toolbarArrow: true }),
        ]) {
          const { keys, log } = harness({ editing: true })
          expect(keys.key(keyInput('KeyZ', { key: 'z', ctrlKey: true, target }))).toEqual({ handled: true })
          expect(keys.key(keyInput('KeyZ', { key: 'Z', ctrlKey: true, shiftKey: true, target }))).toEqual({
            handled: true,
          })
          expect(log).toEqual(['perform undo', 'perform redo'])
        }
      })

      it('leaves the keys pressed in a modal dialog, a popover or a menu to it', () => {
        const { keys, log } = harness()
        const target = keyTarget({ dialog: 'modal', stage: false })
        expect(keys.key(keyInput('Space', { key: ' ', target }))).toEqual({ handled: false })
        expect(keys.key(keyInput('Escape', { target }))).toEqual({ handled: false })
        expect(keys.key(keyInput('KeyR', { key: 'r', target }))).toEqual({ handled: false })
        expect(log).toEqual([])
      })

      it('leaves an arrow in a toolbar and Enter on a button to them, and Tab to the page unless the stage has the keys', () => {
        const { keys, log } = harness()
        expect(keys.key(keyInput('ArrowLeft', { target: keyTarget({ toolbarArrow: true, stage: false }) }))).toEqual({
          handled: false,
        })
        expect(keys.key(keyInput('Enter', { target: keyTarget({ buttonEnter: true, stage: false }) }))).toEqual({
          handled: false,
        })
        const elsewhere = keyTarget({ stage: false })
        expect(keys.key(keyInput('Tab', { target: elsewhere }))).toEqual({ handled: false })
        expect(keys.key(keyInput('Tab', { shiftKey: true, target: elsewhere }))).toEqual({ handled: false })
        expect(log).toEqual([])
        expect(keys.key(keyInput('Tab'))).toEqual({ handled: true })
        expect(keys.key(keyInput('Tab', { shiftKey: true }))).toEqual({ handled: true })
        expect(log).toEqual(['pointer down Tab', 'perform nextLayer', 'pointer down Tab', 'perform previousLayer'])
      })

      it("runs a style key as the editor's own whatever is selected, typing or not, and off the stage too", () => {
        for (const editing of [false, true]) {
          const { keys, log } = harness({ editing, refused: ['bold'] })
          const pressed = keyInput('KeyB', { key: 'b', ctrlKey: true, target: keyTarget({ stage: false }) })
          expect(keys.key(pressed)).toEqual({ handled: true })
          expect(log).toEqual(['perform bold'])
        }
      })

      it("asks the pointer first, then runs the key's action, its own key only when the action ran", () => {
        const { keys, log } = harness({ refused: ['delete'] })
        expect(keys.key(keyInput('Space', { key: ' ' }))).toEqual({ handled: true })
        expect(keys.key(keyInput('KeyR', { key: 'r' }))).toEqual({ handled: true })
        expect(keys.key(keyInput('Delete'))).toEqual({ handled: false })
        expect(keys.key(keyInput('F5'))).toEqual({ handled: false })
        expect(log).toEqual([
          'pointer down Space',
          'pointer down KeyR',
          'perform toolRect',
          'pointer down Delete',
          'perform delete',
          'pointer down F5',
        ])
      })

      it('gives the other keys to the text being typed in, the held keys followed, Space to no pan and none to an action', () => {
        const { keys, log } = harness({ editing: true })
        expect(keys.key(keyInput('KeyR', { key: 'r' }))).toEqual({ handled: true })
        expect(keys.key(keyInput('Space', { key: ' ' }))).toEqual({ handled: true })
        expect(keys.key(keyInput('F5'))).toEqual({ handled: false })
        expect(log).toEqual([
          'pointer follows KeyR',
          'type r',
          'pointer follows Space',
          'type  ',
          'pointer follows F5',
          'type F5',
        ])
      })
    })
  })
})
