import { createHash } from 'node:crypto'

import { afterEach, describe, expect, it, vi } from 'vitest'

import { blankBoardContent, type BoardContent, type BoardPicture, type BoardTabMessage } from '@dazbee/schema'

import { BOARD_TYPING_PAUSE_MS } from './history.ts'
import { type BoardSyncClient, firstBoardSaved, openBoardClient, openBoardServer } from './index.ts'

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

afterEach(() => {
  vi.useRealTimers()
})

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

  it('takes back a typing session as one step, and a pause starts the next', () => {
    vi.useFakeTimers()
    const { ann, bob, flush } = twoTabs()
    ann.edit(typeNote('H'), 'n1')
    ann.edit(typeNote('Hi'), 'n1')
    vi.advanceTimersByTime(BOARD_TYPING_PAUSE_MS - 1)
    ann.edit(typeNote('Hi!'), 'n1')
    vi.advanceTimersByTime(BOARD_TYPING_PAUSE_MS)
    ann.edit(typeNote('Hi! there'), 'n1')
    flush()
    ann.undo()
    flush()
    expect(bob.content().notes.n1?.text).toBe('Hi!')
    ann.undo()
    flush()
    expect(bob.content().notes.n1?.text).toBe('Hello')
    expect(ann.canUndo()).toBe(false)
  })

  it('ends a typing session when told, as when the tab is hidden', () => {
    const { ann, flush } = twoTabs()
    ann.edit(typeNote('A'), 'n1')
    ann.endTyping()
    ann.edit(typeNote('AB'), 'n1')
    flush()
    ann.undo()
    flush()
    expect(ann.content().notes.n1?.text).toBe('A')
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

  it('leaves a record it made when another person wrote in it since', () => {
    const { ann, bob, flush } = twoTabs(blankBoardContent())
    ann.edit([{ op: 'create', part: 'note', id: 'n1', record: note }])
    flush()
    bob.edit(typeNote('Bob’s words'), 'n1')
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

  it('drops a rejected step from both stacks', () => {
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
})
