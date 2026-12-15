// Tests for the `chat-router` AI function: prompt construction, strict JSON schema,
// and a 30-message prompt & contract suite spanning all 7 board chat tools.
import { describe, expect, it } from 'vitest'

import {
  answerSchema,
  type BrandFacts,
  type BrandProfile,
  CHAT_TOOLS,
  type ChatContextItem,
  ChatRouterAnswer,
  type ChatTool,
} from '@dazbee/schema'

import { chatRouter, chatRouterCall, type ChatRouterTake } from './chat-router.ts'

const BRAND: BrandFacts = {
  name: 'Nori Roasters',
  colors: ['Deep Espresso #231815', 'Warm Oat #F5EFE6'],
  fonts: ['Display: Fraunces', 'Body: Inter'],
  voice: 'Warm, direct, craft-focused.',
}

function makeProfile(lines: string[]): BrandProfile {
  return {
    oneLine: { scanned: 'Small-batch cold brew coffee cans' },
    audience: { scanned: 'Busy creative professionals' },
    pains: { scanned: ['Afternoon slump', 'Acidic coffee'] },
    positioning: { scanned: 'Smooth low-acid energy without cafe queues' },
    productLines: { scanned: lines.map((name) => ({ name, kind: 'physical' as const })) },
    offersSeen: { scanned: ['20% off first box'] },
    voice: { scanned: 'Warm and crisp' },
    look: { scanned: 'Editorial product shots on warm stone' },
    adKinds: { scanned: [] },
    dos: { scanned: ['Zero sugar', '18-hour steep'] },
    donts: { scanned: ['Cheap neon discounts'] },
    loudness: { scanned: 'Quiet editorial' },
    devices: { scanned: [] },
    finishWords: { scanned: ['clean', 'warm'] },
    scannedAt: '2026-12-15T00:00:00.000Z',
  }
}

const SINGLE_LINE = makeProfile(['Cold Brew Cans'])
const MULTI_LINE = makeProfile(['Cold Brew Cans', 'Whole Bean Bags', 'Matcha Tins'])

const BOARD_TAKES: ChatRouterTake[] = [
  { id: 'take-1', name: 'Take 1', sectionTitle: 'Diwali gifting', width: 1080, height: 1080 },
  { id: 'take-2', name: 'Take 2', sectionTitle: 'Diwali gifting', width: 1080, height: 1080 },
  { id: 'take-3', name: 'Take 3', sectionTitle: 'Summer cold brew', width: 1080, height: 1350 },
]

interface ToolCase {
  id: number
  message: string
  expectedTool: ChatTool
  profile?: BrandProfile
  context?: ChatContextItem[]
  /** Substrings that MUST appear in the prompt sent to the model so the LLM has the signal to route correctly. */
  mustIncludePrompt: string[]
  /** Valid strict router answer expected back for this message. */
  answer: Partial<ChatRouterAnswer>
}

