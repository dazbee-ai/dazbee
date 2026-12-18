// Fault handling in a session: atomic rollback across command/gesture/batch/drag/untracked/orphan,
// listener error resilience, and C40 deferred untracked behavior.
import { describe, expect, it } from 'vitest'

import { CommandError } from './commands/define.ts'
import { CommandFault, type Session } from './session.ts'
import { type DesignStore, readDesign } from './store.ts'
import { type Buggy, registerBuggyCommands } from './test-commands.ts'
import { badge, openTestSession, thrownBy } from './test-design.ts'
import { openTestStore } from './test-store.ts'

describe('session faults', () => {
  registerBuggyCommands()

  const buggy = (session: Session, name: Buggy, id: string) => session.run(name as never, { id } as never)
  const moved = (store: DesignStore = openTestStore()) => {
    const session = openTestSession(store)
    const start = readDesign(store)
    session.run('node.update', { ids: ['box'], patch: { x: 11 } })
    return { store, session, start, before: readDesign(store) }
  }
  const expectPutBack = ({ store, session, start, before }: ReturnType<typeof moved>) => {
    expect(readDesign(store)).toEqual(before)
    expect(session.design()).toEqual(before)
    expect([session.inGesture(), session.canUndo(), session.canRedo()]).toEqual([false, true, false])
    session.undo()
    expect(readDesign(store)).toEqual(start)
    expect(session.canUndo()).toBe(false)
  }

  it.each(['test.throw', 'test.spoil'] as const)(
    'rolls back %s in a command, gesture, batch, and drag gesture',
    (name) => {
      const t1 = moved()
      const f1 = thrownBy(() => buggy(t1.session, name, 'box'))
      expect(f1).toBeInstanceOf(CommandFault)
      expect(f1).not.toBeInstanceOf(CommandError)
      expectPutBack(t1)

      const t2 = moved()
      expect(
        thrownBy(() =>
          t2.session.gesture(() => {
            t2.session.run('node.create', { parentId: 'sq', layer: badge })
            buggy(t2.session, name, 'box')
          }),
        ),
      ).toBeInstanceOf(CommandFault)
      expectPutBack(t2)

      const t3 = moved()
      const f3 = thrownBy(() =>
        t3.session.batch(() => {
          t3.session.run('node.update', { ids: ['headline'], patch: { x: 20 } })
          buggy(t3.session, name, 'box')
        }),
      )
      expect(f3).toMatchObject({ name: 'CommandFault', command: name === 'test.throw' ? name : 'batch' })
      expectPutBack(t3)

      const t4 = moved()
      const drag = t4.session.beginGesture()
      t4.session.run('node.update', { ids: ['headline'], patch: { x: 20 } })
      expect(thrownBy(() => buggy(t4.session, name, 'box'))).toBeInstanceOf(CommandFault)
      drag.end()
      drag.cancel()
      expectPutBack(t4)
    },
  )

  it('rolls back an orphan-producing command, and rolls back a batch even when inner code caught the fault', () => {
    const t1 = moved()
    const f1 = thrownBy(() => buggy(t1.session, 'test.orphan', 'headline'))
    expect(f1).toMatchObject({ name: 'CommandFault', command: 'test.orphan' })
    expect(String((f1 as CommandFault).cause)).toMatch('dropped "headline"')
    expectPutBack(t1)

    const t2 = moved()
    const f2 = thrownBy(() =>
      t2.session.batch(() => {
        t2.session.run('node.update', { ids: ['headline'], patch: { x: 20 } })
        thrownBy(() => buggy(t2.session, 'test.throw', 'box'))
      }),
    )
    expect(f2).toMatchObject({ name: 'CommandFault', command: 'test.throw' })
    expectPutBack(t2)
  })

  it('rolls back untracked faults without corrupting history, and leaves a drag open on normal CommandError', () => {
    const t1 = moved()
    expect(
      thrownBy(() =>
        t1.session.untracked(() => {
          t1.session.run('node.update', { ids: ['headline'], patch: { y: 22 } })
          buggy(t1.session, 'test.throw', 'box')
        }),
      ),
    ).toBeInstanceOf(CommandFault)
    expect(t1.session.design().nodes).toMatchObject({ headline: { props: { y: 22 } }, box: { props: { x: 11 } } })
    t1.session.undo()
    expect(t1.session.design().nodes).toMatchObject({ box: { props: { x: 100 } }, headline: { props: { y: 22 } } })

    const t2 = moved()
    const step = t2.session.beginGesture()
    t2.session.run('node.update', { ids: ['headline'], patch: { x: 20 } })
    expect(thrownBy(() => t2.session.run('node.update', { ids: ['gone'], patch: { x: 1 } }))).toBeInstanceOf(
      CommandError,
    )
    expect(t2.session.inGesture()).toBe(true)
    step.end()
    t2.session.undo()
    expect(readDesign(t2.store)).toEqual(t2.before)
  })

  it('notifies onFault once at rest, survives throwing listeners, and preserves putBackError', () => {
    const t1 = moved()
    const told: CommandFault[] = []
    const off = t1.session.onFault((fault) => {
      told.push(fault)
      expect([t1.store.inTransaction(), t1.session.inGesture()]).toEqual([false, false])
      throw new Error('listener failed')
    })
    const fault = thrownBy(() =>
      t1.session.gesture(() => t1.session.batch(() => buggy(t1.session, 'test.throw', 'box'))),
    )
    expect(fault).toBeInstanceOf(CommandFault)
    expect(told).toEqual([fault])
    off()
    expectPutBack(t1)

    const t2 = moved()
    const failed = new Error('history listener failed')
    let calls = 0
    t2.session.onHistory(() => {
      if (++calls === 2) throw failed
    })
    expect(thrownBy(() => buggy(t2.session, 'test.throw', 'box'))).toMatchObject({
      command: 'test.throw',
      putBackError: failed,
    })
    expectPutBack(t2)
  })

  it('runs queued C40 untracked calls on gesture end or fault and reports faults in queued calls without throwing on end', () => {
    const t1 = moved()
    const told: CommandFault[] = []
    t1.session.onFault((f) => told.push(f))
    const step = t1.session.beginGesture()
    t1.session.run('node.update', { ids: ['headline'], patch: { y: 5 } })
    t1.session.untracked(() => buggy(t1.session, 'test.throw', 'box'))
    t1.session.untracked(() => t1.session.run('node.update', { ids: ['headline'], patch: { x: 7 } }))
    step.end()
    expect(told).toHaveLength(1)
    expect(readDesign(t1.store).nodes.headline?.props).toMatchObject({ x: 7, y: 5 })

    const t2 = moved()
    const step2 = t2.session.beginGesture()
    t2.session.untracked(() => t2.session.run('node.update', { ids: ['headline'], patch: { x: 7 } }))
    expect(thrownBy(() => buggy(t2.session, 'test.throw', 'box'))).toBeInstanceOf(CommandFault)
    expect([t2.session.inGesture(), readDesign(t2.store).nodes.headline?.props.x]).toEqual([false, 7])
    step2.end()
  })

  it('keeps an undo or redo made inside an empty gesture when a later command in that gesture faults', () => {
    for (const [press, undone, x] of [
      ['undo', false, 5],
      ['redo', true, 6],
    ] as const) {
      const session = openTestSession(openTestStore())
      session.run('node.update', { ids: ['box'], patch: { x: 5 } })
      session.run('node.update', { ids: ['box'], patch: { x: 6 } })
      if (undone) session.undo()
      const drag = session.beginGesture()
      session[press]()
      expect(() => session.run('test.throw' as never, { id: 'box' } as never)).toThrow(CommandFault)
      expect([session.design().nodes.box?.props.x, session.inGesture()]).toEqual([x, false])
      drag.end()
    }
  })
})
