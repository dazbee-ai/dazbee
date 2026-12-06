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

/** A design of frames `frameIds`, frame f1 holding a layer the layering job lay1 placed and one a person added. */
const design = (frameIds: string[]) => ({
  frames: Object.fromEntries(frameIds.map((id) => [id, {}])),
  nodes: {
    'lay1-f1-0_group': { parentId: 'f1' },
    'lay1-f1-0': { parentId: 'lay1-f1-0_group' },
    mine: { parentId: 'f2' },
  },
})

describe('frameOffer', () => {
  const placed = design(['f1', 'f2', 'f3', 'f4'])

  it('offers Retry layers on a frame made editable that holds its layers, and Working… while it waits or is layered', () => {
    const read = ai([frame('f1', 'editable', 'lay1'), frame('f2', 'waiting'), frame('f3', 'layering', 'lay1')])
    expect(frameOffer(read, placed, 'f1')).toBe('retry')
    expect(frameOffer(read, placed, 'f2')).toBe('working')
    expect(frameOffer(read, placed, 'f3')).toBe('working')
  })

  it('offers Try again on a frame whose layers didn’t finish, and nothing on a picture never layered', () => {
    const read = ai([frame('f2', 'editable', 'lay1'), frame('f3', 'arrived', 'lay1'), frame('f4', 'arrived')])
    expect(frameOffer(read, placed, 'f2')).toBe('unfinished')
    expect(frameOffer(read, placed, 'f3')).toBe('unfinished')
    expect(frameOffer(read, placed, 'f4')).toBeNull()
  })

  it('offers nothing on a frame that isn’t one of the design’s AI frames, or one the design no longer has', () => {
    const read = ai([frame('f1', 'editable', 'lay1'), frame('gone', 'editable', 'lay1')])
    expect(frameOffer(read, placed, 'f2')).toBeNull()
    expect(frameOffer(read, placed, 'gone')).toBeNull()
    expect(frameOffer(read, placed, null)).toBeNull()
    expect(frameOffer(null, placed, 'f1')).toBeNull()
  })
})

describe('unfinishedFrames', () => {
  it('names each frame whose layering failed, ended with its picture back or placed no layer', () => {
    const read = ai([
      frame('f1', 'editable', 'lay1'),
      frame('f2', 'editable', 'lay1'),
      frame('f3', 'arrived', 'lay1'),
      frame('f4', 'arrived'),
      frame('gone', 'arrived', 'lay1'),
    ])
    expect(unfinishedFrames(read, design(['f1', 'f2', 'f3', 'f4']))).toEqual(['f2', 'f3'])
    expect(unfinishedFrames(null, design(['f1']))).toEqual([])
  })
})

describe('startSaid', () => {
  it('says why a retry didn’t start: its refusal, none given, or a lost answer', () => {
    expect(startSaid({ refusal: 'used-up' })).toBe('usedUp')
    expect(startSaid({ refusal: 'stopped' })).toBe('paused')
    expect(startSaid({ refusal: 'not-allowed' })).toBe('notAllowed')
    expect(startSaid({ refusal: null })).toBe('notStarted')
    expect(startSaid({ refusal: null, unknown: true })).toBe('unknown')
  })
})

describe('glassPlace', () => {
  const at = { width: 200, height: 40, room: 1000, under: 60 }

  it('centres the bar over the frame, above its label', () => {
    expect(glassPlace({ ...at, frame: { left: 300, right: 700 }, label: 400 })).toEqual({ left: 400, top: 352 })
  })

  it('lifts the bar above the title of the frame’s section where it would cover it', () => {
    const title = { x: 250, y: 330, width: 400, height: 30 }
    expect(glassPlace({ ...at, frame: { left: 300, right: 700 }, label: 400, title })).toEqual({ left: 400, top: 282 })
    const aside = { ...title, x: 700 }
    expect(glassPlace({ ...at, frame: { left: 300, right: 700 }, label: 400, title: aside }).top).toBe(352)
  })

  it('keeps the bar inside the stage’s sides and below the top islands', () => {
    expect(glassPlace({ ...at, frame: { left: -500, right: 100 }, label: 50 })).toEqual({ left: 8, top: 68 })
    expect(glassPlace({ ...at, frame: { left: 900, right: 1400 }, label: 400 }).left).toBe(792)
  })
})

describe('warmingUp', () => {
  const job = (state: 'running' | 'done', split: 'running' | 'done', kind: 'layering' | 'round' = 'layering') => ({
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
  const at = Date.parse(AT)

  it('is true once the split has run 25 s with no layers made', () => {
    expect(warmingUp(job('running', 'running'), at + 24_000)).toBe(false)
    expect(warmingUp(job('running', 'running'), at + 25_000)).toBe(true)
    expect(warmingUp(job('running', 'done'), at + 60_000)).toBe(false)
    expect(warmingUp(job('done', 'running'), at + 60_000)).toBe(false)
    expect(warmingUp(job('running', 'running', 'round'), at + 60_000)).toBe(false)
  })
})
