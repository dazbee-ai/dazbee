// Session write boundaries: gestures, refused-step rollback, foreign transaction/observer refusal,
// batches, untracked/C40 queuing, and read-only Reviewer enforcement.
import { describe, expect, it } from 'vitest'

import { frameIdOf } from '@dazbee/schema'

import { CommandError } from './commands/define.ts'
import { CommandFault, openSession, type Session, VIEW_ONLY } from './session.ts'
import { readDesign } from './store.ts'
import { badge, openTestSession, thrownBy } from './test-design.ts'
import { openTestStore } from './test-store.ts'

describe('beginGesture', () => {
  it('cancels all writes in a gesture without leaving an undo step, and isolates nested/subsequent gestures', () => {
    const session = openTestSession(openTestStore())
    const start = session.design()
    session.run('node.update', { ids: ['box'], patch: { x: 11 } })
    const before = session.design()

    const step = session.beginGesture()
    session.run('node.update', { ids: ['box'], patch: { x: 20 } })
    const made = session.run('node.create', { parentId: frameIdOf(start, 'box') as string, layer: badge })
    step.cancel()
    expect(session.design()).toEqual(before)
    expect(session.design().nodes[made]).toBeUndefined()
    expect([session.inGesture(), session.canRedo()]).toEqual([false, false])
    step.end()

    // Empty gesture cancel keeps redo; ended gesture cannot cancel a newer one; nested gesture joins outer.
    session.undo()
    session.beginGesture().cancel()
    expect([session.canUndo(), session.canRedo()]).toEqual([false, true])

    const first = session.beginGesture()
    session.run('node.update', { ids: ['box'], patch: { x: 20 } })
    first.end()
    const next = session.beginGesture()
    session.run('node.update', { ids: ['box'], patch: { x: 21 } })
    first.cancel()
    session.beginGesture().cancel()
    expect(session.inGesture()).toBe(true)
    session.run('node.update', { ids: ['box'], patch: { x: 22 } })
    next.end()
    session.undo()
    expect(session.design().nodes.box?.props.x).toBe(20)
  })
})

describe('refused steps and command-only write boundary', () => {
  it.each([
    ['gesture', (session: Session) => session.gesture],
    ['batch', (session: Session) => session.batch],
  ] as const)('%s rolls back on refusal or throw, and joins an open drag gesture', (_, within) => {
    const store = openTestStore()
    const session = openTestSession(store)
    const before = readDesign(store)
    const refusal = thrownBy(() =>
      within(session)(() => {
        session.run('node.update', { ids: ['box'], patch: { x: 20 } })
        session.run('node.update', { ids: ['gone'], patch: { x: 1 } })
      }),
    )
    expect(refusal).toBeInstanceOf(CommandError)
    expect(readDesign(store)).toEqual(before)
    expect([session.inGesture(), session.canUndo(), session.canRedo()]).toEqual([false, false, false])

    const drag = session.beginGesture()
    session.run('node.update', { ids: ['box'], patch: { x: 20 } })
    expect(
      thrownBy(() =>
        within(session)(() => {
          session.run('node.update', { ids: ['box'], patch: { y: 30 } })
          session.run('node.update', { ids: ['gone'], patch: { x: 1 } })
        }),
      ),
    ).toBeInstanceOf(CommandError)
    expect(session.design().nodes.box?.props).toMatchObject({ x: 20, y: 30 })
    drag.end()
    session.undo()
    expect(readDesign(store)).toEqual(before)
  })

  it('rejects bad schema input, command check failures, foreign transactions, and observer writes before writing', () => {
    const store = openTestStore()
    const session = openSession(store)
    const before = readDesign(store)

    const badInput = thrownBy(() => session.run('node.update', { ids: ['box', 7], patch: { x: 1 }, extra: 1 } as never))
    expect(badInput).toMatchObject({ command: 'node.update', kind: 'input' })
    const badCheck = thrownBy(() => session.run('node.update', { ids: ['gone'], patch: { x: 1 } }))
    expect(badCheck).toMatchObject({ command: 'node.update', kind: 'refused', reason: 'no layer "gone"', issues: [] })

    const foreign = thrownBy(() => store.transact(() => session.run('node.update', { ids: ['box'], patch: { x: 20 } })))
    expect(String(foreign)).toMatch('a command does not run in a transaction the session did not open')
    expect(foreign).not.toBeInstanceOf(CommandError)
    expect(foreign).not.toBeInstanceOf(CommandFault)
    expect(readDesign(store)).toEqual(before)

    const step = session.beginGesture()
    const thrown: string[] = []
    const calls = [
      () => session.run('node.update', { ids: ['headline'], patch: { y: 5 } }),
      () => session.batch(() => session.run('node.update', { ids: ['headline'], patch: { y: 5 } })),
      () => step.cancel(),
      () => session.undo(),
      () => session.redo(),
    ]
    const stop = store.onChange(() => {
      for (const call of calls.splice(0)) thrown.push(String(thrownBy(call)))
    })
    session.run('node.update', { ids: ['box'], patch: { x: 20 } })
    stop()
    expect(thrown).toHaveLength(5)
    for (const err of thrown) expect(err).toMatch('the session does not write from an observer of the document')
    step.cancel()
    expect(readDesign(store)).toEqual(before)
  })
})

