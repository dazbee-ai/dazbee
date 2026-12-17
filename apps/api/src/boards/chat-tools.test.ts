// The board chat's tools without Postgres: the product line question it asks a brand that sells many lines.
import { readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

import {
  BoardChatMessagePayload,
  type BrandLooks,
  CLARIFICATION_OPTION_MAX,
  kitSummary,
  MAX_CLARIFICATION_OPTIONS,
} from '@dazbee/schema'

import type { Starter } from '../ai/start-job.ts'
import { type ChatToolDeps, executeChatTool } from './chat-tools.ts'

/** The Whole Truth's kit summary with `count` product lines, each named at `length` characters. */
function kitWithLines(count: number, length: number) {
  const { kit } = JSON.parse(
    readFileSync(
      new URL('../../../../packages/schema/src/fixtures/brand-looks-wholetruth.json', import.meta.url),
      'utf8',
    ),
  ) as { kit: BrandLooks }
  const lines = Array.from({ length: count }, (_, n) => ({
    name: `Line ${String(n + 1).padStart(2, '0')} `.padEnd(length, 'x'),
    kind: 'physical' as const,
  }))
  return kitSummary({ ...kit, core: { ...kit.core, product_lines: lines } })
}

describe('the product line question', () => {
  it('offers as many lines as a message holds, each cut to an option’s length, and the whole brand last', async () => {
    const { payload } = await executeChatTool({} as ChatToolDeps, {} as Starter, {
      boardId: 'board',
      input: { text: 'Make four ads for the sale' },
      answer: {
        tool: 'make_takes',
        reply: '',
        brief: 'Four ads for the sale',
        targetTakeId: '',
        sizes: [],
        clarificationOptions: [],
        nextSteps: [],
      },
      takes: [],
      readSources: [],
      facts: { name: 'The Whole Truth', colors: [], fonts: [], voice: '' },
      kit: kitWithLines(14, CLARIFICATION_OPTION_MAX + 50),
      projectBrief: null,
    })
    expect(payload.tool).toBe('ask_clarification')
    const options = payload.clarificationOptions ?? []
    expect(options).toHaveLength(MAX_CLARIFICATION_OPTIONS)
    expect(options.at(-1)).toBe('Whole brand')
    expect(options[0]?.startsWith('Line 01')).toBe(true)
    expect(Math.max(...options.map((o) => o.length))).toBeLessThanOrEqual(CLARIFICATION_OPTION_MAX)
    expect(BoardChatMessagePayload.safeParse(payload).success).toBe(true)
  })
})
