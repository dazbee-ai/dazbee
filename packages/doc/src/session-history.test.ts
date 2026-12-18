// Undo/redo history through a session: no-op step skipping, restored-value undo/redo, step names,
// onHistory timing, and a two-tab randomized step/undo/redo walk.
import { describe, expect, it } from 'vitest'

import type { Design } from '@dazbee/schema'

import type { StepName } from './commands/step-names.ts'
import { CommandFault, type Session } from './session.ts'
import { readDesign } from './store.ts'
import { registerBuggyCommands } from './test-commands.ts'
import { badge, kindsDesign, openTestSession } from './test-design.ts'
import { openTestStore, twoTabs } from './test-store.ts'

const names = (session: Session) => [session.undoName(), session.redoName()]

describe('undo and redo history', () => {
  registerBuggyCommands()

  it('skips no-op gestures (typed-and-erased or created-and-deleted) in one press, even with observers', () => {
    const store = openTestStore()
    const session = openTestSession(store)
    const before = readDesign(store)
    session.run('node.update', { ids: ['box'], patch: { x: 500 } })

    const typing = session.beginGesture()
    session.run('text.edit', { id: 'headline', op: { kind: 'insert', at: 0, text: 'a' } })
    session.run('text.edit', { id: 'headline', op: { kind: 'delete', at: 0, length: 1 } })
    typing.end()

    const added = session.beginGesture()
    const made = session.run('node.create', { parentId: 'sq', layer: badge })
    session.run('node.delete', { ids: [made] })
    added.end()

    store.onChange(() => void session.design().nodes.box)
    session.undo()
    expect(readDesign(store)).toEqual(before)
    expect(session.canUndo()).toBe(false)
  })

  it('undoes and redoes values that a later step or fault touched and put back', () => {
    const store = openTestStore(kindsDesign())
    const session = openTestSession(store)
    const start = readDesign(store)

    session.run('node.mask', { ids: ['mask'], mask: null })
    const unmasked = readDesign(store)
    session.run('node.mask', { ids: ['mask'], mask: 'luminance' })
    session.undo()
    session.run('node.rename', { id: 'r1', name: 'Other' })
    session.undo()
    session.undo()
    expect(readDesign(store).nodes.mask?.props).toMatchObject({ mask: 'alpha' })
    session.redo()
    expect(readDesign(store)).toEqual(unmasked)
    session.undo()

    // Fault after setting & rolling back a value preserves redo of the step below.
    session.run('node.bind', { ids: ['r1'], property: 'fill', ref: 'brand:primary', value: '#112233FF' })
    session.run('node.bind', { ids: ['r1'], property: 'fill', ref: null })
    expect(() =>
      session.gesture(() => {
        session.run('node.bind', { ids: ['r1'], property: 'fill', ref: 'brand:accent', value: '#445566FF' })
        session.run('test.throw' as never, { id: 'r1' } as never)
      }),
    ).toThrow(CommandFault)
    session.undo()
    session.undo()
    expect(readDesign(store)).toEqual(start)
  })
})

