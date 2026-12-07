import { createHash } from 'node:crypto'

import { describe, expect, it } from 'vitest'

import {
  blankBoardContent,
  type BoardContent,
  type BoardPicture,
  type BoardServerMessage,
  type BoardTabMessage,
} from '@dazbee/schema'

import { BoardState, type BoardSyncClient, firstBoardSaved, openBoardClient, openBoardServer } from './index.ts'

const hashSecret = (s: string) => createHash('sha256').update(s).digest('hex')
const note = { x: 0, y: 0, width: 200, height: 120, order: 'a0', text: 'Hello' }
const aiPicture: BoardPicture = {
  name: 'Take 1',
  x: 0,
  y: 0,
  width: 1080,
  height: 1080,
  order: 'a1',
  assetId: 'asset-2',
  ai: {
    state: 'ready',
    versions: [
      { assetId: 'asset-1', createdAt: '2026-12-01T10:00:00.000Z' },
      { assetId: 'asset-2', message: 'warmer', createdAt: '2026-12-01T10:05:00.000Z' },
    ],
  },
}

const moveNote = (x: number) => [{ op: 'set' as const, value: { part: 'note' as const, id: 'n1', key: 'x' }, to: x }]
const typeNote = (text: string) => [
  { op: 'set' as const, value: { part: 'note' as const, id: 'n1', key: 'text' }, to: text },
]

function twoTabs(content: BoardContent = { ...blankBoardContent(), notes: { n1: note } }) {
  const server = openBoardServer(
    { saved: firstBoardSaved(content, 'sync-h'), journal: [], lastEntry: 0 },
    { hashSecret },
  )
  const tabs = new Map<number, BoardSyncClient>()
  const outs = new Map<BoardSyncClient, { tabId: number; out: BoardTabMessage[] }>()
  const deliver = (outgoing: ReturnType<typeof server.receive>) => {
    if ('close' in outgoing) throw new Error(outgoing.reason)
    for (const item of outgoing) {
      if (item.to === 'all') {
        for (const [id, tab] of tabs) if (id !== item.except) tab.receive(item.message)
      } else tabs.get(item.to)?.receive(item.message)
    }
  }
  const open = (name: string, userId: string, access: 'edit' | 'view' = 'edit') => {
    const out: BoardTabMessage[] = []
    const tab = openBoardClient(content, { send: (m) => out.push(m) })
    const joined = server.join(tab.hello(`tok-${name}`), { member: { userId, workspaceId: 'w1' }, name, access })
    if ('close' in joined) throw new Error(joined.reason)
    tabs.set(joined.tabId, tab)
    outs.set(tab, { tabId: joined.tabId, out })
    deliver(joined.out)
    return tab
  }
  const ann = open('Ann', 'u1')
  const bob = open('Bob', 'u2')
  const flush = (...order: BoardSyncClient[]) => {
    for (const tab of order.length > 0 ? order : [ann, bob]) {
      const sent = outs.get(tab)
      if (!sent) continue
      for (const msg of sent.out.splice(0)) deliver(server.receive(sent.tabId, msg, 100))
    }
  }
  const arrive = (changes: Parameters<BoardSyncClient['edit']>[0]) => {
    for (const tab of tabs.values())
      tab.receive({ type: 'accepted', seq: 1_000, author: 0, changeSetId: 0, changes, size: server.state().size() })
  }
  return { ann, bob, open, flush, arrive, server }
}

function sendWelcome(
  tab: BoardSyncClient,
  content: BoardContent,
  over: {
    seq?: number
    catchUp?: Extract<BoardServerMessage, { type: 'welcome' }>['catchUp']
    processed?: { lastChangeSet: number; rejected: number[] }
  } = {},
) {
  tab.receive({
    type: 'welcome',
    syncId: 's',
    tabId: 1,
    seq: over.seq ?? 0,
    secret: 'x',
    access: 'edit',
    size: BoardState.fromRecords(content).size(),
    tabs: { 1: 'Ann' },
    processed: over.processed ?? { lastChangeSet: 0, rejected: [] },
    catchUp: over.catchUp ?? { changeSets: [] },
    presence: true,
    presenceNote: true,
    presencePage: true,
  })
}

