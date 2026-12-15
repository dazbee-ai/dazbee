// The board chat router (`chat-router`, Spec B #485/#489): routes a user's board chat message
// to one of the 7 live tools with brand facts, active context chips, board takes, and recent turns.
import {
  answerSchema,
  type BrandFacts,
  type BrandProfile,
  type CallInput,
  type ChatContextItem,
  ChatRouterAnswer,
} from '@dazbee/schema'

import { brandText } from '../brand-text.ts'
import { CHAT_ROUTER_PROMPT } from '../prompts/ads/chat-router.ts'
import type { AiFunctionDef } from './types.ts'

/** A recent turn passed to the chat router for conversational continuity. */
export interface ChatRouterTurn {
  role: 'user' | 'assistant' | 'log'
  text: string
}

/** One ready take currently on the board, so the router can resolve "Take 2" by name or id. */
export interface ChatRouterTake {
  id: string
  name: string
  sectionTitle?: string
  width: number
  height: number
}

/** Everything the board chat router reads to pick a tool. */
export interface ChatRouterInput {
  message: string
  brand: BrandFacts
  profile?: BrandProfile | null | undefined
  projectBrief?: string | null | undefined
  context?: ChatContextItem[] | undefined
  takes?: ChatRouterTake[] | undefined
  history?: ChatRouterTurn[] | undefined
}

export const chatRouter: AiFunctionDef = {
  kind: 'text',
  answer: ChatRouterAnswer,
  prompt: CHAT_ROUTER_PROMPT,
  ceiling: 2000,
  presets: {
    luna: {
      model: 'gpt-6-luna',
      settings: { effort: 'low', tier: 'fast' },
      guess: { cost: 60_000n, seconds: 2 },
    },
  },
}

/** Builds the metered text call for `chat-router`. */
export function chatRouterCall(input: ChatRouterInput, instructions: string = CHAT_ROUTER_PROMPT): CallInput {
  const parts = [
    brandText(input.brand, input.profile ?? null),
    input.projectBrief?.trim() ? `Project brief:\n${input.projectBrief.trim()}` : '',
    formatContext(input.context ?? []),
    formatTakes(input.takes ?? []),
    formatHistory(input.history ?? []),
    `User message:\n${input.message}`,
  ]
  return {
    kind: 'text',
    instructions,
    prompt: parts.filter(Boolean).join('\n\n'),
    pictures: [],
    schema: answerSchema(ChatRouterAnswer),
  }
}

function formatContext(items: readonly ChatContextItem[]): string {
  if (items.length === 0) return ''
  const rows = items.map((item) => {
    switch (item.kind) {
      case 'take':
        return `- Selected take: ${item.label} (id: ${item.id}${item.width && item.height ? `, ${item.width}x${item.height}` : ''})`
      case 'section':
        return `- Selected section: ${item.label} (id: ${item.id})`
      case 'note':
        return `- Selected note: ${item.label}${item.text ? ` — "${item.text.slice(0, 200)}"` : ''}`
      case 'asset':
        return `- Attached image: ${item.label} (assetId: ${item.assetId})`
      case 'marks':
        return `- Painted refine area on take id ${item.takeId}: ${item.label} (marksAssetId: ${item.marksAssetId})`
      case 'product':
        return `- Picked product: ${item.label}${item.option ? ` (${item.option})` : ''} (feedId: ${item.feedId}, rowId: ${item.rowId})`
    }
  })
  return `Active context chips:\n${rows.join('\n')}`
}

function formatTakes(takes: readonly ChatRouterTake[]): string {
  if (takes.length === 0) return ''
  const rows = takes
    .slice(0, 24)
    .map(
      (t) =>
        `- ${t.name} (id: ${t.id}, ${t.width}x${t.height}${t.sectionTitle ? `, section: "${t.sectionTitle}"` : ''})`,
    )
  return `Ready takes on board:\n${rows.join('\n')}`
}

function formatHistory(turns: readonly ChatRouterTurn[]): string {
  if (turns.length === 0) return ''
  const rows = turns.slice(-8).map((turn) => `${turn.role}: ${turn.text.slice(0, 300)}`)
  return `Recent chat:\n${rows.join('\n')}`
}
