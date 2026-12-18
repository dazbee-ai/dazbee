import { afterEach, describe, expect, it, vi } from 'vitest'

import type { DesignInput } from '@dazbee/schema'

import type { TabAccess } from '../core-interface.ts'
import { type TestEditor, testEditor, type TestEditorOptions } from '../test-editor.ts'
import { ALPHA_CUT } from './colour-pick.ts'
import { DESIGN, edgeOf, escape, exported, finger, heldSampler, middle } from './test-colour-pick.ts'
import { JAPANESE_ESCAPE_CHROME_WINDOWS, PINYIN_CHROME_WINDOWS } from './test-input-methods.ts'
import { GBOARD_AUTOCORRECT, IOS_AUTOCORRECT } from './test-keyboards-and-dictation.ts'
import { bareField, endStandIns, fire, page, typingWith } from './test-stage-field.ts'

describe('stage-field', () => {
  afterEach(endStandIns)

  describe('editorStageField', () => {
    for (const sequence of [
      PINYIN_CHROME_WINDOWS,
      JAPANESE_ESCAPE_CHROME_WINDOWS,
      GBOARD_AUTOCORRECT,
      IOS_AUTOCORRECT,
    ]) {
      it(`types ${sequence.name} once, and gives the field no text while composing`, async () => {
        const { field, replay, typed } = await typingWith(sequence.start)
        replay(sequence)
        expect(field.forced).toEqual([])
        expect(typed()).toBe(sequence.typed)
      })
    }

    it('makes one undo step of what an input method typed, and redoes it', async () => {
      const { e, replay, words } = await typingWith(PINYIN_CHROME_WINDOWS.start)
      replay(PINYIN_CHROME_WINDOWS)
      e.core.stopEditing()
      e.core.session.undo()
      expect(words()).toBe('Hello there')
      e.core.session.redo()
      expect(words()).toBe('Hello there你好')
    })

    it('is given the selected word back once the input method cancels over it', async () => {
      const { replay, fieldNow } = await typingWith(JAPANESE_ESCAPE_CHROME_WINDOWS.start)
      replay(JAPANESE_ESCAPE_CHROME_WINDOWS)
      expect(fieldNow()).toBe('Hello [there]')
    })

    it('cancels the browser’s own undo and redo, and gives the field its text again after one made anyway', async () => {
      const { send, frame, typed, fieldNow } = await typingWith('Hello [there]')
      send({ type: 'beforeinput', inputType: 'insertText', data: '!', cancelable: true, field: 'Hello [there]' })
      send({ type: 'input', inputType: 'insertText', data: '!', field: 'Hello !|' })
      const undo = { inputType: 'historyUndo', data: null, cancelable: true, prevented: true } as const
      send({ type: 'beforeinput', ...undo, field: 'Hello !|' })
      send({ type: 'beforeinput', ...undo, inputType: 'historyRedo', field: 'Hello !|' })
      send({ type: 'input', inputType: 'historyUndo', data: null, field: 'Hello [there]' })
      frame()
      expect(fieldNow()).toBe('Hello !|')
      expect(typed()).toBe('Hello !|')
    })

    it('commits the composition where it was composed before a press on the stage moves the caret', async () => {
      const { field, overlay, send, around, typed } = await typingWith('Hello there|')
      for (const event of PINYIN_CHROME_WINDOWS.events.slice(0, 12)) send(around(event))
      fire(page.window, 'pointerdown', { pointerType: 'mouse', target: overlay })
      expect(field.forced).toEqual([])
      expect(page.document.activeElement).toBe(field)
      expect(typed()).toBe('Hello thereni|')
    })

    it('deletes nothing while an input method composes, on a bare page', () => {
      const { sent, fire } = bareField()
      fire('compositionstart')
      expect(fire('beforeinput', { inputType: 'deleteContentBackward', cancelable: true })).toBe(true)
      expect(sent).toEqual([])
    })
  })
})

