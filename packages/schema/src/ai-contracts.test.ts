import { describe, expect, it } from 'vitest'
import type { z } from 'zod'

import { CallOutput, CallsInput, MAX_PICTURE_LABEL, MAX_TEXT_PICTURES, referenceCount, TextCall } from './ai.ts'
import { LAYERING_CALL } from './ai-api.ts'
import {
  AI_FEATURE_INPUTS,
  answerSchema,
  briefDesignOf,
  briefTitle,
  FLOW_ANSWERS,
  isAiSize,
  LayeringInput,
  LayerPlanAnswer,
  parseFeatureJob,
  parseStoredRoundPlan,
  PICTURE_NAME,
  pictureLayerOf,
  planRound,
  ProductLayerPlanAnswer,
  ReadingAnswer,
  ReferenceReadAnswer,
  RefineInput,
  RefinePlanAnswer,
  ResizeInput,
  RoundInput,
  RoundPlanAnswer,
  TryAgainInput,
  WAITING_FILL,
  withDraftShown,
} from './ai-flow.ts'
import { Design } from './design.ts'
import { FRAME_GAP } from './frames.ts'
import { MatchAnswer, MatchJob, MatchKit, MAX_MATCH_PICTURE_BYTES, Piece } from './matching.ts'

const issues = (schema: z.ZodType, value: unknown) =>
  schema.safeParse(value).error?.issues.map((i) => i.path.join('.')) ?? []

const ad = (kind: string, shows_product = true) => ({
  kind,
  shows_product,
  idea: 'Morning ritual.',
  arrangement: 'The cup large at the left, the texts at the right.',
  picture: 'The whole cup alone, from the front.',
  prompt: 'A finished, professional square ad for a coffee.',
})

const ROUND_PLAN = {
  brand: 'Warm and calm.',
  ads: [
    ad('hero product shot', true),
    ad('offer card', false),
    ad('editorial lifestyle', true),
    ad('review card', false),
  ],
}

const frameRef = (n: number) => ({ frameId: `frame-${n}`, pictureLayerId: `picture-${n}` })

const ROUND_INPUT = {
  brandId: 'brand-1',
  designId: 'design-1',
  briefId: 'brief-1',
  sectionId: 'section-1',
  frames: [frameRef(1), frameRef(2), frameRef(3), frameRef(4)],
  words: 'Diwali serum sale, 20% off',
  pictures: ['workspaces/w/originals/product'],
  size: { width: 1080, height: 1080 },
  brand: { name: 'Harbour', colors: ['#14213D'], fonts: ['Lora'], voice: 'Warm' },
}

const pngOf = (width: number, height: number, bytes = 64) => {
  const png = new Uint8Array(bytes)
  const view = new DataView(png.buffer)
  png.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52])
  view.setUint32(16, width)
  view.setUint32(20, height)
  return Buffer.from(png).toString('base64')
}

function objectsOf(schema: unknown): Record<string, unknown>[] {
  if (!schema || typeof schema !== 'object') return []
  const own = (schema as { type?: unknown }).type === 'object' ? [schema as Record<string, unknown>] : []
  return [...own, ...Object.values(schema).flatMap(objectsOf)]
}

