import { describe, expect, it } from 'vitest'

import type { AiFrameView, AiJobView, DesignAi } from '@dazbee/schema'

import { frameOffer, glassPlace, startSaid, unfinishedFrames, warmingUp } from './glass-bar.ts'

const AT = '2026-11-27T10:00:00.000Z'
const frame = (frameId: string, state: AiFrameView['state'], jobId = 'j1'): AiFrameView => ({
  frameId,
  briefId: null,
  jobId,
  callIndex: 0,
  kind: 'draft',
  state,
  assetId: 'pic',
  updatedAt: AT,
})
const job = (id: string, kind: AiJobView['kind']): AiJobView => ({
  id,
  kind,
  state: 'done',
  output: null,
  calls: [],
  error: null,
  createdAt: AT,
  endedAt: AT,
})
const ai = (frames: AiFrameView[]): DesignAi => ({
  frames,
  jobs: [job('j1', 'round'), job('lay1', 'layering')],
  refines: [],
  briefs: [],
})
const design = (frameIds: string[]) => ({
  frames: Object.fromEntries(frameIds.map((id) => [id, {}])),
  nodes: {
    'lay1-f1-0_group': { parentId: 'f1' },
    'lay1-f1-0': { parentId: 'lay1-f1-0_group' },
    mine: { parentId: 'f2' },
  },
})

describe('frameOffer & unfinishedFrames', () => {
  it('classifies retry/working/unfinished/null offers and lists unfinished frames', () => {
    const placed = design(['f1', 'f2', 'f3', 'f4'])
    const active = ai([frame('f1', 'editable', 'lay1'), frame('f2', 'waiting'), frame('f3', 'layering', 'lay1')])
    expect([
      frameOffer(active, placed, 'f1'),
      frameOffer(active, placed, 'f2'),
      frameOffer(active, placed, 'f3'),
    ]).toEqual(['retry', 'working', 'working'])

    const mixed = ai([
      frame('f1', 'editable', 'lay1'),
      frame('f2', 'editable', 'lay1'),
      frame('f3', 'arrived', 'lay1'),
      frame('f4', 'arrived'),
      frame('gone', 'arrived', 'lay1'),
    ])
    expect([
      frameOffer(mixed, placed, 'f2'),
      frameOffer(mixed, placed, 'f3'),
      frameOffer(mixed, placed, 'f4'),
      frameOffer(mixed, placed, 'gone'),
      frameOffer(mixed, placed, null),
      frameOffer(null, placed, 'f1'),
    ]).toEqual(['unfinished', 'unfinished', null, null, null, null])
    expect(unfinishedFrames(mixed, placed)).toEqual(['f2', 'f3'])
    expect(unfinishedFrames(null, design(['f1']))).toEqual([])
  })
})

describe('startSaid, glassPlace & warmingUp', () => {
  it('maps refusal reasons, places bar clear of labels/titles/edges, and detects 25 s split warm-up', () => {
    expect([
      startSaid({ refusal: 'used-up' }),
      startSaid({ refusal: 'stopped' }),
      startSaid({ refusal: 'not-allowed' }),
      startSaid({ refusal: null }),
      startSaid({ refusal: null, unknown: true }),
    ]).toEqual(['usedUp', 'paused', 'notAllowed', 'notStarted', 'unknown'])

    const at = { width: 200, height: 40, room: 1000, under: 60 }
    const title = { x: 250, y: 330, width: 400, height: 30 }
    expect(glassPlace({ ...at, frame: { left: 300, right: 700 }, label: 400 })).toEqual({ left: 400, top: 352 })
    expect(glassPlace({ ...at, frame: { left: 300, right: 700 }, label: 400, title })).toEqual({ left: 400, top: 282 })
    expect(glassPlace({ ...at, frame: { left: 300, right: 700 }, label: 400, title: { ...title, x: 700 } }).top).toBe(
      352,
    )
    expect(glassPlace({ ...at, frame: { left: -500, right: 100 }, label: 50 })).toEqual({ left: 8, top: 68 })
    expect(glassPlace({ ...at, frame: { left: 900, right: 1400 }, label: 400 }).left).toBe(792)

    const splitJob = (
      state: 'running' | 'done',
      split: 'running' | 'done',
      kind: 'layering' | 'round' = 'layering',
    ) => ({
      kind,
      state,
      createdAt: AT,
      calls:
        split === 'done'
          ? [
              {
                index: 1,
                function: 'layer-split',
                state: 'done' as const,
                output: { kind: 'layers' as const, layers: [], gpuSeconds: 1 },
              },
            ]
          : [{ index: 1, function: 'layer-split', state: 'running' as const }],
    })
    const t0 = Date.parse(AT)
    expect([
      warmingUp(splitJob('running', 'running'), t0 + 24_000),
      warmingUp(splitJob('running', 'running'), t0 + 25_000),
      warmingUp(splitJob('running', 'done'), t0 + 60_000),
      warmingUp(splitJob('done', 'running'), t0 + 60_000),
      warmingUp(splitJob('running', 'running', 'round'), t0 + 60_000),
    ]).toEqual([false, true, false, false, false])
  })
})