describe('colour-pick', () => {
  let editor: TestEditor | undefined
  afterEach(() => {
    editor?.end()
    editor = undefined
    vi.useRealTimers()
  })

  async function open(design: DesignInput = DESIGN, options: TestEditorOptions = {}) {
    editor = await testEditor(design, options)
    return editor
  }

  /** Waits until what picking shows is in a state. */
  async function shows(e: TestEditor, state: string) {
    await vi.waitFor(() => expect(e.modules.colourPick.shown()?.state).toBe(state))
  }

  /** Lets the asks the core made reach the sampler. */
  const turn = () => new Promise((resolve) => setTimeout(resolve, 0))

  describe('pickColour', () => {
    it('picks the 1x export’s pixel under a click, flat or on an edge, at any zoom, and ends picking with no step', async () => {
      const e = await open()
      const told: boolean[] = []
      e.core.onPicking((on) => told.push(on))
      const edge = edgeOf(e.core.exportPixels('sq'), 400, 300)
      for (const [zoom, x, y] of [
        [1, 60, 50],
        [0.37, 60, 50],
        [4, ...edge],
        [0.37, ...edge],
      ] as const) {
        e.core.zoomTo(zoom)
        const at = middle(e, 'sq', x, y)
        const picked = e.core.pickColour()
        expect(e.core.picking()).toBe(true)
        e.mouse.click(at.x, at.y)
        expect(await picked).toBe(exported(e, 'sq', x, y).hex)
        expect(e.core.picking()).toBe(false)
      }
      // The edge's pixel is neither the blue nor the white either side of it.
      expect(['#FFFFFF', '#1E50E0']).not.toContain(exported(e, 'sq', ...edge).hex)
      expect(told).toEqual([true, false, true, false, true, false, true, false])
      expect(e.core.canUndo()).toBe(false)
      expect(e.core.selection()).toEqual([])
    })

    it('picks nothing off every frame, on a pixel too clear, or on a frame too big to draw, and picking stays on', async () => {
      const { sampler, asks } = heldSampler()
      const e = await open(DESIGN, { sampler })
      e.core.zoomTo(0.5)
      const picked = e.core.pickColour()
      let outcome: string | null | undefined
      void picked.then((hex) => (outcome = hex))
      // Between the frames.
      const between = middle(e, 'sq', 450, 50)
      e.mouse.click(between.x, between.y)
      expect(e.modules.colourPick.shown()?.state).toBe('outside')
      // The clear frame, on its faint square and off it.
      for (const [x, y] of [
        [100, 100],
        [10, 10],
      ] as const) {
        const at = middle(e, 'clear', x, y)
        e.mouse.click(at.x, at.y)
        await turn()
        asks.at(-1)?.draw()
        await shows(e, 'clear')
        expect(exported(e, 'clear', x, y).alpha).toBeLessThan(ALPHA_CUT)
      }
      expect(exported(e, 'clear', 100, 100).alpha).toBeGreaterThan(0)
      // The frame past the export's limits is never drawn.
      const wide = middle(e, 'wide', 100, 50)
      e.mouse.click(wide.x, wide.y)
      await turn()
      expect(e.modules.colourPick.shown()?.state).toBe('tooBig')
      expect(asks.map((ask) => ask.frameId)).toEqual(['clear'])
      expect(e.told).toEqual([['pickTooBig']])
      expect(e.core.picking()).toBe(true)
      expect(outcome).toBeUndefined()
      const sq = middle(e, 'sq', 60, 50)
      e.mouse.click(sq.x, sq.y)
      await turn()
      asks.at(-1)?.draw()
      expect(await picked).toBe('#E0301E')
    })

    it('ends with none on Esc, stopPicking, or a second start, leaving the open pop-up’s keys alone and no step', async () => {
      const e = await open()
      const first = e.core.pickColour()
      expect(e.keys.down('Escape')).toEqual({ handled: true })
      e.keys.up('Escape')
      expect(await first).toBeNull()
      expect(e.core.picking()).toBe(false)
      // Esc with nothing picking is the stage's as before: it is not taken here.
      expect(e.core.input.cancelOnEscape({ ...escape(), type: 'keydown' })).toBe(false)

      const second = e.core.pickColour()
      e.core.stopPicking()
      expect(await second).toBeNull()

      const third = e.core.pickColour()
      const fourth = e.core.pickColour()
      expect(await third).toBeNull()
      expect(e.core.picking()).toBe(true)
      const at = middle(e, 'other', 10, 10)
      e.mouse.click(at.x, at.y)
      expect(await fourth).toBe('#FFCC00')
      expect(e.core.canUndo()).toBe(false)
    })

    it('picks where a finger lifts, after a tap or a drag, but not after a second finger or a cancelled touch', async () => {
      const e = await open()
      e.core.zoomTo(1)
      const tapped = e.core.pickColour()
      const red = middle(e, 'sq', 60, 50)
      finger(e, 'pointerdown', red)
      finger(e, 'pointerup', red)
      finger(e, 'click', red)
      expect(await tapped).toBe('#E0301E')

      const dragged = e.core.pickColour()
      let outcome: string | null | undefined
      void dragged.then((hex) => (outcome = hex))
      // A second finger down: the press picks nothing as either lifts.
      finger(e, 'pointerdown', red)
      finger(e, 'pointerdown', middle(e, 'sq', 300, 250))
      finger(e, 'pointerup', red)
      finger(e, 'pointerup', red)
      // A cancelled touch picks nothing.
      finger(e, 'pointerdown', red)
      finger(e, 'pointercancel', red)
      await turn()
      await turn()
      expect(outcome).toBeUndefined()
      expect(e.core.picking()).toBe(true)
      // A drag from the red to the white, lifted there.
      finger(e, 'pointerdown', red)
      finger(e, 'pointermove', middle(e, 'sq', 150, 50))
      expect(e.modules.colourPick.shown()).toMatchObject({ pointerType: 'touch' })
      const white = middle(e, 'sq', 160, 20)
      finger(e, 'pointermove', white)
      finger(e, 'pointerup', white)
      expect(await dragged).toBe('#FFFFFF')
      expect(e.core.selection()).toEqual([])
    })

    it('ends with none when what draws the frames fails, and tells the page', async () => {
      const { sampler, asks } = heldSampler()
      const e = await open(DESIGN, { sampler })
      const picked = e.core.pickColour()
      const at = middle(e, 'sq', 60, 50)
      e.mouse.move(at.x, at.y)
      await turn()
      asks[0]?.fail()
      expect(await picked).toBeNull()
      expect(e.told).toEqual([['pickFailed']])
      expect(e.core.picking()).toBe(false)
    })

    // Each pick draws the frame once, decoding the 24-million-pixel photo: seconds while every file runs at once.
    it('refuses a Reviewer’s start, saying View only', async () => {
      const access: TabAccess = { readOnly: () => true, onChange: () => () => {} }
      const e = await open(DESIGN, { access })
      expect(await e.core.pickColour()).toBeNull()
      expect(e.core.picking()).toBe(false)
      expect(e.told).toEqual([['viewOnly']])
    })
  })
})