describe('Board undo and redo', () => {
  it('undoes and redoes own moves through sync, ignoring other tabs and AI arrivals', () => {
    const { ann, bob, flush, arrive } = twoTabs()
    bob.edit(moveNote(15))
    flush()
    expect(ann.canUndo()).toBe(false)
    expect(ann.undo()).toBeNull()

    ann.edit(moveNote(40))
    flush()
    expect(ann.undo()).not.toBeNull()
    flush()
    expect(bob.content().notes.n1?.x).toBe(15)
    expect(ann.redo()).not.toBeNull()
    flush()
    expect(bob.content().notes.n1?.x).toBe(40)
    expect(ann.canRedo()).toBe(false)

    // AI arrival is never added to undo stack.
    ann.undo()
    flush()
    arrive([{ op: 'create', part: 'picture', id: 't1', record: aiPicture }])
    expect(ann.undo()).toBeNull()
    expect(ann.content().pictures.t1).toEqual(aiPicture)
  })

  it('keeps remote edits made after the step, and restores remote values ordered before the step', () => {
    const { ann, bob, flush } = twoTabs()
    ann.edit([...moveNote(40), ...typeNote('Mine')])
    flush()
    bob.edit(moveNote(90))
    flush()
    ann.undo()
    flush()
    expect(bob.content().notes.n1).toMatchObject({ x: 90, text: 'Hello' })

    const r = twoTabs()
    r.ann.edit(moveNote(40))
    r.bob.edit(moveNote(90))
    r.flush(r.bob, r.ann)
    r.ann.undo()
    r.flush()
    expect(r.bob.content().notes.n1?.x).toBe(90)

    const d = twoTabs()
    d.ann.edit([{ op: 'delete', part: 'note', id: 'n1' }])
    d.bob.edit(typeNote('Bob’s words'))
    d.flush(d.bob, d.ann)
    d.ann.undo()
    d.flush()
    expect(d.bob.content().notes.n1?.text).toBe('Bob’s words')
  })

  it('restores a deleted AI picture with all versions on undo, and deletes it again on redo', () => {
    const { ann, bob, flush } = twoTabs({ ...blankBoardContent(), pictures: { t1: aiPicture } })
    ann.edit([{ op: 'delete', part: 'picture', id: 't1' }])
    flush()
    ann.undo()
    flush()
    expect(bob.content().pictures.t1).toEqual(aiPicture)
    ann.redo()
    flush()
    expect(bob.content().pictures.t1).toBeUndefined()
  })

  it('handles joined edits: cancels same-step create, stays separate for older records or after undo', () => {
    const { ann, bob, flush } = twoTabs()
    ann.edit(moveNote(40))
    ann.edit([{ op: 'create', part: 'note', id: 'n2', record: { ...note, order: 'a1', text: '' } }])
    flush()
    ann.edit([{ op: 'delete', part: 'note', id: 'n2' }], { join: true })
    flush()
    ann.undo()
    flush()
    expect(bob.content().notes.n2).toBeUndefined()
    expect(bob.content().notes.n1?.x).toBe(0)

    // Joined delete of an existing record stays its own step.
    ann.edit(moveNote(40))
    ann.edit(typeNote(''))
    ann.edit([{ op: 'delete', part: 'note', id: 'n1' }], { join: true })
    flush()
    ann.undo()
    flush()
    expect(bob.content().notes.n1).toMatchObject({ x: 40, text: '' })

    // Joined edit after an undo starts a fresh step.
    ann.edit(moveNote(70), { join: true })
    flush()
    ann.undo()
    flush()
    expect(bob.content().notes.n1?.x).toBe(40)
  })

  it('leaves a newly created record intact on undo when another person edited it', () => {
    const { ann, bob, flush } = twoTabs(blankBoardContent())
    ann.edit([{ op: 'create', part: 'note', id: 'n1', record: note }])
    flush()
    bob.edit(typeNote('Bob’s words'))
    flush()
    ann.undo()
    flush()
    expect(bob.content().notes.n1?.text).toBe('Bob’s words')
  })

  it('offers no edit or undo to view-only tabs, and drops rejected edits from undo', () => {
    const { ann, open, flush } = twoTabs()
    const rev = open('Rev', 'u3', 'view')
    expect(rev.edit(moveNote(1))).toBeNull()
    expect(rev.undo()).toBeNull()
    expect(rev.canUndo()).toBe(false)

    ann.edit([{ op: 'set', value: { part: 'note', id: 'n1', key: 'width' }, to: -5 }])
    flush()
    expect(ann.canUndo()).toBe(false)
  })

  it('puts back a rejected undo so the next press restores what remains', () => {
    const section = { title: 'Ideas', x: 0, y: 0, width: 600, height: 400, order: 'a0' }
    const pic = (x: number) => ({
      name: 'P',
      x,
      y: 10,
      width: 100,
      height: 100,
      order: 'a1',
      assetId: 'a',
      sectionId: 's1',
    })
    const { ann, bob, flush } = twoTabs({
      ...blankBoardContent(),
      sections: { s1: section },
      pictures: { p1: pic(10), p2: pic(200) },
    })
    ann.edit([
      { op: 'delete', part: 'section', id: 's1' },
      { op: 'set', value: { part: 'picture', id: 'p1', key: 'sectionId' } },
      { op: 'set', value: { part: 'picture', id: 'p2', key: 'sectionId' } },
    ])
    flush()
    ann.undo()
    bob.edit([{ op: 'delete', part: 'picture', id: 'p1' }])
    flush(bob, ann)
    expect(bob.content().sections.s1).toBeUndefined()
    expect(ann.canUndo()).toBe(true)
    ann.undo()
    flush()
    expect(bob.content().sections.s1).toEqual(section)
    expect(bob.content().pictures.p2?.sectionId).toBe('s1')
  })

  it('rebases in-flight undo after whole-board catch-up, and drops steps rejected while away', () => {
    const content = { ...blankBoardContent(), notes: { n1: note } }
    const tab = openBoardClient(content, { send: () => {} })
    sendWelcome(tab, content)
    tab.edit(moveNote(40))
    sendWelcome(tab, content, { seq: 5, catchUp: { board: { ...content, notes: { n1: { ...note, x: 90 } } } } })
    tab.receive({
      type: 'accepted',
      seq: 6,
      author: 1,
      changeSetId: 1,
      changes: moveNote(40),
      size: BoardState.fromRecords(content).size(),
    })
    expect(tab.undo()).not.toBeNull()
    expect(tab.content().notes.n1?.x).toBe(90)

    const tab2 = openBoardClient(content, { send: () => {} })
    sendWelcome(tab2, content)
    tab2.edit(moveNote(40))
    sendWelcome(tab2, content, { processed: { lastChangeSet: 1, rejected: [1] } })
    expect(tab2.canUndo()).toBe(false)
  })
})