describe('batch', () => {
  it('runs property edits in one transaction/undo step, and refuses undo/redo or structural commands', () => {
    const store = openTestStore()
    const session = openTestSession(store)
    const before = readDesign(store)
    let tx = 0
    store.onChange(() => tx++)
    session.batch(() => {
      session.run('node.update', { ids: ['box'], patch: { x: 5 } })
      session.run('node.update', { ids: ['headline'], patch: { y: 6 } })
    })
    expect(tx).toBe(1)
    expect(readDesign(store).nodes).toMatchObject({ box: { props: { x: 5 } }, headline: { props: { y: 6 } } })
    session.undo()
    expect(readDesign(store)).toEqual(before)

    expect(
      String(
        thrownBy(() =>
          session.batch(() => {
            session.run('node.update', { ids: ['box'], patch: { x: 5 } })
            session.redo()
          }),
        ),
      ),
    ).toMatch('undo and redo are not run inside a batch')
    expect(
      String(thrownBy(() => session.batch(() => session.run('node.create', { parentId: 'sq', layer: badge })))),
    ).toMatch(/^CommandError: node\.create: .*gesture/)
    expect(readDesign(store)).toEqual(before)
  })
})

describe('untracked (C40)', () => {
  it('defers untracked calls until gesture end or cancel, skips after destroy, and closes leaked gestures', () => {
    const session = openTestSession(openTestStore())
    const step = session.beginGesture('move')
    session.run('node.update', { ids: ['box'], patch: { x: 5 } })
    const res = session.untracked(() => {
      session.run('node.update', { ids: ['headline'], patch: { y: 22 } })
      return 'ran'
    })
    expect([res, session.design().nodes.headline?.props.y]).toEqual([undefined, 600])
    step.end()
    expect(session.design().nodes).toMatchObject({ box: { props: { x: 5 } }, headline: { props: { y: 22 } } })
    session.undo()
    expect(session.design().nodes).toMatchObject({ box: { props: { x: 100 } }, headline: { props: { y: 22 } } })

    // Deferred untracked runs after cancel too.
    const step2 = session.beginGesture()
    session.run('node.update', { ids: ['box'], patch: { x: 9 } })
    session.untracked(() => session.run('node.update', { ids: ['headline'], patch: { y: 33 } }))
    step2.cancel()
    expect(session.design().nodes).toMatchObject({ box: { props: { x: 100 } }, headline: { props: { y: 33 } } })

    // Skipped after destroy.
    const store2 = openTestStore()
    const s2 = openTestSession(store2)
    const open = s2.beginGesture()
    s2.untracked(() => s2.run('node.update', { ids: ['headline'], patch: { y: 99 } }))
    s2.destroy()
    open.end()
    expect(readDesign(store2).nodes.headline?.props.y).toBe(600)
  })
})

describe('read-only session (C35)', () => {
  it('refuses commands, batches, undo, redo, and untracked while read-only, allows gesture framing, and resumes on edit', () => {
    let readOnly = false
    const session = openTestSession(openTestStore(), { readOnly: () => readOnly })
    const told: string[] = []
    session.onReadOnly((refused) => told.push(refused.command))
    const isViewOnly = (err: unknown) =>
      err instanceof CommandError && err.kind === 'refused' && err.reason === VIEW_ONLY

    session.run('node.rename', { id: 'box', name: 'Mine' })
    session.undo()
    readOnly = true
    expect(isViewOnly(thrownBy(() => session.run('node.rename', { id: 'box', name: 'Card' })))).toBe(true)
    expect(isViewOnly(thrownBy(() => session.batch(() => session.run('node.rename', { id: 'box', name: 'B' }))))).toBe(
      true,
    )
    expect(isViewOnly(thrownBy(() => session.redo()))).toBe(true)
    expect(session.design().nodes.box?.name).toBe('Box')

    const step = session.beginGesture('move')
    expect(isViewOnly(thrownBy(() => session.run('node.update', { ids: ['box'], patch: { x: 50 } })))).toBe(true)
    expect(session.inGesture()).toBe(true)
    step.end()
    let ran = false
    session.untracked(() => {
      ran = true
    })
    expect([ran, told]).toEqual([false, ['node.rename', 'batch', 'redo', 'node.update']])

    readOnly = false
    session.redo()
    expect(session.design().nodes.box?.name).toBe('Mine')
  })
})