describe('undoName, redoName, and onHistory', () => {
  it('names lone commands, gestures, and batches, carries names across undo/redo, and fires onHistory with current names', () => {
    const session = openTestSession(openTestStore())
    const heard: (StepName | null)[][] = []
    session.onHistory(() => heard.push(names(session)))

    expect(names(session)).toEqual([null, null])
    session.run('node.rename', { id: 'box', name: 'Card' })
    expect(names(session)).toEqual(['rename', null])
    session.gesture('align', () => {
      session.batch('paste', () => session.run('node.update', { ids: ['box'], patch: { x: 5 } }))
    })
    expect(names(session)).toEqual(['align', null])
    session.gesture(() => session.run('node.rename', { id: 'box', name: 'Card 2' }))
    expect(names(session)).toEqual(['rename', null])

    session.undo()
    expect(names(session)).toEqual(['align', 'rename'])
    expect(heard.at(-1)).toEqual(['align', 'rename'])
    session.redo()
    expect(names(session)).toEqual(['rename', null])

    // Refused step leaves names unchanged.
    expect(() =>
      session.gesture('move', () => {
        session.run('node.update', { ids: ['box'], patch: { x: 9 } })
        session.run('node.update', { ids: ['gone'], patch: { x: 1 } })
      }),
    ).toThrow()
    expect(names(session)).toEqual(['rename', null])
  })

  it('tracks per-tab step names and drops overwritten steps across a two-tab randomized walk', () => {
    interface Taken {
      name: StepName
      read: (design: Design) => unknown
      wrote: unknown
    }
    interface Held extends Taken {
      leaves?: unknown
    }
    const STEPS: ((session: Session, n: number) => Taken)[] = [
      (s, n) => (
        s.run('node.rename', { id: 'box', name: `A${n}` }),
        { name: 'rename', read: (d) => d.nodes.box?.name, wrote: `A${n}` }
      ),
      (s, n) => (
        s.run('node.update', { ids: ['headline'], patch: { x: n } }),
        { name: 'edit', read: (d) => d.nodes.headline?.props.x, wrote: n }
      ),
      (s, n) => (
        s.gesture('align', () => s.run('node.update', { ids: ['box'], patch: { y: n } })),
        { name: 'align', read: (d) => d.nodes.box?.props.y, wrote: n }
      ),
      (s, n) => {
        const drag = s.beginGesture('move')
        s.run('node.update', { ids: ['box'], patch: { x: n } })
        s.run('node.update', { ids: ['box'], patch: { x: n + 1 } })
        drag.end()
        return { name: 'move', read: (d) => d.nodes.box?.props.x, wrote: n + 1 }
      },
    ]
    const OVERWRITES: ((session: Session, n: number) => void)[] = [
      (s, n) => s.run('node.rename', { id: 'box', name: `B${n}` }),
      (s, n) => s.run('node.update', { ids: ['headline'], patch: { x: 10_000 + n } }),
      (s, n) => s.run('node.update', { ids: ['box'], patch: { y: 10_000 + n } }),
      (s, n) => s.run('node.update', { ids: ['box'], patch: { x: 10_000 + n } }),
    ]

    let seed = 7
    const next = (below: number) => ((seed = (seed * 1103515245 + 12345) % 2 ** 31), seed % below)
    const { tabA, tabB, sync } = twoTabs()
    let heard: (StepName | null)[] = []
    tabA.onHistory(() => (heard = names(tabA)))
    const done: Held[] = []
    const undone: Held[] = []
    let [presses, dropping] = [0, 0]

    const press = (which: 'undo' | 'redo') => {
      const [stack, other] = which === 'undo' ? [done, undone] : [undone, done]
      expect(which === 'undo' ? tabA.undoName() : tabA.redoName()).toBe(stack.at(-1)?.name ?? null)
      const design = tabA.design()
      const shows = (h: Held) => h.read(design) === (which === 'undo' ? h.wrote : h.leaves)
      const top = stack.at(-1)
      if (top && !shows(top)) dropping++
      while (stack.length > 0) {
        const cur = stack.at(-1)
        if (!cur || shows(cur)) break
        stack.pop()
      }
      const taken = stack.pop()
      tabA[which]()
      if (!taken) return
      const left = taken.read(tabA.design())
      expect(left).not.toBe(which === 'undo' ? taken.wrote : taken.leaves)
      other.push(which === 'undo' ? { ...taken, leaves: left } : taken)
    }

    for (let n = 1; n <= 120; n++) {
      const pick = next(6)
      if (pick === 0 && done.length > 0) {
        press('undo')
        presses++
      } else if (pick === 1 && undone.length > 0) {
        press('redo')
        presses++
      } else if (pick === 2 || pick === 3) {
        OVERWRITES[next(OVERWRITES.length)]?.(tabB, n)
        sync()
      } else {
        const step = STEPS[next(STEPS.length)]
        if (step) done.push(step(tabA, n))
        undone.length = 0
      }
      sync()
      expect(names(tabA)).toEqual([done.at(-1)?.name ?? null, undone.at(-1)?.name ?? null])
      expect(heard).toEqual(names(tabA))
    }
    expect([presses > 20, dropping > 2]).toEqual([true, true])
  })
})
