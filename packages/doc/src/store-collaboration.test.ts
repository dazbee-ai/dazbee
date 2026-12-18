// Plain store, local server, multi-tab collaboration, and whenConfirmed settlement.
import { describe, expect, it } from 'vitest'

import type { DesignRecords } from '@dazbee/schema'

import { clientStore, ScratchRejected } from './client-store.ts'
import { openLocalServer, plainStore } from './plain-store.ts'
import { openSession } from './session.ts'
import { NotSaved, readDesign } from './store.ts'
import { type ClientOptions, openClient, type Outgoing, type SavedClient } from './sync/client.ts'
import { firstSaved } from './sync/journal.ts'
import { openServer } from './sync/server.ts'
import {
  comeBack,
  edit,
  exchange,
  joinClient,
  testServer,
  testServerOptions,
  up,
  who,
  wire,
} from './sync/test-session.ts'
import { badge, openTestSession, testDesign } from './test-design.ts'
import { openPlainStore, twoTabs } from './test-store.ts'

describe('plain store & local server', () => {
  it('enforces single session, scratch rejection vs tab notice, live ids, and delete/undo restoration', () => {
    const store = openPlainStore()
    const before = readDesign(store)
    expect(() => store.transact(() => store.set('layer', 'headline', 'parentId', 'box'))).toThrow(ScratchRejected)
    expect(readDesign(store)).toEqual(before)
    expect(store.takeNotices()).toMatchObject([{ kind: 'rejected' }])

    const shared = plainStore(before)
    shared.transact(() => shared.unset('layer', 'box', 'index'))
    expect([readDesign(shared), shared.takeNotices()]).toMatchObject([before, [{ kind: 'rejected' }]])

    expect(['p1', 'sq', 'box', 'never'].map((id) => store.isLive(id))).toEqual([true, true, true, false])
    const session = openSession(store)
    expect(() => openSession(store)).toThrow('a plain store is one tab, with one session')
    session.run('node.delete', { ids: ['box'] })
    expect(store.isLive('box')).toBe(false)
    session.undo()
    expect(store.isLive('box')).toBe(true)
  })

  it('tracks text carets across own edits, remote edits, stay-before anchors, and layer deletion', () => {
    const store = openPlainStore()
    store.transact(() => store.setProp('headline', 'text', { text: 'hello there', runs: [] }))
    const staying = store.textAnchor('headline', 5, true)
    const following = store.textAnchor('headline', 5)
    store.transact(() => store.editText('headline', { kind: 'insert', at: 5, text: '!' }))
    expect([store.anchorOffset(staying), store.anchorOffset(following)]).toEqual([5, 6])

    const other = store.server.join()
    other.transact(() => other.setProp('headline', 'text', { text: 'oh hello! there', runs: [] }))
    expect([store.anchorOffset(staying), store.anchorOffset(following)]).toEqual([8, 9])

    openSession(store).run('node.delete', { ids: ['headline'] })
    expect(store.anchorOffset(staying)).toBeNull()
  })

  it('tracks open gesture & batch history, C32 undo-inside-gesture & noop-keeps-redo, and held tab delivery', async () => {
    const store = openPlainStore(testDesign())
    const session = openTestSession(store)
    session.run('node.update', { ids: ['box'], patch: { x: 5 } })
    session.undo()
    session.run('node.update', { ids: ['box'], patch: { x: 100 } })
    expect([session.canUndo(), session.canRedo()]).toEqual([false, true])

    // Undo inside open gesture ends gesture and cancels only writes after undo.
    const drag = session.beginGesture()
    session.run('node.update', { ids: ['box'], patch: { x: 7 } })
    session.undo()
    session.run('node.update', { ids: ['box'], patch: { y: 9 } })
    drag.cancel()
    expect(session.design().nodes.box?.props).toMatchObject({ x: 100, y: 100 })
    session.redo()
    expect(session.design().nodes.box?.props.x).toBe(7)

    // Held tab buffers edits and confirms only upon deliver().
    const held = store.server.join({ held: true })
    const heldSession = openSession(held)
    const step = heldSession.beginGesture('move')
    heldSession.run('node.update', { ids: ['box'], patch: { x: 42 } })
    step.end()
    let confirmed: string | undefined
    void heldSession.whenConfirmed(step).then((v) => (confirmed = v))
    await Promise.resolve()
    expect([store.prop('box', 'x'), confirmed]).toEqual([7, undefined])
    held.deliver()
    await Promise.resolve()
    expect([store.prop('box', 'x'), confirmed]).toEqual([42, 'saved'])
  })

  it('delivers to remaining tabs even when one listener throws, and rejects invalid writes from held tabs', () => {
    const server = openLocalServer(readDesign(openPlainStore()), { scratch: true })
    const [a, b, c] = [server.join(), server.join(), server.join()]
    const off = b.onChange(() => {
      throw new Error('listener broke')
    })
    expect(() => a.transact(() => a.setProp('box', 'x', 7))).toThrow('listener broke')
    off()
    expect([b.prop('box', 'x'), c.prop('box', 'x')]).toEqual([7, 7])
    const held = server.join({ held: true })
    held.transact(() => held.set('layer', 'headline', 'parentId', 'box'))
    expect(() => held.deliver()).toThrow(ScratchRejected)
    openSession(a).run('node.create', { id: 'made', parentId: 'sq', layer: badge })
    expect([b.has('layer', 'made'), c.has('layer', 'made')]).toEqual([true, true])
  })
})