const CASES: ToolCase[] = [
  // write_ideas (5)
  {
    id: 1,
    message: 'Give me 6 ad ideas for our Diwali sale',
    expectedTool: 'write_ideas',
    mustIncludePrompt: ['Diwali sale', 'Cold Brew Cans'],
    answer: { brief: 'Diwali sale', reply: 'Writing 6 Diwali ad angles.' },
  },
  {
    id: 2,
    message: 'Brainstorm angles for cold brew subscription',
    expectedTool: 'write_ideas',
    mustIncludePrompt: ['cold brew subscription'],
    answer: { brief: 'Cold brew subscription', reply: 'Here are 6 subscription angles.' },
  },
  {
    id: 3,
    message: 'What should we run for summer office mornings?',
    expectedTool: 'write_ideas',
    mustIncludePrompt: ['summer office mornings'],
    answer: { brief: 'Summer office mornings', reply: 'Here are 6 office morning angles.' },
  },
  {
    id: 4,
    message: 'Give me hook concepts for first-time buyers',
    expectedTool: 'write_ideas',
    mustIncludePrompt: ['first-time buyers'],
    answer: { brief: 'First-time buyers', reply: 'Writing 6 hooks for first-time buyers.' },
  },
  {
    id: 5,
    message: 'Ideas for our Matcha Tins launch',
    profile: MULTI_LINE,
    expectedTool: 'write_ideas',
    mustIncludePrompt: ['Matcha Tins', 'Whole Bean Bags'],
    answer: { brief: 'Matcha Tins launch', reply: 'Writing 6 Matcha Tins launch ideas.' },
  },

  // make_takes (5)
  {
    id: 6,
    message: 'Make 4 ads for Diwali gifting 20% off',
    expectedTool: 'make_takes',
    mustIncludePrompt: ['Diwali gifting 20% off'],
    answer: { brief: 'Diwali gifting 20% off', reply: 'Making 4 Diwali gifting takes.' },
  },
  {
    id: 7,
    message: 'Create cold brew launch takes for busy founders',
    expectedTool: 'make_takes',
    mustIncludePrompt: ['busy founders'],
    answer: { brief: 'Cold brew launch for busy founders', reply: 'Making 4 takes now.' },
  },
  {
    id: 8,
    message: 'Zero sugar afternoon pick-me-up ads',
    expectedTool: 'make_takes',
    mustIncludePrompt: ['Zero sugar'],
    answer: { brief: 'Zero sugar afternoon pick-me-up', reply: 'Making 4 takes now.' },
  },
  {
    id: 9,
    message: 'Run 4 takes for our Whole Bean Bags holiday bundle',
    profile: MULTI_LINE,
    expectedTool: 'make_takes',
    mustIncludePrompt: ['Whole Bean Bags'],
    answer: { brief: 'Whole Bean Bags holiday bundle', reply: 'Making 4 takes now.' },
  },
  {
    id: 10,
    message: 'Make 4 takes with this product',
    profile: MULTI_LINE,
    context: [{ kind: 'product', feedId: 'f1', rowId: 'r1', label: 'Classic Cold Brew' }],
    expectedTool: 'make_takes',
    mustIncludePrompt: ['Picked product: Classic Cold Brew'],
    answer: { brief: 'Classic Cold Brew product ads', reply: 'Making 4 takes with Classic Cold Brew.' },
  },

  // more_like_this (4)
  {
    id: 11,
    message: 'More like this',
    context: [{ kind: 'take', id: 'take-1', label: 'Take 1', width: 1080, height: 1080 }],
    expectedTool: 'more_like_this',
    mustIncludePrompt: ['Selected take: Take 1 (id: take-1'],
    answer: { targetTakeId: 'take-1', reply: 'Making 4 more like Take 1.' },
  },
  {
    id: 12,
    message: 'Give me 4 more like Take 2',
    expectedTool: 'more_like_this',
    mustIncludePrompt: ['Take 2 (id: take-2'],
    answer: { targetTakeId: 'take-2', reply: 'Making 4 more like Take 2.' },
  },
  {
    id: 13,
    message: 'Do variations like Take 3 with punchier copy',
    expectedTool: 'more_like_this',
    mustIncludePrompt: ['Take 3 (id: take-3'],
    answer: { targetTakeId: 'take-3', brief: 'Punchier copy', reply: 'Making 4 punchier takes like Take 3.' },
  },
  {
    id: 14,
    message: 'More in this style please',
    context: [{ kind: 'take', id: 'take-2', label: 'Take 2', width: 1080, height: 1080 }],
    expectedTool: 'more_like_this',
    mustIncludePrompt: ['Selected take: Take 2'],
    answer: { targetTakeId: 'take-2', reply: 'Making 4 more in this style.' },
  },

  // other_sizes (4)
  {
    id: 15,
    message: 'Make this in story and banner sizes',
    context: [{ kind: 'take', id: 'take-1', label: 'Take 1', width: 1080, height: 1080 }],
    expectedTool: 'other_sizes',
    mustIncludePrompt: ['Selected take: Take 1', 'story and banner'],
    answer: {
      targetTakeId: 'take-1',
      sizes: [
        { width: 1080, height: 1920, label: 'Story 1080×1920' },
        { width: 1200, height: 628, label: 'Landscape 1200×628' },
      ],
    },
  },
  {
    id: 16,
    message: 'Resize Take 2 to 9:16',
    expectedTool: 'other_sizes',
    mustIncludePrompt: ['Take 2 (id: take-2', '9:16'],
    answer: { targetTakeId: 'take-2', sizes: [{ width: 1080, height: 1920, label: 'Story 1080×1920' }] },
  },
  {
    id: 17,
    message: 'Adapt Take 1 for portrait 4:5 and YouTube 16:9',
    expectedTool: 'other_sizes',
    mustIncludePrompt: ['4:5', '16:9'],
    answer: {
      targetTakeId: 'take-1',
      sizes: [
        { width: 1080, height: 1350, label: 'Portrait 1080×1350' },
        { width: 1920, height: 1080, label: 'Wide 1920×1080' },
      ],
    },
  },
  {
    id: 18,
    message: 'Give me Facebook link landscape for this',
    context: [{ kind: 'take', id: 'take-3', label: 'Take 3', width: 1080, height: 1350 }],
    expectedTool: 'other_sizes',
    mustIncludePrompt: ['Selected take: Take 3', 'landscape'],
    answer: { targetTakeId: 'take-3', sizes: [{ width: 1200, height: 628, label: 'Landscape 1200×628' }] },
  },

  // refine_take (4)
  {
    id: 19,
    message: 'Make the headline bigger and warmer',
    context: [{ kind: 'take', id: 'take-2', label: 'Take 2', width: 1080, height: 1080 }],
    expectedTool: 'refine_take',
    mustIncludePrompt: ['Selected take: Take 2', 'headline bigger'],
    answer: { targetTakeId: 'take-2', brief: 'Make the headline bigger and warmer' },
  },
  {
    id: 20,
    message: 'Replace the painted spot with warm linen texture',
    context: [{ kind: 'marks', takeId: 'take-2', marksAssetId: 'marks-1', label: 'Painted area · Take 2' }],
    expectedTool: 'refine_take',
    mustIncludePrompt: ['Painted refine area on take id take-2'],
    answer: { targetTakeId: 'take-2', brief: 'Replace painted area with warm linen texture' },
  },
  {
    id: 21,
    message: 'Remove the badge on Take 1',
    expectedTool: 'refine_take',
    mustIncludePrompt: ['Take 1 (id: take-1', 'Remove the badge'],
    answer: { targetTakeId: 'take-1', brief: 'Remove the badge' },
  },
  {
    id: 22,
    message: 'Change the background to deep espresso',
    context: [{ kind: 'take', id: 'take-3', label: 'Take 3', width: 1080, height: 1350 }],
    expectedTool: 'refine_take',
    mustIncludePrompt: ['Selected take: Take 3', 'deep espresso'],
    answer: { targetTakeId: 'take-3', brief: 'Change the background to deep espresso' },
  },

  // answer_brand (4)
  {
    id: 23,
    message: 'What are our brand colours and fonts?',
    expectedTool: 'answer_brand',
    mustIncludePrompt: ['Deep Espresso #231815', 'Fraunces'],
    answer: { reply: 'Deep Espresso (#231815) and Warm Oat (#F5EFE6), with Fraunces and Inter.' },
  },
  {
    id: 24,
    message: 'Who is our target audience in the brand profile?',
    expectedTool: 'answer_brand',
    mustIncludePrompt: ['Busy creative professionals'],
    answer: { reply: 'Busy creative professionals looking for smooth low-acid energy.' },
  },
  {
    id: 25,
    message: 'What should we avoid in our brand voice?',
    expectedTool: 'answer_brand',
    mustIncludePrompt: ['Cheap neon discounts'],
    answer: { reply: 'Avoid cheap neon discounts; stay warm and grounded.' },
  },
  {
    id: 26,
    message: 'Which product lines do we have?',
    profile: MULTI_LINE,
    expectedTool: 'answer_brand',
    mustIncludePrompt: ['Cold Brew Cans', 'Whole Bean Bags', 'Matcha Tins'],
    answer: { reply: 'Cold Brew Cans, Whole Bean Bags, and Matcha Tins.' },
  },

  // ask_clarification (4)
  {
    id: 27,
    message: 'Make 4 ads for our festive campaign',
    profile: MULTI_LINE,
    expectedTool: 'ask_clarification',
    mustIncludePrompt: ['Cold Brew Cans', 'Whole Bean Bags', 'Matcha Tins'],
    answer: {
      reply: 'Which product line is this festive campaign for?',
      clarificationOptions: ['Cold Brew Cans', 'Whole Bean Bags', 'Matcha Tins'],
    },
  },
  {
    id: 28,
    message: 'Make other sizes for Take 1',
    expectedTool: 'ask_clarification',
    mustIncludePrompt: ['Take 1 (id: take-1', 'other sizes'],
    answer: {
      reply: 'Which sizes do you want for Take 1?',
      targetTakeId: 'take-1',
      clarificationOptions: ['Story (1080×1920)', 'Portrait (1080×1350)', 'Landscape (1200×628)'],
    },
  },
  {
    id: 29,
    message: 'More like this',
    expectedTool: 'ask_clarification',
    mustIncludePrompt: ['Take 1', 'Take 2', 'Take 3'],
    answer: { reply: 'Which take would you like more like?', clarificationOptions: ['Take 1', 'Take 2', 'Take 3'] },
  },
  {
    id: 30,
    message: 'Make the headline bigger',
    expectedTool: 'ask_clarification',
    mustIncludePrompt: ['headline bigger', 'Take 1'],
    answer: { reply: 'Which take should I refine?', clarificationOptions: ['Take 1', 'Take 2', 'Take 3'] },
  },
]