describe('ai & ai-api', () => {
  it('validates CallOutput layers with absent, null, or populated split pieces', () => {
    const layers = {
      kind: 'layers',
      layers: [{ key: 'originals/l0', width: 1024, height: 1024, assetId: 'l0' }],
      gpuSeconds: 21.5,
    }
    const piece = {
      picture: { key: 'originals/p0', width: 300, height: 80, assetId: 'p0' },
      x: 40,
      y: 60,
      part: 'e1',
      kind: 'text',
      layer: 1,
      turned: { cx: 190, cy: 100, width: 300, height: 80, angle: 0 },
    }
    const pieces = {
      width: 1024,
      height: 1024,
      items: [piece],
      stuck: ['e4'],
      closeness: { mean: 1.2, off: 2.7 },
      seconds: 4.6,
    }
    expect(CallOutput.parse(layers)).not.toHaveProperty('pieces')
    const nulled = CallOutput.parse({ ...layers, pieces: null })
    expect(nulled.kind === 'layers' && nulled.pieces).toBeNull()
    const full = CallOutput.parse({ ...layers, pieces })
    expect(full.kind === 'layers' && full.pieces).toEqual(pieces)
    expect(CallOutput.safeParse({ ...layers, pieces: { ...pieces, items: [{ ...piece, x: -1 }] } }).success).toBe(false)
    expect(
      CallOutput.safeParse({ ...layers, pieces: { ...pieces, items: [{ ...piece, picture: undefined }] } }).success,
    ).toBe(false)
  })

  it('enforces CallsInput reference limits, TextCall picture/label/view bounds, and LAYERING_CALL slot uniqueness', () => {
    const pic = { kind: 'picture', prompt: 'A cup.', width: 1024, height: 1024 }
    const wrap = (input: object) =>
      CallsInput.safeParse({ calls: [{ function: 'refine-edit', preset: 'seedream', input }] }).success
    expect(wrap({ ...pic, pictures: [], marks: 'm' })).toBe(false)
    expect(wrap({ ...pic, pictures: Array.from({ length: 16 }, (_, i) => `k${i}`), marks: 'm' })).toBe(false)
    expect(wrap({ ...pic, pictures: Array.from({ length: 15 }, (_, i) => `k${i}`), marks: 'm' })).toBe(true)
    expect(
      CallsInput.safeParse({
        calls: [{ function: 'reading', input: { kind: 'text', instructions: 'R', prompt: 'P' } }],
      }).success,
    ).toBe(false)
    expect([referenceCount({ pictures: ['a', 'b'] }), referenceCount({ pictures: ['a'], marks: 'm' })]).toEqual([2, 2])

    const call = (n: number, extra: Record<string, unknown> = {}) => ({
      kind: 'text',
      instructions: 'Read.',
      prompt: 'Pics.',
      pictures: Array.from({ length: n }, (_, i) => `originals/p${i}`),
      ...extra,
    })
    const maxLabels = Array.from({ length: MAX_TEXT_PICTURES }, () => 'x'.repeat(MAX_PICTURE_LABEL))
    expect(TextCall.safeParse(call(MAX_TEXT_PICTURES, { labels: maxLabels })).success).toBe(true)
    expect(TextCall.safeParse(call(MAX_TEXT_PICTURES + 1)).success).toBe(false)
    expect(TextCall.safeParse(call(2, { labels: ['one'] })).success).toBe(false)
    expect(TextCall.safeParse(call(1, { labels: ['x'.repeat(MAX_PICTURE_LABEL + 1)] })).success).toBe(false)
    expect(
      TextCall.safeParse(
        call(2, {
          views: [
            { side: 512, detail: 'low' },
            { side: 1024, detail: 'high' },
          ],
        }),
      ).success,
    ).toBe(true)
    expect(TextCall.safeParse(call(1, { views: [{ side: 512, detail: 'auto' }] })).success).toBe(false)

    expect([LAYERING_CALL.plan(0), LAYERING_CALL.split(0), LAYERING_CALL.read(19), LAYERING_CALL.plan(19)]).toEqual([
      0, 1, 40, 59,
    ])
    const slots = Array.from({ length: 20 }, (_, n) => [
      LAYERING_CALL.plan(n),
      LAYERING_CALL.split(n),
      LAYERING_CALL.read(n),
    ]).flat()
    expect(new Set(slots).size).toBe(60)
  })
})

