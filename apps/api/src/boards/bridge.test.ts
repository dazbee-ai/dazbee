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
  it('picks the latest snapshot by timestamp (not order) and keeps existing name unless overridden', () => {
    const content = boardWith({
      early: take('a9', { snapshotOf: 'des_1', snapshotAt: '2026-12-01T10:00:00.000Z', designId: 'des_1' }),
      late: take(
        'a1',
        { snapshotOf: 'des_1', snapshotAt: '2026-12-02T10:00:00.000Z', designId: 'des_1' },
        { name: 'Renamed' },
      ),
      other: take('a5', { snapshotOf: 'des_2', snapshotAt: '2026-12-03T10:00:00.000Z' }),
    })
    const updated = updatedSnapshot(content, 'des_1', picture, '2026-12-06T10:00:00.000Z')
    expect(updated?.[0]).toBe('late')
    expect(updated?.[1]).toMatchObject({
      name: 'Renamed',
      assetId: 'ast_new',
      ai: { snapshotAt: '2026-12-06T10:00:00.000Z' },
    })
    expect(updatedSnapshot(content, 'des_1', { ...picture, name: 'Given' })?.[1].name).toBe('Given')
  })

  it('returns undefined when no ready snapshot exists (empty, Make-editable-only, or waiting/running/failed)', () => {
    expect(updatedSnapshot(boardWith({}), 'des_1', picture)).toBeUndefined()
    expect(
      updatedSnapshot(boardWith({ ai: take('a0', { designId: 'des_1' }, { assetId: 'ast_ai' }) }), 'des_1', picture),
    ).toBeUndefined()
    for (const state of ['waiting', 'running', 'failed'] as const) {
      const content = boardWith({
        snap: take('a0', { snapshotOf: 'des_1', snapshotAt: '2026-12-01T10:00:00.000Z', state }),
      })
      expect(updatedSnapshot(content, 'des_1', picture)).toBeUndefined()
    }
  })
})

describe('withPicture', () => {
  it('replaces the picture in place, appending versions only when the asset changed', () => {
    const old = take('a0', { designId: 'des_1' }, { assetId: 'ast_old', sectionId: 'sec_1' })
    const next = withPicture(old, { assetId: 'ast_new', name: 'New', width: 1080, height: 1350 }, 'T')
    expect(next).toMatchObject({ x: 10, y: 20, sectionId: 'sec_1', assetId: 'ast_new', height: 1350, name: 'New' })
    expect(next.ai?.versions.map((v) => v.assetId)).toEqual(['ast_old', 'ast_new'])

    const same = withPicture(take('a0', {}, { assetId: 'ast_same' }), {
      assetId: 'ast_same',
      name: 'Take',
      width: 1080,
      height: 1080,
    })
    expect(same.ai?.versions).toEqual([{ assetId: 'ast_same', createdAt: expect.any(String) }])
  })
})