describe('chatRouter', () => {
  it('declares the luna preset on gpt-6-luna with strict JSON schema and documents every tool in its prompt', () => {
    expect(chatRouter.kind).toBe('text')
    expect(chatRouter.presets.luna?.model).toBe('gpt-6-luna')
    const schema = answerSchema(ChatRouterAnswer)
    expect(schema.type).toBe('object')
    expect(schema.additionalProperties).toBe(false)
    expect(schema.required).toEqual([
      'tool',
      'reply',
      'brief',
      'targetTakeId',
      'sizes',
      'clarificationOptions',
      'nextSteps',
    ])
    for (const tool of CHAT_TOOLS) {
      expect(chatRouter.prompt).toContain(`"${tool}"`)
    }
  })

  it('builds a non-duplicated prompt with brand facts, project brief, chips, takes and history', () => {
    const call = chatRouterCall({
      message: 'Make story and banner sizes for Take 1',
      brand: BRAND,
      profile: MULTI_LINE,
      projectBrief: 'Diwali gifting push — focus on corporate gift boxes.',
      context: [
        { kind: 'take', id: 'take-1', label: 'Take 1', width: 1080, height: 1080 },
        { kind: 'product', feedId: 'feed-1', rowId: 'row-1', label: 'Cold Brew 6-Pack', option: 'Unsweetened' },
      ],
      takes: BOARD_TAKES,
      history: [{ role: 'user', text: 'Give me Diwali ideas' }],
    })
    expect(call.kind).toBe('text')
    if (call.kind !== 'text') throw new Error('expected text call')
    expect(call.prompt.match(/Product lines:/g)).toHaveLength(1)
    expect(call.prompt).toContain('Project brief:\nDiwali gifting push')
    expect(call.prompt).toContain('Selected take: Take 1 (id: take-1, 1080x1080)')
    expect(call.prompt).toContain('Picked product: Cold Brew 6-Pack (Unsweetened)')
    expect(call.prompt).toContain('Recent chat:\nuser: Give me Diwali ideas')
    expect(call.schema).toEqual(answerSchema(ChatRouterAnswer))
  })

  it('covers all 7 tools across 30 realistic prompts with required context signals and valid answers', () => {
    expect(CASES).toHaveLength(30)
    const seen = new Set<ChatTool>()
    for (const c of CASES) {
      const call = chatRouterCall({
        message: c.message,
        brand: BRAND,
        profile: c.profile ?? SINGLE_LINE,
        context: c.context,
        takes: BOARD_TAKES,
      })
      expect(call.kind, `case #${c.id}`).toBe('text')
      if (call.kind !== 'text') continue
      expect(call.instructions, `case #${c.id}`).toContain(`"${c.expectedTool}"`)
      for (const expected of c.mustIncludePrompt) {
        expect(call.prompt, `case #${c.id} missing "${expected}"`).toContain(expected)
      }
      const parsed = ChatRouterAnswer.parse({
        tool: c.expectedTool,
        reply: 'On it.',
        brief: '',
        targetTakeId: '',
        sizes: [],
        clarificationOptions: [],
        nextSteps: [{ label: 'Get 6 ideas', tool: 'write_ideas', prompt: 'Give me 6 ideas' }],
        ...c.answer,
      })
      seen.add(parsed.tool)
      for (const step of parsed.nextSteps) expect(CHAT_TOOLS).toContain(step.tool)
    }
    expect(seen.size).toBe(CHAT_TOOLS.length)
  })
})