describe('ai-flow', () => {
  it('validates flow job inputs, AI_FEATURE_INPUTS dispatch, parseFeatureJob, and isAiSize bounds', () => {
    expect(RoundInput.parse({ ...ROUND_INPUT, mode: 'fast', logoKey: 'w/logo' }).frames).toHaveLength(4)
    expect(RoundInput.safeParse({ ...ROUND_INPUT, frames: ROUND_INPUT.frames.slice(0, 3) }).success).toBe(false)
    expect(RoundInput.safeParse({ ...ROUND_INPUT, size: { width: 1600, height: 400 } }).success).toBe(false)

    expect(
      TryAgainInput.safeParse({ brandId: 'b', designId: 'd', briefId: 'br', draft: 3, frame: frameRef(4) }).success,
    ).toBe(true)
    expect(
      TryAgainInput.safeParse({ brandId: 'b', designId: 'd', briefId: 'br', draft: 4, frame: frameRef(4) }).success,
    ).toBe(false)
    expect(
      RefineInput.safeParse({
        brandId: 'b',
        designId: 'd',
        frame: frameRef(1),
        pictureKey: 'k',
        message: '',
        size: { width: 1080, height: 1350 },
      }).success,
    ).toBe(false)
    expect(
      ResizeInput.safeParse({ brandId: 'b', designId: 'd', sectionId: 's', pictureKey: 'k', sizes: [] }).success,
    ).toBe(false)
    expect(
      LayeringInput.safeParse({ brandId: 'b', designId: 'd', frames: [{ frameId: 'f', pictureKey: 'k' }], size: 768 })
        .success,
    ).toBe(false)
    expect(AI_FEATURE_INPUTS['more-like-this'].safeParse(ROUND_INPUT).success).toBe(false)
    expect(AI_FEATURE_INPUTS['more-like-this'].safeParse({ ...ROUND_INPUT, likedKey: 'w/liked' }).success).toBe(true)

    expect(parseFeatureJob('round', ROUND_INPUT)).toEqual({ kind: 'round', input: RoundInput.parse(ROUND_INPUT) })
    expect(() => parseFeatureJob('try-again', ROUND_INPUT)).toThrow()
    expect([
      isAiSize({ width: 300, height: 900 }),
      isAiSize({ width: 1500, height: 500 }),
      isAiSize({ width: 728, height: 90 }),
      isAiSize({ width: 160, height: 600 }),
    ]).toEqual([true, true, false, false])
  })

  it('validates RoundPlanAnswer and preserves legacy parseStoredRoundPlan shows_product backfill & planner metadata', () => {
    expect(RoundPlanAnswer.parse(ROUND_PLAN).ads).toHaveLength(4)
    expect(RoundPlanAnswer.safeParse({ ...ROUND_PLAN, ads: ROUND_PLAN.ads.slice(0, 3) }).success).toBe(false)
    expect(RoundPlanAnswer.safeParse({ ...ROUND_PLAN, ads: [...ROUND_PLAN.ads.slice(0, 3), ad('')] }).success).toBe(
      false,
    )

    const legacy = {
      brand: ROUND_PLAN.brand,
      ads: ROUND_PLAN.ads.map((item) => ({
        kind: item.kind,
        idea: item.idea,
        arrangement: item.arrangement,
        picture: item.picture,
        prompt: item.prompt,
      })),
    }
    expect(parseStoredRoundPlan(legacy)?.ads.map((a) => a.shows_product)).toEqual([true, true, true, true])

    const planners = ['strict', 'strict', 'free', 'free'] as const
    const withPlanners = {
      ...ROUND_PLAN,
      ads: ROUND_PLAN.ads.map((item, n) => ({
        ...item,
        planner: planners[n],
        look: `look ${n}`,
        blueprint: `ad-${n}`,
      })),
    }
    expect(parseStoredRoundPlan(withPlanners)?.ads.map((a) => [a.planner, a.look, a.blueprint])).toEqual(
      planners.map((p, n) => [p, `look ${n}`, `ad-${n}`]),
    )
  })

  it('validates structured answer contracts (RefinePlan, ReferenceRead, LayerPlan 0..999 grid, ReadingAnswer)', () => {
    expect(RefinePlanAnswer.safeParse({ instruction: 'Bigger.', summary: 'Bigger', pinned_only: true }).success).toBe(
      true,
    )
    expect(ReferenceReadAnswer.safeParse({ why: 'Photo', is_ad: true, kind: 'poster' }).success).toBe(false)

    const element = {
      id: 'e1',
      kind: 'text',
      name: 'Headline',
      content: 'Summer sale',
      text_lines: ['Summer sale'],
      box: { x_min: 100, y_min: 80, x_max: 900, y_max: 200 },
      shadow: 'none',
      group: null,
      ming_layer: 1,
    }
    const layerPlan = { ad_type: 'graphical', elements: [element], prompt: 'Decompose', notes: [], design_name: 'Sale' }
    expect(LayerPlanAnswer.safeParse(layerPlan).success).toBe(true)
    expect(
      LayerPlanAnswer.safeParse({ ...layerPlan, elements: [{ ...element, box: { ...element.box, x_max: 1000 } }] })
        .success,
    ).toBe(false)
    expect(ProductLayerPlanAnswer.safeParse({ ...layerPlan, product_element: 'e1' }).success).toBe(true)
    expect(ProductLayerPlanAnswer.safeParse(layerPlan).success).toBe(false)

    const block = {
      id: 't1',
      text: 'Free cancelling',
      corrections: [],
      lettering: 'font',
      style: 'sans-serif',
      italic: false,
      rounded: true,
      mixed_styles: false,
      mixed_note: '',
    }
    expect(ReadingAnswer.safeParse({ blocks: [block] }).success).toBe(true)
    expect(ReadingAnswer.safeParse({ blocks: [{ ...block, style: 'gothic' }] }).success).toBe(false)
  })

  it('emits strict OpenAI-compatible JSON schemas from answerSchema for every FLOW_ANSWERS entry', () => {
    for (const answer of Object.values(FLOW_ANSWERS)) {
      const schema = answerSchema(answer)
      expect(schema).not.toHaveProperty('$schema')
      const objects = objectsOf(schema)
      expect(objects.length).toBeGreaterThan(0)
      for (const object of objects) {
        expect(object.additionalProperties).toBe(false)
        expect(object.required).toEqual(Object.keys(object.properties as object))
      }
    }
  })

  it('builds briefTitle, planRound, valid briefDesignOf, and immutably swaps waiting drafts once in withDraftShown', () => {
    expect(briefTitle('  Diwali serum sale  \n20% off')).toBe('Diwali serum sale')
    const longTitle = briefTitle('word '.repeat(40))
    expect(longTitle).toHaveLength(120)
    expect(longTitle.endsWith('word…')).toBe(true)

    let n = 0
    const planned = planRound(() => `id${++n}`)
    expect(planned.sectionId).toBe('id5')
    expect(planned.frames).toHaveLength(4)

    const design = Design.parse(
      briefDesignOf(
        { designId: 'd1', name: 'Sale' },
        {
          sectionId: planned.sectionId,
          frames: planned.frames,
          words: 'Diwali sale\nwarm',
          size: { width: 1080, height: 1350 },
          draftName: (i) => `Draft ${i + 1}`,
        },
      ),
    )
    expect(design.frames.id2).toMatchObject({ name: 'Draft 2', x: 1080 + FRAME_GAP, sectionId: 'id5' })
    expect(design.nodes[pictureLayerOf('id1')]).toMatchObject({ name: PICTURE_NAME, props: { fills: [WAITING_FILL] } })

    const shown = withDraftShown(design, 'id1', 'pic1')
    expect(shown?.nodes[pictureLayerOf('id1')]?.props).toMatchObject({
      fills: [{ type: 'image', assetId: 'pic1', fit: 'fill' }],
    })
    expect(shown?.nodes[pictureLayerOf('id2')]).toBe(design.nodes[pictureLayerOf('id2')])
    expect(Design.safeParse(shown).success).toBe(true)
    expect(design.nodes[pictureLayerOf('id1')]?.props).toMatchObject({ fills: [WAITING_FILL] })
    expect(withDraftShown(design, 'gone', 'pic1')).toBeNull()
    expect(shown && withDraftShown(shown, 'id1', 'pic2')).toBeNull()
  })
})

