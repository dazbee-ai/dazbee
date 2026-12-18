// Consolidated pure unit tests for AI function builders & prompt/schema contracts.
import { describe, expect, it } from 'vitest'

import {
  answerSchema,
  type BrandFacts,
  CHAT_TOOLS,
  type ChatContextItem,
  ChatRouterAnswer,
  type ChatTool,
  FullRead,
  IdeasAnswer,
  type LayerPlanAnswer,
  type RoundInput,
  type RoundPlanAnswer,
} from '@dazbee/schema'

import { PICTURES_SENTENCE } from '../prompts/ads/draft.ts'
import { LIKED_DRAFT, ROUND_DIRECTOR } from '../prompts/ads/round-director.ts'
import { testKit } from '../test-kit.ts'
import { chatRouter, chatRouterCall, type ChatRouterTake } from './chat-router.ts'
import { type DraftBrief, draftCall } from './draft.ts'
import { formatIdeaAngle, ideas, ideasCall } from './ideas.ts'
import { splitCall } from './layer-split.ts'
import { cardCall, type CardDesign, spacedJson } from './look-card.ts'
import { percent } from './planner-calls.ts'
import { planCall } from './round-plan.ts'

const BRAND: BrandFacts = {
  name: 'Nori Roasters',
  colors: ['Deep Espresso #231815', 'Warm Oat #F5EFE6'],
  fonts: ['Display: Fraunces', 'Body: Inter'],
  voice: 'Warm, direct, craft-focused.',
}

describe('draftCall & splitCall', () => {
  it('sends product photo and logo only when permitted, never logo alone', () => {
    const brief = (over: Partial<DraftBrief> = {}): DraftBrief => ({
      words: 'Winter sale',
      pictures: [],
      logoKey: 'logo',
      productPhotoKey: 'product',
      size: { width: 1024, height: 1024 },
      ...over,
    })
    const ad = (shows_product: boolean) => ({
      kind: 'offer',
      shows_product,
      idea: 'i',
      arrangement: 'a',
      picture: 'p',
      prompt: 'A finished ad.',
    })
    const plan = { ads: [ad(true), ad(false)] } as unknown as RoundPlanAnswer

    const shown = draftCall(brief(), plan, 0, 'gpt-image-2.5-sunburst', '')
    expect('pictures' in shown && shown.pictures).toEqual(['product', 'logo'])
    expect('prompt' in shown && shown.prompt).toContain(PICTURES_SENTENCE)

    const hidden = draftCall(brief(), plan, 1, 'gpt-image-2.5-sunburst', '')
    expect('pictures' in hidden && hidden.pictures).toEqual([])
    expect('prompt' in hidden && hidden.prompt).not.toContain(PICTURES_SENTENCE)

    const withRef = draftCall(brief({ pictures: ['ref'] }), plan, 1, 'gpt-image-2.5-sunburst', '')
    expect('pictures' in withRef && withRef.pictures).toEqual(['ref', 'logo'])
  })

  it('maps planned parts and enforces part count/id/blank-prompt boundaries', () => {
    type Part = LayerPlanAnswer['elements'][number]
    const part = (id: string, over: Partial<Part> = {}): Part => ({
      id,
      kind: 'text',
      name: 'H',
      content: 'Hi',
      text_lines: ['Hi'],
      box: { x_min: 100, y_min: 80, x_max: 900, y_max: 200 },
      shadow: 'none',
      group: null,
      ming_layer: 1,
      ...over,
    })
    const planOf = (elements: Part[], prompt = 'Decompose.'): LayerPlanAnswer => ({
      ad_type: 'graphical',
      elements,
      prompt,
      notes: [],
      design_name: 'Harbour',
    })
    const key = 'workspaces/w/originals/ad'

    expect(splitCall(key, 512, planOf([part('t1')]))).toEqual({
      kind: 'layer-split',
      picture: key,
      size: 512,
      plan: 'Decompose.',
      parts: [
        { id: 't1', kind: 'text', shadow: 'none', layer: 1, box: { left: 100, top: 80, right: 900, bottom: 200 } },
      ],
    })
    expect(splitCall(key, 1024, planOf(Array.from({ length: 60 }, (_, i) => part(`p${i}`))))).toMatchObject({
      parts: { length: 60 },
    })
    for (const invalid of [
      Array.from({ length: 61 }, (_, i) => part(`p${i}`)),
      [part('')],
      [part('x'.repeat(101))],
      [part('t1'), part('t1')],
    ]) {
      expect(splitCall(key, 1024, planOf(invalid))).not.toHaveProperty('parts')
    }
    expect(splitCall(key, 1024, planOf([part('t1')], '   '))).toEqual({ kind: 'layer-split', picture: key, size: 1024 })
  })
})

