import { describe, expect, it } from 'vitest'

import { blankBoardContent, type BoardContent, type BoardEntry, type BoardPicture } from '@dazbee/schema'

import { boardChanges, serverBoardWrite } from './server-write.ts'
import { firstBoardSaved } from './state.ts'

const member = { userId: 'u-ann', workspaceId: 'w-1' }

const take: BoardPicture = {
  name: 'Take 1',
  x: 0,
  y: 0,
  width: 1080,
  height: 1080,
  order: 'a0',
  ai: { state: 'waiting', versions: [] },
}

const saved = firstBoardSaved({ ...blankBoardContent(), pictures: { t1: take } }, 'sync-1')

/** A tab's note, accepted and journaled by the sync server but not folded yet. */
const noteEntry: BoardEntry = {
  entry: 1,
  kind: 'accepted',
  member,
  changeSet: {
    seq: 1,
    author: 1,
    changeSetId: 1,
    changes: [
      {
        op: 'create',
        part: 'note',
        id: 'n1',
        record: { x: 0, y: 0, width: 200, height: 120, order: 'a0', text: 'Keep me' },
      },
    ],
  },
  bytes: 100,
}

const section = { title: 'Ideas', x: 0, y: 0, width: 400, height: 300, order: 'a0' }

const arrive = (content: BoardContent): BoardContent => {
  const t1 = content.pictures.t1
  return t1
    ? {
        ...content,
        pictures: { ...content.pictures, t1: { ...t1, assetId: 'a-new', ai: { state: 'ready', versions: [] } } },
      }
    : content
}

describe('serverBoardWrite', () => {
  it('writes on the journal’s state, keeping a tab’s edit that is not folded yet, as the next entry', () => {
    const write = serverBoardWrite({ saved, journal: [noteEntry], lastEntry: 1 }, member, arrive)
    if (typeof write === 'string' || 'refused' in write) throw new Error(`no write: ${JSON.stringify(write)}`)
    expect(write.content.notes.n1?.text).toBe('Keep me')
    expect(write.content.pictures.t1).toMatchObject({ assetId: 'a-new', ai: { state: 'ready' } })
    expect(write.entry).toMatchObject({ entry: 2, changeSet: { seq: 2, author: 0, changeSetId: 0 } })
    expect(write.entry.changeSet.changes).toEqual([
      { op: 'set', value: { part: 'picture', id: 't1', key: 'ai' }, to: { state: 'ready', versions: [] } },
      { op: 'set', value: { part: 'picture', id: 't1', key: 'assetId' }, to: 'a-new' },
    ])
  })

  it('writes nothing for a change that gives back null or the same content', () => {
    expect(serverBoardWrite({ saved, journal: [], lastEntry: 0 }, member, () => null)).toBe('unchanged')
    expect(serverBoardWrite({ saved, journal: [], lastEntry: 0 }, member, (content) => content)).toBe('unchanged')
  })

  it('refuses a change that makes a record invalid', () => {
    const write = serverBoardWrite({ saved, journal: [], lastEntry: 0 }, member, (content) => ({
      ...content,
      pictures: { t1: { ...take, width: -5 } },
    }))
    expect(write).toMatchObject({ refused: 'invalid' })
  })

  it('refuses a picture with neither a picture shown nor an AI part', () => {
    const write = serverBoardWrite({ saved, journal: [], lastEntry: 0 }, member, (content) => ({
      ...content,
      pictures: { p1: { name: 'Ref', x: 0, y: 0, width: 10, height: 10, order: 'a1' } },
    }))
    expect(write).toMatchObject({ refused: 'invalid' })
  })
})

describe('boardChanges', () => {
  it('creates and deletes records whole, and sets or unsets the fields that differ', () => {
    const before: BoardContent = { ...blankBoardContent(), pictures: { t1: { ...take, starred: true } } }
    const after: BoardContent = {
      ...blankBoardContent(),
      pictures: { t1: { ...take, x: 40 } },
      sections: { s1: section },
    }
    expect(boardChanges(before, after)).toEqual([
      { op: 'set', value: { part: 'picture', id: 't1', key: 'x' }, to: 40 },
      { op: 'set', value: { part: 'picture', id: 't1', key: 'starred' } },
      { op: 'create', part: 'section', id: 's1', record: section },
    ])
    expect(boardChanges(after, blankBoardContent())).toEqual([
      { op: 'delete', part: 'picture', id: 't1' },
      { op: 'delete', part: 'section', id: 's1' },
    ])
  })

  it('diffs board pages cleanly', () => {
    const before = blankBoardContent()
    const after: BoardContent = {
      ...before,
      pages: { ...before.pages, p2: { name: 'Moodboard', order: 'a1' } },
    }
    expect(boardChanges(before, after)).toEqual([
      { op: 'create', part: 'page', id: 'p2', record: { name: 'Moodboard', order: 'a1' } },
    ])
  })
})