describe('matching', () => {
  const KIT = { colors: { primary: '#E03024FF' }, fonts: { heading: 'Work Sans', body: 'Inter' }, textStyles: [] }
  const TEXT_PIECE = { kind: 'text', rect: { x: 10, y: 10, width: 380, height: 60 }, words: '  Two\nlines  ' }
  const SHAPE_PIECE = { kind: 'shape', rect: { x: 0, y: 100, width: 400, height: 100 } }
  const SHAPES_JOB = { picture: pngOf(400, 200), pieces: [SHAPE_PIECE], kit: KIT }
  const JOB = { ...SHAPES_JOB, backgrounds: [[255, 255, 255]], pieces: [TEXT_PIECE, SHAPE_PIECE] }
  const SCORES = { ssim: 0.93, inkMissed: 0.02, far: 0.4, inkColour: 3.1 }
  const TEXT_LAYER = {
    type: 'text',
    name: 'Summer sale',
    props: {
      x: 10,
      y: 10,
      width: 380,
      height: 60,
      text: 'Summer sale',
      style: { fontFamily: 'Work Sans', fontWeight: 700, fontSize: 48, color: '#E03024FF' },
    },
  }

  it('validates Piece words, MatchKit colour cap, MatchJob defaults, rect bounds, and PNG byte/size limits', () => {
    expect(Piece.parse(TEXT_PIECE)).toMatchObject({ words: '  Two\nlines  ' })
    expect(issues(Piece, { kind: 'text', rect: TEXT_PIECE.rect, words: ' \n ' })).toEqual(['words'])
    const tooManyColors = Object.fromEntries(Array.from({ length: 25 }, (_, i) => [`c-${i}`, '#000000FF']))
    expect(issues(MatchKit, { ...KIT, colors: tooManyColors })).toEqual(['colors'])

    expect(MatchJob.parse(JOB).setting).toBe('hybrid')
    expect(
      issues(MatchJob, {
        ...JOB,
        pieces: [SHAPE_PIECE, { kind: 'shape', rect: { x: 1, y: 0, width: 400, height: 200 } }],
      }),
    ).toEqual(['pieces.1.rect'])
    expect(issues(MatchJob, { ...JOB, picture: pngOf(400, 200, MAX_MATCH_PICTURE_BYTES) })).toEqual([])
    expect(issues(MatchJob, { ...JOB, picture: pngOf(400, 200, MAX_MATCH_PICTURE_BYTES + 1) })).toEqual(['picture'])
    expect(issues(MatchJob, { ...JOB, picture: pngOf(400, 2049) })).toEqual(['picture'])
    expect(issues(MatchJob, { ...JOB, picture: Buffer.from('GIF89a padded bytes').toString('base64') })).toEqual([
      'picture',
    ])
  })

  it('validates MatchJob hidden bitmask exact byte-length (including ceiling) and background RGB limits', () => {
    const bits = (bytes: number) => Buffer.from(new Uint8Array(bytes).fill(0xf0)).toString('base64')
    expect(issues(MatchJob, { ...SHAPES_JOB, hidden: bits(10_000) })).toEqual([])
    expect(issues(MatchJob, { ...SHAPES_JOB, hidden: bits(9_999) })).toEqual(['hidden'])
    expect(issues(MatchJob, { ...SHAPES_JOB, hidden: 'not base64!' })).toEqual(['hidden'])

    const odd = {
      ...SHAPES_JOB,
      picture: pngOf(5, 3),
      pieces: [{ kind: 'shape', rect: { x: 0, y: 0, width: 5, height: 3 } }],
    }
    expect(issues(MatchJob, { ...odd, hidden: bits(2) })).toEqual([])
    expect(issues(MatchJob, { ...odd, hidden: bits(1) })).toEqual(['hidden'])

    const white = [255, 255, 255]
    expect(issues(MatchJob, { ...JOB, backgrounds: [white, white, white, white, white] })).toEqual(['backgrounds'])
    expect(issues(MatchJob, { ...JOB, backgrounds: [[256, 0, 0]] })).toEqual(['backgrounds.0.0'])
  })

  it('validates MatchAnswer layers (unplaced, approximate, scores.far) and picture why enum', () => {
    const answer = MatchAnswer.parse({
      kind: 'layers',
      layers: [TEXT_LAYER],
      scores: { far: 0.004 },
      approximate: false,
    })
    expect(answer.kind === 'layers' && answer.layers[0]?.props).toMatchObject({ rotation: 0, visible: true })
    expect(issues(MatchAnswer, { kind: 'layers', layers: [], scores: SCORES, approximate: false })).toEqual(['layers'])
    expect(issues(MatchAnswer, { kind: 'layers', layers: [TEXT_LAYER], scores: SCORES })).toEqual(['approximate'])
    expect(
      issues(MatchAnswer, { kind: 'layers', layers: [TEXT_LAYER], scores: { ssim: 0.9 }, approximate: false }),
    ).toEqual(['scores.far'])

    for (const why of ['looksDifferent', 'failed', 'unsupported'])
      expect(issues(MatchAnswer, { kind: 'picture', why })).toEqual([])
    expect(issues(MatchAnswer, { kind: 'picture', why: 'noFont' })).toEqual(['why'])
  })
})
