import { describe, expect, it } from 'vitest'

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

const ad = (kind: string, shows_product = true) => ({
  kind,
  shows_product,
  idea: 'Morning ritual.',
  arrangement: 'The cup large at the left, the texts at the right.',
  picture: 'The whole cup alone, from the front.',
  prompt: 'A finished, professional square ad for a coffee. ... correctly spelled text',
})

const plan = {
  brand: 'Warm and calm. Facts: "Harbour Coffee", "₹199"',
  ads: [
    ad('hero product shot', true),
    ad('offer card', false),
    ad('editorial lifestyle', true),
    ad('review card', false),
  ],
}

const frame = (n: number) => ({ frameId: `frame-${n}`, pictureLayerId: `picture-${n}` })

const round = {
  brandId: 'brand-1',
  designId: 'design-1',
  briefId: 'brief-1',
  sectionId: 'section-1',
  frames: [frame(1), frame(2), frame(3), frame(4)],
  words: 'Diwali serum sale, 20% off',
  pictures: ['workspaces/w/originals/product'],
  size: { width: 1080, height: 1080 },
  brand: { name: 'Harbour', colors: ['#14213D'], fonts: ['Lora'], voice: 'Warm' },
}

/** Every object in a JSON schema, nested ones included. */
function objectsOf(schema: unknown): Record<string, unknown>[] {
  if (!schema || typeof schema !== 'object') return []
  const own = (schema as { type?: unknown }).type === 'object' ? [schema as Record<string, unknown>] : []
  return [...own, ...Object.values(schema).flatMap(objectsOf)]
}

describe('RoundInput', () => {
  it('takes a brief with its brand and kit logo, the tab-made ids of four frames and their picture layers, and a size', () => {
    expect(RoundInput.parse(round).frames).toHaveLength(4)
    expect(RoundInput.parse({ ...round, logoKey: 'workspaces/w/originals/logo' }).logoKey).toBe(
      'workspaces/w/originals/logo',
    )
    expect(RoundInput.safeParse({ ...round, brandId: undefined }).success).toBe(false)
    expect(RoundInput.safeParse({ ...round, frames: round.frames.slice(0, 3) }).success).toBe(false)
    expect(RoundInput.safeParse({ ...round, mode: 'fast' }).success).toBe(true)
  })

  it('refuses a size the AI isn’t offered', () => {
    expect(RoundInput.safeParse({ ...round, size: { width: 1600, height: 400 } }).success).toBe(false)
  })
})

describe('TryAgainInput', () => {
  it('takes a brief and one of its four drafts', () => {
    const input = { brandId: 'brand-1', designId: 'design-1', briefId: 'brief-1', draft: 3, frame: frame(4) }
    expect(TryAgainInput.parse(input).draft).toBe(3)
    expect(TryAgainInput.safeParse({ ...input, draft: 4 }).success).toBe(false)
  })
})

describe('RefineInput', () => {
  it('takes the picture, the message and an optional marks layer', () => {
    const input = {
      brandId: 'brand-1',
      designId: 'design-1',
      frame: frame(1),
      pictureKey: 'workspaces/w/originals/draft',
      message: 'Bigger price',
      size: { width: 1080, height: 1350 },
    }
    expect(RefineInput.parse(input).marksKey).toBeUndefined()
    expect(RefineInput.parse({ ...input, marksKey: 'workspaces/w/originals/marks' }).marksKey).toBeDefined()
    expect(RefineInput.safeParse({ ...input, message: '' }).success).toBe(false)
  })
})

describe('ResizeInput', () => {
  it('takes the picture and at least one size, each a new frame', () => {
    const input = {
      brandId: 'brand-1',
      designId: 'design-1',
      sectionId: 'section-2',
      pictureKey: 'workspaces/w/originals/draft',
      sizes: [{ ...frame(5), width: 1080, height: 1920 }],
    }
    expect(ResizeInput.parse(input).sizes).toHaveLength(1)
    expect(ResizeInput.safeParse({ ...input, sizes: [] }).success).toBe(false)
  })
})

describe('LayeringInput', () => {
  it('takes one picture per size and the split’s size, 512 or 1024', () => {
    const input = {
      brandId: 'brand-1',
      designId: 'design-1',
      frames: [{ frameId: 'frame-1', pictureKey: 'workspaces/w/originals/draft' }],
      size: 1024,
    }
    expect(LayeringInput.parse(input).size).toBe(1024)
    expect(LayeringInput.safeParse({ ...input, size: 768 }).success).toBe(false)
  })
})

describe('AI_FEATURE_INPUTS', () => {
  it('holds an input contract for each flow job kind, more like this naming the liked draft', () => {
    expect(AI_FEATURE_INPUTS['more-like-this'].safeParse(round).success).toBe(false)
    expect(
      AI_FEATURE_INPUTS['more-like-this'].parse({ ...round, likedKey: 'workspaces/w/originals/liked' }).likedKey,
    ).toBe('workspaces/w/originals/liked')
  })
})

