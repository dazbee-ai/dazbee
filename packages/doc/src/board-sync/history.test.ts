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

/** Two editor tabs on one sync server; `flush` delivers what they sent, in the order given. */
function twoTabs(content: BoardContent = { ...blankBoardContent(), notes: { n1: note } }) {
  const server = openBoardServer({ saved: firstBoardSaved(content, 'sync-h'), journal: [] }, { hashSecret })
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
  const open = (name: string, userId: string) => {
    const out: BoardTabMessage[] = []
    const tab = openBoardClient(content, { send: (m) => out.push(m) })
    const joined = server.join(tab.hello(`tok-${name}`), {
      member: { userId, workspaceId: 'w1' },
      name,
      access: 'edit',
    })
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
  /** A change set the server writes itself (an AI arrival), as every tab gets it. */
  const arrive = (changes: Parameters<BoardSyncClient['edit']>[0]) => {
    for (const tab of tabs.values())
      tab.receive({ type: 'accepted', seq: 1_000, author: 0, changeSetId: 0, changes, size: server.state().size() })
  }
  return { ann, bob, flush, arrive, server }
}

const moveNote = (x: number) => [{ op: 'set' as const, value: { part: 'note' as const, id: 'n1', key: 'x' }, to: x }]
const typeNote = (text: string) => [
  { op: 'set' as const, value: { part: 'note' as const, id: 'n1', key: 'text' }, to: text },
]

describe('Board undo and redo', () => {
  it('undoes and redoes a move through sync, and another tab sees both live', () => {
    const { ann, bob, flush } = twoTabs()
    ann.edit(moveNote(40))
    flush()
    expect(ann.undo()).not.toBeNull()
    flush()
    expect(bob.content().notes.n1?.x).toBe(0)
    expect(ann.redo()).not.toBeNull()
    flush()
    expect(bob.content().notes.n1?.x).toBe(40)
    expect(ann.canRedo()).toBe(false)
  })

  it('undoes only its own tab’s steps', () => {
    const { ann, bob, flush } = twoTabs()
    bob.edit(moveNote(40))
    flush()
    expect(ann.canUndo()).toBe(false)
    expect(ann.undo()).toBeNull()
  })

  it('keeps a value another person wrote after the step', () => {
    const { ann, bob, flush } = twoTabs()
    ann.edit([...moveNote(40), ...typeNote('Mine')])
    flush()
    bob.edit(moveNote(90))
    flush()
    ann.undo()
    flush()
    expect(bob.content().notes.n1).toMatchObject({ x: 90, text: 'Hello' })
  })

  it('puts back what another person wrote first when the server ordered theirs before the step', () => {
    const { ann, bob, flush } = twoTabs()
    ann.edit(moveNote(40))
    bob.edit(moveNote(90))
    flush(bob, ann)
    expect(bob.content().notes.n1?.x).toBe(40)
    ann.undo()
    flush()
    expect(bob.content().notes.n1?.x).toBe(90)
  })

  it('brings a deleted record back whole and deletes it again on redo', () => {
    const { ann, bob, flush } = twoTabs()
    ann.edit([{ op: 'delete', part: 'note', id: 'n1' }])
    flush()
    ann.undo()
    flush()
    expect(bob.content().notes.n1).toEqual(note)
    ann.redo()
    flush()
    expect(bob.content().notes.n1).toBeUndefined()
  })

  it('joins a delete into the step that made the record, so undo neither brings it back nor takes back more', () => {
    const { ann, bob, flush } = twoTabs()
    ann.edit(moveNote(40))
    ann.edit([{ op: 'create', part: 'note', id: 'n2', record: { ...note, order: 'a1', text: '' } }])
    flush()
    ann.edit([{ op: 'delete', part: 'note', id: 'n2' }], { join: true })
    flush()
    expect(bob.content().notes.n2).toBeUndefined()
    ann.undo()
    flush()
    expect(bob.content().notes.n2).toBeUndefined()
    expect(bob.content().notes.n1?.x).toBe(0)
  })

  it('keeps a delete of a record the last step didn’t make as a step of its own', () => {
    const { ann, bob, flush } = twoTabs()
    ann.edit(moveNote(40))
    ann.edit(typeNote(''))
    ann.edit([{ op: 'delete', part: 'note', id: 'n1' }], { join: true })
    flush()
    ann.undo()
    flush()
    expect(bob.content().notes.n1).toMatchObject({ x: 40, text: '' })
    ann.undo()
    ann.undo()
    flush()
    expect(bob.content().notes.n1).toMatchObject({ x: 0, text: 'Hello' })
  })

  it('makes a joined edit a step of its own after an undo', () => {
    const { ann, bob, flush } = twoTabs()
    ann.edit(moveNote(40))
    ann.undo()
    ann.edit(moveNote(70), { join: true })
    flush()
    ann.undo()
    flush()
    expect(bob.content().notes.n1?.x).toBe(0)
  })

  it('leaves a record it made when another person wrote in it since', () => {
    const { ann, bob, flush } = twoTabs(blankBoardContent())
    ann.edit([{ op: 'create', part: 'note', id: 'n1', record: note }])
    flush()
    bob.edit(typeNote('Bob’s words'))
    flush()
    ann.undo()
    flush()
    expect(bob.content().notes.n1?.text).toBe('Bob’s words')
  })

  it('never undoes a picture an AI round added', () => {
    const { ann, arrive } = twoTabs()
    arrive([{ op: 'create', part: 'picture', id: 't1', record: aiPicture }])
    expect(ann.undo()).toBeNull()
    expect(ann.content().pictures.t1).toEqual(aiPicture)
  })

  it('brings back a deleted AI picture with all its versions', () => {
    const { ann, bob, flush } = twoTabs({ ...blankBoardContent(), pictures: { t1: aiPicture } })
    ann.edit([{ op: 'delete', part: 'picture', id: 't1' }])
    flush()
    ann.undo()
    flush()
    expect(bob.content().pictures.t1).toEqual(aiPicture)
  })

  it('drops a rejected edit from both stacks', () => {
    const { ann, flush } = twoTabs()
    ann.edit([{ op: 'set', value: { part: 'note', id: 'n1', key: 'width' }, to: -5 }])
    flush()
    expect(ann.canUndo()).toBe(false)
  })

  it('offers no undo to a tab with view access', () => {
    const content = blankBoardContent()
    const server = openBoardServer({ saved: firstBoardSaved(content, 'sync-v'), journal: [] }, { hashSecret })
    const tab = openBoardClient(content, { send: () => {} })
    const joined = server.join(tab.hello('tok'), {
      member: { userId: 'u3', workspaceId: 'w1' },
      name: 'Rev',
      access: 'view',
    })
    if ('close' in joined) throw new Error(joined.reason)
    for (const item of joined.out) tab.receive(item.message)
    expect(tab.edit(moveNote(1))).toBeNull()
    expect(tab.undo()).toBeNull()
    expect(tab.canUndo()).toBe(false)
  })

  it('puts back a rejected undo, so the next press brings back what is left', () => {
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

  it('brings back a deleted record as another person left it when theirs was ordered first', () => {
    const { ann, bob, flush } = twoTabs()
    ann.edit([{ op: 'delete', part: 'note', id: 'n1' }])
    bob.edit(typeNote('Bob’s words'))
    flush(bob, ann)
    ann.undo()
    flush()
    expect(bob.content().notes.n1?.text).toBe('Bob’s words')
  })

  it('puts back what the board held when a step in flight lands after a whole-board catch-up', () => {
    const content = { ...blankBoardContent(), notes: { n1: note } }
    const tab = openBoardClient(content, { send: () => {} })
    const size = BoardState.fromRecords(content).size()
    const welcome = (
      seq: number,
      catchUp: Extract<BoardServerMessage, { type: 'welcome' }>['catchUp'],
      processed = { lastChangeSet: 0, rejected: [] as number[] },
    ) =>
      tab.receive({
        type: 'welcome',
        syncId: 's',
        tabId: 1,
        seq,
        secret: 'x',
        access: 'edit',
        size,
        tabs: { 1: 'Ann' },
        processed,
        catchUp,
        presence: true,
        presenceNote: true,
        presencePage: true,
      })
    welcome(0, { changeSets: [] })
    tab.edit(moveNote(40))
    // Bob moved the note to 90 while Ann was away; the server sends the whole board.
    welcome(5, { board: { ...content, notes: { n1: { ...note, x: 90 } } } })
    tab.receive({ type: 'accepted', seq: 6, author: 1, changeSetId: 1, changes: moveNote(40), size })
    expect(tab.undo()).not.toBeNull()
    expect(tab.content().notes.n1?.x).toBe(90)
  })

  it('drops a step whose edit the server rejected while the tab was away', () => {
    const content = { ...blankBoardContent(), notes: { n1: note } }
    const tab = openBoardClient(content, { send: () => {} })
    const welcome = (processed: { lastChangeSet: number; rejected: number[] }) =>
      tab.receive({
        type: 'welcome',
        syncId: 's',
        tabId: 1,
        seq: 0,
        secret: 'x',
        access: 'edit',
        size: BoardState.fromRecords(content).size(),
        tabs: { 1: 'Ann' },
        processed,
        catchUp: { changeSets: [] },
        presence: true,
        presenceNote: true,
        presencePage: true,
      })
    welcome({ lastChangeSet: 0, rejected: [] })
    tab.edit(moveNote(40))
    welcome({ lastChangeSet: 1, rejected: [1] })
    expect(tab.canUndo()).toBe(false)
  })
})