describe('two-tab collaboration', () => {
  it('isolates per-tab undo/redo, untracked edits, concurrent same-property wins, and drags', () => {
    const { a, b, tabA, tabB, sync } = twoTabs()
    tabA.run('node.update', { ids: ['box'], patch: { x: 500 } })
    tabA.untracked(() => tabA.run('node.update', { ids: ['box'], patch: { width: 250 } }))
    sync()
    expect(tabB.canUndo()).toBe(false)

    tabB.run('node.update', { ids: ['box'], patch: { y: 700 } })
    sync()
    tabA.undo()
    sync()
    for (const doc of [a, b]) expect(readDesign(doc).nodes.box?.props).toMatchObject({ x: 100, y: 700, width: 250 })

    // Concurrent gesture + edit on same property never leaves value unset after undo.
    tabA.gesture(() => {
      tabA.run('node.update', { ids: ['box'], patch: { x: 300 } })
      tabA.run('node.update', { ids: ['box'], patch: { x: 310 } })
    })
    tabB.run('node.update', { ids: ['box'], patch: { x: 7 } })
    sync()
    tabA.undo()
    sync()
    expect(readDesign(a).nodes.box?.props.x).toBeTypeOf('number')
    expect(readDesign(b)).toEqual(readDesign(a))
  })
})

describe('whenConfirmed', () => {
  function tabOn(options: ClientOptions = {}) {
    const server = testServer()
    const client = joinClient(server, who(), options)
    const sent: Outgoing[] = []
    const store = clientStore(client, (messages) => sent.push(...messages))
    const session = openSession(store)
    const deliver = () => exchange(server, client, sent.splice(0), [client])
    return { server, client, store, session, sent, deliver }
  }

  function renameBox(session: ReturnType<typeof openSession>, name = 'Card') {
    const step = session.beginGesture('rename')
    session.run('node.rename', { id: 'box', name })
    step.end()
    return step
  }

  async function settled(promise: Promise<unknown>) {
    let state: unknown = 'waiting'
    promise.then(
      (value) => (state = value),
      (error: unknown) => (state = error instanceof NotSaved ? { why: error.why, reason: error.reason } : error),
    )
    for (let i = 0; i < 5; i++) await Promise.resolve()
    return state
  }

  it('settles saved on acceptance or no-op, waits offline, and fails rejected/tooBig/lost/ended', async () => {
    const { server, client, session, deliver } = tabOn()
    const empty = session.beginGesture('rename')
    empty.end()
    expect(await settled(session.whenConfirmed(empty))).toBe('saved')

    const c1 = session.whenConfirmed(renameBox(session, 'First'))
    expect(await settled(c1)).toBe('waiting')
    deliver()
    expect(await settled(c1)).toBe('saved')

    // Rejected when another tab deleted the layer first.
    const other = joinClient(server)
    const c2 = session.whenConfirmed(renameBox(session, 'Gone'))
    exchange(server, other, edit(other, 'delete', { op: 'delete', part: 'layer', id: 'box' }), [other, client])
    deliver()
    expect(await settled(c2)).toEqual({ why: 'rejected', reason: 'cannotApply' })

    // Too big fails locally without sending.
    const small = tabOn({ limits: { messageBytes: 80 } })
    expect(await settled(small.session.whenConfirmed(renameBox(small.session, 'x'.repeat(100))))).toEqual({
      why: 'tooBig',
      reason: undefined,
    })

    // Lost on sync-id change, ended on session.destroy(), and throws on open/cancelled gesture.
    const offline = tabOn()
    offline.client.disconnect()
    const lost = offline.session.whenConfirmed(renameBox(offline.session))
    const saved = firstSaved(testDesign() as unknown as DesignRecords, 'other')
    const otherServer = openServer({ saved, journal: [], lastEntry: 0 }, testServerOptions())
    const joined = otherServer.join(wire(offline.client.reconnect('t')), who())
    if ('out' in joined && joined.out[0]) offline.client.receive(wire(joined.out[0].message))
    expect(await settled(lost)).toEqual({ why: 'lost', reason: undefined })

    const ending = tabOn()
    const wait = ending.session.whenConfirmed(renameBox(ending.session))
    const open = ending.session.beginGesture('rename')
    expect(() => ending.session.whenConfirmed(open)).toThrow(/ended/)
    open.cancel()
    ending.session.destroy()
    expect(await settled(wait)).toEqual({ why: 'ended', reason: undefined })
  })

  it('tracks step confirmation after reload from an older tab copy with reused change-set ids', async () => {
    const { server, client, session, sent, deliver } = tabOn()
    renameBox(session, 'Kept')
    deliver()
    const copy = wire(client.save()) as SavedClient
    renameBox(session, 'Sent once')
    up(server, client, sent.splice(0))
    const other = joinClient(server)
    exchange(server, other, edit(other, 'delete', { op: 'delete', part: 'layer', id: 'box' }), [])

    const reloaded = openClient(copy)
    const again: Outgoing[] = []
    const tab = openSession(clientStore(reloaded, (m) => again.push(...m)))
    const page = tab.beginGesture('renamePage')
    tab.run('page.update', { id: 'p1', name: 'Renamed' })
    page.end()
    const [ok, bad] = [tab.whenConfirmed(page), tab.whenConfirmed(renameBox(tab, 'Gone'))]
    exchange(server, reloaded, [...comeBack(server, reloaded), ...again.splice(0)], [reloaded])
    expect([await settled(ok), await settled(bad)]).toEqual(['saved', { why: 'rejected', reason: 'cannotApply' }])
  })
})