describe('RoundPlanAnswer', () => {
  it('reads the brand field and four brand-native ads with shows_product, and refuses three or blank kinds', () => {
    const parsed = RoundPlanAnswer.parse(plan)
    expect(parsed.ads.map((a) => [a.kind, a.shows_product])).toEqual([
      ['hero product shot', true],
      ['offer card', false],
      ['editorial lifestyle', true],
      ['review card', false],
    ])
    expect(RoundPlanAnswer.safeParse({ ...plan, ads: plan.ads.slice(0, 3) }).success).toBe(false)
    expect(RoundPlanAnswer.safeParse({ ...plan, ads: [...plan.ads.slice(0, 3), ad('')] }).success).toBe(false)
  })
})

describe('parseStoredRoundPlan', () => {
  it('fills shows_product: true on legacy stored plans saved before Spec B', () => {
    const legacy = {
      brand: plan.brand,
      ads: plan.ads.map((item) => ({
        kind: item.kind,
        idea: item.idea,
        arrangement: item.arrangement,
        picture: item.picture,
        prompt: item.prompt,
      })),
    }
    const parsed = parseStoredRoundPlan(legacy)
    expect(parsed?.ads.map((a) => a.shows_product)).toEqual([true, true, true, true])
  })

  it('keeps each ad’s planner, look and blueprint for a round of the two planners', () => {
    const planners = ['strict', 'strict', 'free', 'free'] as const
    const stored = {
      ...plan,
      ads: plan.ads.map((item, n) => ({ ...item, planner: planners[n], look: `look ${n}`, blueprint: `ad-${n}` })),
    }
    expect(parseStoredRoundPlan(stored)?.ads.map((item) => [item.planner, item.look, item.blueprint])).toEqual(
      planners.map((planner, n) => [planner, `look ${n}`, `ad-${n}`]),
    )
  })
})

describe('RefinePlanAnswer', () => {
  it('reads the instruction, the summary and pinned only', () => {
    const answer = { instruction: 'Make the price badge larger.', summary: 'Bigger price', pinned_only: true }
    expect(RefinePlanAnswer.parse(answer)).toEqual(answer)
    expect(RefinePlanAnswer.safeParse({ ...answer, pinned_only: 'yes' }).success).toBe(false)
  })
})

describe('ReferenceReadAnswer', () => {
  it('reads why, whether the picture is an ad, and its kind', () => {
    const answer = { why: 'A photograph fills the canvas, the texts lie on it.', is_ad: true, kind: 'photographic' }
    expect(ReferenceReadAnswer.parse(answer)).toEqual(answer)
    expect(ReferenceReadAnswer.safeParse({ ...answer, kind: 'poster' }).success).toBe(false)
  })
})

describe('LayerPlanAnswer', () => {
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
  const answer = {
    ad_type: 'graphical',
    elements: [element],
    prompt: 'Decompose this image into 1 layers with the following specifications:',
    notes: [],
    design_name: 'Harbour – Summer sale',
  }

  it('reads elements with boxes on the 0 to 999 grid and their Ming layer, and refuses a box past it', () => {
    expect(LayerPlanAnswer.parse(answer).elements[0]?.box.x_max).toBe(900)
    const past = { ...element, box: { ...element.box, x_max: 1000 } }
    expect(LayerPlanAnswer.safeParse({ ...answer, elements: [past] }).success).toBe(false)
  })

  it('names the product element only in the plan with the product note', () => {
    expect(ProductLayerPlanAnswer.parse({ ...answer, product_element: 'e1' }).product_element).toBe('e1')
    expect(ProductLayerPlanAnswer.safeParse(answer).success).toBe(false)
  })
})

describe('ReadingAnswer', () => {
  it('reads each text block as the advertiser intended it, with how it is lettered', () => {
    const block = {
      id: 't1',
      text: 'Free cancelling',
      corrections: ['canculling -> cancelling'],
      lettering: 'font',
      style: 'sans-serif',
      italic: false,
      rounded: true,
      mixed_styles: false,
      mixed_note: '',
    }
    expect(ReadingAnswer.parse({ blocks: [block] }).blocks[0]?.text).toBe('Free cancelling')
    expect(ReadingAnswer.safeParse({ blocks: [{ ...block, style: 'gothic' }] }).success).toBe(false)
  })
})

describe('isAiSize', () => {
  it('offers sizes from 1:3 to 3:1', () => {
    expect(isAiSize({ width: 1080, height: 1080 })).toBe(true)
    expect(isAiSize({ width: 1080, height: 1920 })).toBe(true)
    expect(isAiSize({ width: 300, height: 900 })).toBe(true)
    expect(isAiSize({ width: 1500, height: 500 })).toBe(true)
    expect(isAiSize({ width: 728, height: 90 })).toBe(false)
    expect(isAiSize({ width: 160, height: 600 })).toBe(false)
  })
})

