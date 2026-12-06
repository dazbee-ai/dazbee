import { describe, expect, it } from 'vitest'

import { blankBoardContent, type BoardPicture, type PictureAi } from '@dazbee/schema'

import { updatedSnapshot, withPicture } from './bridge.ts'

const take = (
  order: string,
  ai: Partial<PictureAi> = {},
  patch: Partial<Omit<BoardPicture, 'ai'>> = {},
): BoardPicture => ({
  name: 'Take',
  x: 10,
  y: 20,
  width: 1080,
  height: 1080,
  order,
  ...patch,
  ai: { state: 'ready', versions: [], ...ai },
})

const boardWith = (pictures: Record<string, BoardPicture>) => ({ ...blankBoardContent(), pictures })

const picture = { assetId: 'ast_new', width: 1080, height: 1350 }

describe('updatedSnapshot', () => {
  it('replaces the latest snapshot by when it was taken, not by stacking order', () => {
    const content = boardWith({
      early: take('a9', { snapshotOf: 'des_1', snapshotAt: '2026-12-01T10:00:00.000Z', designId: 'des_1' }),
      late: take('a1', { snapshotOf: 'des_1', snapshotAt: '2026-12-02T10:00:00.000Z', designId: 'des_1' }),
      other: take('a5', { snapshotOf: 'des_2', snapshotAt: '2026-12-03T10:00:00.000Z' }),
    })
    const updated = updatedSnapshot(content, 'des_1', picture, '2026-12-06T10:00:00.000Z')
    expect(updated?.[0]).toBe('late')
    expect(updated?.[1]).toMatchObject({ assetId: 'ast_new', ai: { snapshotAt: '2026-12-06T10:00:00.000Z' } })
  })

  it('leaves a take Make editable linked to the design alone, so a new take lands', () => {
    const content = boardWith({ ai: take('a0', { designId: 'des_1' }, { assetId: 'ast_ai' }) })
    expect(updatedSnapshot(content, 'des_1', picture)).toBeUndefined()
  })

  it('lands a new take when the design has no snapshot on the board', () => {
    expect(updatedSnapshot(boardWith({}), 'des_1', picture)).toBeUndefined()
  })

  it('lands a new take once the design’s snapshot was deleted from the board', () => {
    const content = boardWith({
      snap: take('a0', { snapshotOf: 'des_1', snapshotAt: '2026-12-01T10:00:00.000Z' }),
    })
    expect(updatedSnapshot(content, 'des_1', picture)?.[0]).toBe('snap')
    const pictures: Record<string, BoardPicture> = { ...content.pictures }
    delete pictures.snap
    expect(updatedSnapshot(boardWith(pictures), 'des_1', picture)).toBeUndefined()
  })

  it.each(['waiting', 'running', 'failed'] as const)('lands a new take when the latest snapshot is %s', (state) => {
    const content = boardWith({
      snap: take('a0', { snapshotOf: 'des_1', snapshotAt: '2026-12-01T10:00:00.000Z', state }),
    })
    expect(updatedSnapshot(content, 'des_1', picture)).toBeUndefined()
  })

  it('keeps a name the person gave the take unless a name is given', () => {
    const content = boardWith({
      snap: take('a0', { snapshotOf: 'des_1', snapshotAt: '2026-12-01T10:00:00.000Z' }, { name: 'Renamed' }),
    })
    expect(updatedSnapshot(content, 'des_1', picture)?.[1].name).toBe('Renamed')
    expect(updatedSnapshot(content, 'des_1', { ...picture, name: 'Given' })?.[1].name).toBe('Given')
  })
})

describe('withPicture', () => {
  it('keeps the take in its place and keeps its old picture among its versions', () => {
    const old = take('a0', { designId: 'des_1' }, { assetId: 'ast_old', sectionId: 'sec_1' })
    const next = withPicture(old, { assetId: 'ast_new', name: 'New', width: 1080, height: 1350 }, 'T')
    expect(next).toMatchObject({ x: 10, y: 20, sectionId: 'sec_1', assetId: 'ast_new', height: 1350, name: 'New' })
    expect(next.ai?.versions.map((v) => v.assetId)).toEqual(['ast_old', 'ast_new'])
  })

  it('adds nothing to the versions for the picture the take already shows', () => {
    const old = take('a0', {}, { assetId: 'ast_same' })
    expect(withPicture(old, { assetId: 'ast_same', name: 'Take', width: 1080, height: 1080 }).ai?.versions).toEqual([
      { assetId: 'ast_same', createdAt: expect.any(String) },
    ])
  })
})