describe('ideas, round-plan, look-card & chat-router', () => {
  it('builds ideas call with strict schema, brief/product injection, and formats angles', () => {
    expect(ideas.kind).toBe('text')
    expect(answerSchema(IdeasAnswer)).toMatchObject({
      type: 'object',
      additionalProperties: false,
      required: ['angles', 'note'],
    })
    const call = ideasCall({
      brand: BRAND,
      kit: testKit(),
      projectBrief: 'Diwali gifting push.',
      product: { name: 'Cold Brew 6-Pack', facts: ['Price: INR 799'] },
      request: 'Office gifting',
    })
    if (call.kind !== 'text') throw new Error('expected text')
    expect(call.pictures).toEqual([])
    expect(call.prompt).toContain('Diwali gifting push.')
    expect(call.prompt).toContain('Price: INR 799')
    expect(call.prompt).toContain('Office gifting')

    expect(
      formatIdeaAngle({
        id: '1',
        title: 'Swap',
        audience: 'Leads',
        pain: 'Boring',
        hook: 'Stays on desk.',
        offer: 'Free card',
      }),
    ).toBe('Swap\nFor: Leads\nPain: Boring\nHook: Stays on desk.\nOffer: Free card')
  })

  it('orders round-plan prompt sections with cacheable instructions and optional kit/brief/product', () => {
    const roundOf = (changes: Partial<RoundInput>): RoundInput =>
      ({
        words: 'Spring sale',
        pictures: [],
        size: { width: 1080, height: 1080 },
        brand: { name: 'Harbour Coffee', colors: ['#103b2a'], fonts: ['Fraunces'], voice: 'Warm' },
        ...changes,
      }) as RoundInput

    const plain = planCall(roundOf({}), null, ROUND_DIRECTOR)
    const rich = planCall(
      roundOf({
        kit: testKit(),
        pictures: ['a'],
        logoKey: 'logo',
        projectBrief: 'Diwali push',
        idea: 'Swap sweets',
        product: { name: 'Pack', facts: ['Price: ₹899'], photoKey: 'prod' },
      }),
      { kind: 'liked', key: 'liked' },
      ROUND_DIRECTOR,
    )
    if (plain.kind !== 'text' || rich.kind !== 'text') throw new Error('expected text')
    expect(plain.instructions).toBe(ROUND_DIRECTOR)
    expect(rich.instructions).toBe(ROUND_DIRECTOR)
    expect(rich.schema).toEqual(plain.schema)
    expect(plain.prompt).not.toContain('What the brand is like:')
    expect(rich.prompt).toContain('What the brand is like:')
    expect(rich.prompt.indexOf('Project brief:')).toBeLessThan(rich.prompt.indexOf('Creative angle'))
    expect(rich.prompt).toContain(LIKED_DRAFT)
    expect(rich.prompt.endsWith('What the advertiser asks for:\nSpring sale')).toBe(true)
    expect(rich.pictures).toEqual(['liked', 'prod', 'a', 'logo'])
  })

  it('declares strict chat-router schema covering all 7 tools with non-duplicated context signals', () => {
    expect(answerSchema(ChatRouterAnswer)).toMatchObject({ type: 'object', additionalProperties: false })
    for (const tool of CHAT_TOOLS) expect(chatRouter.prompt).toContain(`"${tool}"`)

    const takes: ChatRouterTake[] = [
      { id: 'take-1', name: 'Take 1', sectionTitle: 'Diwali', width: 1080, height: 1080 },
    ]
    const multi = testKit(['Cold Brew Cans', 'Matcha Tins'])
    const cases: { tool: ChatTool; message: string; context?: ChatContextItem[]; signal: string }[] = [
      { tool: 'write_ideas', message: 'Give me 6 Diwali ideas', signal: 'Diwali ideas' },
      {
        tool: 'make_takes',
        message: 'Make 4 ads with this',
        context: [{ kind: 'product', feedId: 'f1', rowId: 'r1', label: 'Classic' }],
        signal: 'Picked product: Classic',
      },
      {
        tool: 'more_like_this',
        message: 'More like this',
        context: [{ kind: 'take', id: 'take-1', label: 'Take 1', width: 1080, height: 1080 }],
        signal: 'Selected take: Take 1',
      },
      { tool: 'other_sizes', message: 'Resize Take 1 to 9:16', signal: '9:16' },
      {
        tool: 'refine_take',
        message: 'Replace painted spot',
        context: [{ kind: 'marks', takeId: 'take-1', marksAssetId: 'm1', label: 'Marks' }],
        signal: 'Painted refine area on take id take-1',
      },
      { tool: 'answer_brand', message: 'What are our brand colours?', signal: 'Deep Espresso #231815' },
      { tool: 'ask_clarification', message: 'Make 4 festive ads', signal: 'Matcha Tins' },
    ]
    const seen = new Set<ChatTool>()
    for (const c of cases) {
      const call = chatRouterCall({
        message: c.message,
        brand: BRAND,
        kit: multi,
        projectBrief: 'Diwali gifting',
        context: c.context,
        takes,
        history: [{ role: 'user', text: 'Hi' }],
      })
      if (call.kind !== 'text') throw new Error('expected text')
      expect(call.prompt.match(/Product lines:/g)).toHaveLength(1)
      expect(call.prompt).toContain(c.signal)
      const parsed = ChatRouterAnswer.parse({
        tool: c.tool,
        reply: 'On it.',
        brief: '',
        targetTakeId: '',
        sizes: [],
        clarificationOptions: [],
        nextSteps: [],
      })
      seen.add(parsed.tool)
    }
    expect(seen.size).toBe(CHAT_TOOLS.length)
  })

  it('formats look cards (12 full + rest small), spacedJson, and banker-rounded percent', () => {
    const readOf = (n: number, headline: string) => ({
      n,
      picture_kind: 'studio product photo',
      purpose: 'product benefit',
      backdrop: 'a flat blue backdrop',
      colours: [{ hex: '#1774FF', role: 'backdrop' }],
      colour_scheme: 'brand colours only',
      texts: [
        { role: 'headline', words: headline, lettering: 'bold sans', colour: 'white', size: 'large', place: 'top' },
      ],
      layout: 'the product in the middle, the headline above',
      devices: [],
      ad_parts: [],
      product: 'one pack',
      imagery: 'a studio shot',
      mood: 'calm',
      slides: { each: [], same_across: '' },
    })
    const design = (n: number, more: Partial<CardDesign> = {}): CardDesign => ({
      source: 'meta',
      notes: `note ${n}`,
      fullRead: FullRead.parse(readOf(n, `Headline ${n}`)),
      versions: 1,
      varies: [],
      picture: `picture ${n}`,
      others: [],
      slides: [],
      ...more,
    })
    const designs = Array.from({ length: 13 }, (_, i) => design(i + 1))
    designs[0] = design(1, { versions: 4, varies: ['colours'], others: ['oa', 'ob', 'oc'] })
    const call = cardCall(
      'Brand',
      { name: 'Studio', whatMakesIt: 'packs', backdrops: { 'mid colour': 13 } },
      designs,
      'rules',
    )
    if (call.kind !== 'text') throw new Error('expected text')
    expect(call.pictures.slice(0, 3)).toEqual(['picture 1', 'oa', 'ob'])
    expect(call.views?.at(-1)).toEqual({ side: 384, detail: 'low' })
    expect(call.views?.slice(0, -1).every((v) => v.side === 768 && v.detail === 'high')).toBe(true)
    expect(spacedJson({ a: [1, 'é', { b: null }], c: true })).toBe('{"a": [1, "é", {"b": null}], "c": true}')
    expect([percent(1 / 8), percent(0.375), percent(0.665), percent(0)]).toEqual(['12%', '38%', '66%', '0%'])
  })
})