describe('parseFeatureJob', () => {
  it('reads a flow job by its job kind’s contract, and throws on an input of another job kind', () => {
    expect(parseFeatureJob('round', round)).toEqual({ kind: 'round', input: RoundInput.parse(round) })
    expect(() => parseFeatureJob('try-again', round)).toThrow()
  })
})

describe('briefTitle', () => {
  it('takes the first line, trimmed, and cuts a long one to 120 characters with an ellipsis', () => {
    expect(briefTitle('  Diwali serum sale  \n20% off, this week only')).toBe('Diwali serum sale')
    const long = briefTitle('word '.repeat(40))
    expect(long).toHaveLength(120)
    expect(long.endsWith('word…')).toBe(true)
  })
})

describe('answerSchema', () => {
  it('gives each answer as a JSON schema a strict response format takes: every property required, no others', () => {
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
})

describe('briefDesignOf', () => {
  it('makes a design of the brief’s section around four waiting drafts in a row, which reads as a stored design', () => {
    const frames = ['f1', 'f2', 'f3', 'f4'].map((frameId) => ({ frameId, pictureLayerId: pictureLayerOf(frameId) }))
    const input = briefDesignOf(
      { designId: 'd1', name: 'Sale' },
      {
        sectionId: 's1',
        frames,
        words: 'Diwali sale\nwarm',
        size: { width: 1080, height: 1350 },
        draftName: (n) => `Draft ${n + 1}`,
      },
    )
    const design = Design.parse(input)
    expect(design.sections.s1).toMatchObject({ pageId: 'p1', title: 'Diwali sale' })
    expect(design.frames.f2).toMatchObject({
      name: 'Draft 2',
      x: 1080 + FRAME_GAP,
      y: 0,
      height: 1350,
      sectionId: 's1',
    })
    expect(design.nodes[pictureLayerOf('f3')]).toMatchObject({
      parentId: 'f3',
      name: PICTURE_NAME,
      props: { width: 1080, height: 1350, fills: [WAITING_FILL] },
    })
  })
})

describe('planRound', () => {
  it('makes a section and four frames, each with a picture layer whose id comes from its frame’s', () => {
    let n = 0
    expect(planRound(() => `id${++n}`)).toEqual({
      sectionId: 'id5',
      frames: [1, 2, 3, 4].map((i) => ({ frameId: `id${i}`, pictureLayerId: pictureLayerOf(`id${i}`) })),
    })
  })
})

describe('withDraftShown', () => {
  const frames = ['f1', 'f2', 'f3', 'f4'].map((frameId) => ({ frameId, pictureLayerId: pictureLayerOf(frameId) }))
  const design = Design.parse(
    briefDesignOf(
      { designId: 'd1', name: 'Sale' },
      {
        sectionId: 's1',
        frames,
        words: 'Diwali sale',
        size: { width: 1080, height: 1080 },
        draftName: (n) => `Draft ${n + 1}`,
      },
    ),
  )

  it('shows the picture in the frame’s waiting picture layer, as its arrival writes it, and changes nothing else', () => {
    const shown = withDraftShown(design, 'f1', 'pic1')
    expect(shown?.nodes[pictureLayerOf('f1')]?.props).toMatchObject({
      fills: [{ type: 'image', assetId: 'pic1', fit: 'fill' }],
    })
    expect(shown?.nodes[pictureLayerOf('f2')]).toBe(design.nodes[pictureLayerOf('f2')])
    expect(shown?.frames).toBe(design.frames)
    expect(Design.safeParse(shown).success).toBe(true)
    // The stored design is left as it was.
    expect(design.nodes[pictureLayerOf('f1')]?.props).toMatchObject({ fills: [WAITING_FILL] })
  })

  it('is none for a frame with no picture layer, and for a layer that no longer waits', () => {
    expect(withDraftShown(design, 'gone', 'pic1')).toBeNull()
    const written = withDraftShown(design, 'f1', 'pic1')
    expect(written && withDraftShown(written, 'f1', 'pic2')).toBeNull()
    const layerId = pictureLayerOf('f1')
    const layer = design.nodes[layerId]
    if (layer?.type !== 'graphic') throw new Error('the picture layer is a graphic')
    const recoloured = {
      ...design,
      nodes: {
        ...design.nodes,
        [layerId]: { ...layer, props: { ...layer.props, fills: [{ ...WAITING_FILL, color: '#FF0000FF' as const }] } },
      },
    }
    expect(withDraftShown(recoloured, 'f1', 'pic1')).toBeNull()
  })
})
