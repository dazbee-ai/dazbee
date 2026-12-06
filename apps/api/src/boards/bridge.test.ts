import { describe, expect, it } from 'vitest'

import { blankBoardContent, type BoardTake } from '@dazbee/schema'

import { latestTakeOf, withPicture } from './bridge.ts'

const take = (order: string, patch: Partial<BoardTake> = {}): BoardTake => ({
  name: 'Take',
  x: 10,
  y: 20,
  width: 1080,
  height: 1080,
  order,
  state: 'ready',
  versions: [],
  ...patch,
})

describe('latestTakeOf', () => {
  it('finds the last take by order linked to the design', () => {
    const content = {
      ...blankBoardContent(),
      takes: {
        a: take('a0', { designId: 'des_1' }),
        b: take('a2', { designId: 'des_1' }),
        c: take('a3', { designId: 'des_2' }),
        d: take('a1', { designId: 'des_1' }),
      },
    }
    expect(latestTakeOf(content, 'des_1')?.[0]).toBe('b')
    expect(latestTakeOf(content, 'des_3')).toBeUndefined()
  })
})

describe('withPicture', () => {
  it('keeps the take in its place and keeps its old picture among its versions', () => {
    const old = take('a0', { assetId: 'ast_old', sectionId: 'sec_1', designId: 'des_1' })
    const next = withPicture(old, { assetId: 'ast_new', name: 'New', width: 1080, height: 1350 }, 'T')
    expect(next).toMatchObject({ x: 10, y: 20, sectionId: 'sec_1', assetId: 'ast_new', height: 1350, name: 'New' })
    expect(next.versions.map((v) => v.assetId)).toEqual(['ast_old', 'ast_new'])
  })

  it('adds nothing to the versions for the picture the take already shows', () => {
    const old = take('a0', { assetId: 'ast_same' })
    expect(withPicture(old, { assetId: 'ast_same', name: 'Take', width: 1080, height: 1080 }).versions).toEqual([
      { assetId: 'ast_same', createdAt: expect.any(String) },
    ])
  })
})
