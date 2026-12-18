// Editor AI client/glass-bar state, asset placement audio clip uniqueness, scrub modifier continuity, and OKLab colour swap impact.
import { describe, expect, it, vi } from 'vitest'

import type { Editor } from '@dazbee/editor'
import type { AiFrameView, AiJobView, DesignAi } from '@dazbee/schema'

import { heldOver, RELOAD_MS, startAnswer } from './ai-client.ts'
import {
  closestKitColour,
  countSwapImpact,
  designColours,
  designColourUsages,
  oklabDistance,
} from './design-colours.ts'
import { frameOffer, unfinishedFrames, warmingUp } from './glass-bar.ts'
import { armsOnClick, type Placeable, placeAsset } from './place-asset.ts'
import { PX_PER_STEP, scrubBy, type ScrubField, startScrub } from './scrub.ts'

describe('AI client & glass-bar state', () => {
  it('classifies startAnswer outcomes (distinguishing unknown 502s from explicit refusals) and enforces heldOver TTL', () => {
    expect(startAnswer(201, { job: 'j1', briefId: 'b1' })).toEqual({ ok: true, job: 'j1' })
    expect(startAnswer(409, { error: 'Used up', refusal: 'used-up' })).toEqual({
      ok: false,
      refusal: 'used-up',
      message: 'Used up',
    })
    expect(startAnswer(502, null)).toEqual({ ok: false, refusal: null, message: '502', unknown: true })
    expect(startAnswer(503, { error: 'AI is paused', refusal: 'stopped' })).not.toHaveProperty('unknown')

    const id = 'a1b2c3d4-0000-4000-8000-000000000000'
    expect(heldOver(JSON.stringify({ id, at: 1000 }), 1000 + RELOAD_MS - 1)).toBe(id)
    expect(heldOver(JSON.stringify({ id, at: 1000 }), 1000 + RELOAD_MS)).toBeNull()
    expect(heldOver('{', 1000)).toBeNull()
  })

  it('computes frameOffer, unfinishedFrames, and 25s GPU warm-up threshold', () => {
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
    const ai: DesignAi = {
      frames: [
        frame('f1', 'editable', 'lay1'),
        frame('f2', 'editable', 'lay1'),
        frame('f3', 'arrived', 'lay1'),
        frame('f4', 'waiting'),
      ],
      jobs: [job('j1', 'round'), job('lay1', 'layering')],
      refines: [],
      briefs: [],
    }
    const design = {
      frames: { f1: {}, f2: {}, f3: {}, f4: {} },
      nodes: { 'lay1-f1-0_group': { parentId: 'f1' }, mine: { parentId: 'f2' } },
    }
    expect([
      frameOffer(ai, design, 'f1'),
      frameOffer(ai, design, 'f2'),
      frameOffer(ai, design, 'f3'),
      frameOffer(ai, design, 'f4'),
    ]).toEqual(['retry', 'unfinished', 'unfinished', 'working'])
    expect(unfinishedFrames(ai, design)).toEqual(['f2', 'f3'])

    const t0 = Date.parse(AT)
    const split = {
      kind: 'layering' as const,
      state: 'running' as const,
      createdAt: AT,
      calls: [{ index: 1, function: 'layer-split', state: 'running' as const }],
    }
    expect([warmingUp(split, t0 + 24_000), warmingUp(split, t0 + 25_000)]).toEqual([false, true])
  })
})

