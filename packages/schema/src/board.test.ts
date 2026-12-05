import { describe, expect, it } from 'vitest'

import {
  blankBoardContent,
  BoardMakeEditable,
  BoardSnapshotFromDesign,
  CreateBoard,
  parseBoardContent,
  summarizeBoardContent,
  UpdateBoard,
} from './board.ts'

const sampleContent = () => ({
  sections: { sec_1: { title: 'Minimal Studio', order: 'a0' } },
  takes: {
    take_1: {
      name: 'Glass Skin',
      x: 0,
      y: 0,
      width: 1080,
      height: 1350,
      order: 'a0',
      sectionId: 'sec_1',
      state: 'ready' as const,
      assetId: 'asset_1',
      versions: [],
    },
    take_2: {
      name: 'Night Repair',
      x: 1120,
      y: 0,
      width: 1080,
      height: 1350,
      order: 'a1',
      sectionId: 'sec_1',
      state: 'waiting' as const,
      versions: [],
    },
  },
  refs: {
    ref_1: {
      name: 'Competitor Ref',
      x: 0,
      y: 1500,
      width: 800,
      height: 800,
      order: 'a0',
      assetId: 'asset_ref',
    },
  },
  notes: {
    note_1: {
      x: 2400,
      y: 0,
      width: 300,
      height: 220,
      order: 'a0',
      text: 'Client prefers clean stone background',
    },
  },
  connectors: { conn_1: { from: 'take_1', to: 'take_2', order: 'a0' } },
  comments: {},
})

describe('blankBoardContent', () => {
  it('returns an empty valid board', () => {
    const parsed = parseBoardContent(blankBoardContent())
    expect(parsed.success).toBe(true)
  })
})

describe('parseBoardContent', () => {
  it('accepts sections, takes, refs, notes and connectors', () => {
    const parsed = parseBoardContent(sampleContent())
    expect(parsed.success).toBe(true)
  })

  it('rejects untrimmed section titles', () => {
    const bad = { ...blankBoardContent(), sections: { s1: { title: '  Padded  ', order: 'a0' } } }
    expect(parseBoardContent(bad).success).toBe(false)
  })
})

describe('summarizeBoardContent', () => {
  it('counts takes and sections and fills up to 4 preview asset ids', () => {
    const summary = summarizeBoardContent(sampleContent())
    expect(summary).toEqual({
      takeCount: 2,
      sectionCount: 1,
      previewAssetIds: ['asset_1', 'asset_ref'],
    })
  })
})

describe('CreateBoard & UpdateBoard', () => {
  it('allows creating a loose draft board with no fields', () => {
    expect(CreateBoard.safeParse({}).success).toBe(true)
  })

  it('requires at least one field on update', () => {
    expect(UpdateBoard.safeParse({}).success).toBe(false)
    expect(UpdateBoard.safeParse({ projectId: 'proj_1' }).success).toBe(true)
  })
})

describe('BoardMakeEditable & BoardSnapshotFromDesign', () => {
  it('requires at least one take id', () => {
    expect(BoardMakeEditable.safeParse({ takeIds: [] }).success).toBe(false)
    expect(BoardMakeEditable.safeParse({ takeIds: ['take_1'] }).success).toBe(true)
  })

  it('validates snapshot source design and frame', () => {
    expect(BoardSnapshotFromDesign.safeParse({ designId: 'des_1', frameId: 'frm_1' }).success).toBe(true)
  })
})