describe('placeAsset & scrub', () => {
  it('arms images only for mouse/pen clicks and assigns distinct clip IDs for rapid audio placements', () => {
    const photo: Placeable = { id: 'p', name: 'Photo', width: 400, height: 200, contentType: 'image/png' }
    const audio: Placeable = {
      id: 'a',
      name: 'Theme',
      width: 0,
      height: 0,
      contentType: 'audio/mpeg',
      mediaKind: 'audio',
      durationMs: 2500,
    }
    expect([armsOnClick(photo, 'mouse', 1), armsOnClick(photo, 'touch', 1), armsOnClick(audio, 'mouse', 1)]).toEqual([
      true,
      false,
      false,
    ])

    const run = vi.fn()
    const editor = {
      playback: { activeFrameId: () => 'f1', time: () => 0, setTimelineOpen: vi.fn() },
      frames: () => [{ id: 'f1' }],
      design: () => ({ frames: { f1: { width: 1080, height: 1080, timeline: { duration: 5, audio: [] } } } }),
      session: { run },
    } as unknown as Editor
    placeAsset(editor, 'w1', 'b1', audio)
    placeAsset(editor, 'w1', 'b1', audio)
    expect(run.mock.calls[0]?.[1]?.clip?.id).not.toBe(run.mock.calls[1]?.[1]?.clip?.id)
  })

  it('scrubs filled/stepped fields smoothly without jumping when Shift or Alt toggles mid-drag', () => {
    const NONE = { shiftKey: false, altKey: false }
    const SHIFT = { shiftKey: true, altKey: false }
    const ALT = { shiftKey: false, altKey: true }
    const opacity: ScrubField = { step: 1, min: 0, max: 100, range: [0, 100], width: 200 }
    const pos: ScrubField = { step: 1, min: -100_000, max: 100_000, range: null, width: 120 }
    const lh: ScrubField = { step: 0.05, min: 0.5, max: 10, range: [0.8, 2], width: 150 }

    const past = scrubBy(startScrub(80), opacity, 100, NONE)
    expect([past.value, scrubBy(past, opacity, -60, NONE).value, scrubBy(past, opacity, -80, NONE).value]).toEqual([
      100, 100, 90,
    ])
    const base = scrubBy(startScrub(80), pos, 20, NONE)
    const fast = scrubBy(scrubBy(base, pos, 0, SHIFT), pos, PX_PER_STEP, SHIFT)
    expect([base.value, fast.value, scrubBy(fast, pos, 0, NONE).value]).toEqual([90, 100, 100])
    const fine = scrubBy(scrubBy(startScrub(1.2), lh, 75, NONE), lh, 0, ALT)
    expect(fine.value).toBeCloseTo(1.8, 10)
  })
})

describe('designColours & swap impact', () => {
  it('deduplicates design colours, flags close OKLab kit matches, and excludes style-locked layers from swap impact', () => {
    const solid = (color: string) => ({ type: 'solid', color })
    expect(oklabDistance('#F4C531', '#F2C230')).toBeLessThan(0.02)
    expect(oklabDistance('#F4C531', '#1B3B2B')).toBeGreaterThan(0.3)

    const kit = [
      { token: 'primary', name: 'Primary', value: '#1B3B2BFF', hex: '#1B3B2B' },
      { token: 'accent', name: 'Accent', value: '#F2C230FF', hex: '#F2C230' },
    ]
    expect(closestKitColour('#F4C531', kit)?.token).toBe('accent')
    expect(closestKitColour('#F2C230', kit)).toBeNull()

    const design = {
      frames: { sq: { fills: [solid('#1B3B2BFF')] } },
      nodes: {
        n1: { parentId: 'sq', props: { fills: [solid('#F4C531FF')] } },
        n2: { parentId: 'wide', props: { fills: [solid('#F4C53180')] } },
        n3: { parentId: 'sq', lock: { style: true }, props: { fills: [solid('#F4C531FF')] } },
      },
    }
    expect(designColours(design)).toEqual(['#1B3B2B', '#F4C531'])
    expect(designColourUsages(design, kit, { primary: 'Primary', accent: 'Accent' })[0]).toMatchObject({
      hex: '#F4C531',
      layerCount: 3,
      closest: { token: 'accent' },
    })
    expect([countSwapImpact(design, '#F4C531'), countSwapImpact(design, '#F4C531', ['sq'])]).toEqual([2, 1])
  })
})
