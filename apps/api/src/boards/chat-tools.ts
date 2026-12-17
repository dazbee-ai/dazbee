// Board chat tool execution (Spec B, #485, #489): executes the tool picked by `chat-router`
// immediately (Q29 = NO: picture tools run straight away via `startBoardFlowJob`).
import type { PgBoss } from 'pg-boss'

import { type ChatRouterTake, formatIdeaAngle, ideasCall } from '@dazbee/ai'
import { type Db, newId } from '@dazbee/db'
import {
  type AiSize,
  type BoardChatDirectAction,
  type BoardChatMessagePayload,
  type BoardContent,
  type BrandFacts,
  briefTitle,
  type ChatContextItem,
  type ChatRouterAnswer,
  CLARIFICATION_OPTION_MAX,
  clipText,
  IdeasAnswer,
  isAiSize,
  type KitSummary,
  MAX_CLARIFICATION_OPTIONS,
  MAX_REFERENCES,
  type PickedFeedProduct,
  type SendBoardChatMessage,
} from '@dazbee/schema'
import type { Storage } from '@dazbee/storage'

import { startBoardFlowJob } from '../ai/board-flow.ts'
import { resolvePickedProduct } from '../ai/picked-product.ts'
import type { Starter } from '../ai/start-job.ts'
import { ChatCallRefused, chatRefusal, type ChatTextRunner } from './chat-runner.ts'

/** A ready take on the board with its resolved asset id. */
export interface ReadyTake extends ChatRouterTake {
  assetId: string
}

/** Dependencies for executing picture and ideas tools from board chat. */
export interface ChatToolDeps {
  db: Db
  storage: Storage
  boss: PgBoss | null
  flowQueue: string
  chatCall: ChatTextRunner | null
}

const DEFAULT_SIZE: AiSize = { width: 1080, height: 1080 }
const STANDARD_SIZE_OPTIONS = ['Story (1080×1920)', 'Portrait (1080×1350)', 'Landscape (1200×628)']

/** Lists every ready take on a Board so the router and tools can target them by id or name. */
export function readyTakesOnBoard(content: BoardContent): ReadyTake[] {
  const out: ReadyTake[] = []
  for (const [id, pic] of Object.entries(content.pictures)) {
    const assetId = pic.assetId
    if (!assetId) continue
    if (pic.ai && pic.ai.state !== 'ready') continue
    const sectionTitle = pic.sectionId ? content.sections[pic.sectionId]?.title : undefined
    out.push({
      id,
      name: pic.name,
      ...(sectionTitle ? { sectionTitle } : {}),
      width: Math.round(pic.width),
      height: Math.round(pic.height),
      assetId,
    })
  }
  return out
}

/** Builds a deterministic `ChatRouterAnswer` for direct button clicks without an LLM router call. */
export function directActionAnswer(action: BoardChatDirectAction, userText: string): ChatRouterAnswer {
  switch (action.kind) {
    case 'make_takes': {
      const title = action.angle?.title ?? action.ideaTitle
      return {
        tool: 'make_takes',
        reply: title ? `Making 4 takes for "${title}".` : 'Making 4 takes now.',
        brief: action.words,
        targetTakeId: '',
        sizes: [],
        clarificationOptions: [],
        nextSteps: [],
      }
    }
    case 'write_ideas':
      return {
        tool: 'write_ideas',
        reply: 'Writing 6 ad angles.',
        brief: action.words ?? userText,
        targetTakeId: '',
        sizes: [],
        clarificationOptions: [],
        nextSteps: [],
      }
    case 'other_sizes':
      return {
        tool: 'other_sizes',
        reply: `Making ${action.sizes.length} sizes now.`,
        brief: '',
        targetTakeId: action.takeId,
        sizes: action.sizes.map((s) => ({ width: s.width, height: s.height, label: `${s.width}×${s.height}` })),
        clarificationOptions: [],
        nextSteps: [],
      }
  }
}

/** Executes the router's chosen tool immediately (Q29 = NO) and returns the assistant reply + payload. */
export async function executeChatTool(
  deps: ChatToolDeps,
  starter: Starter,
  ctx: {
    boardId: string
    input: SendBoardChatMessage
    answer: ChatRouterAnswer
    takes: ReadyTake[]
    readSources: string[]
    facts: BrandFacts
    kit: KitSummary | null
    projectBrief: string | null
    hasProductsFeed?: boolean
    history?: readonly { role: string; text: string }[]
  },
): Promise<{ reply: string; payload: BoardChatMessagePayload }> {
  const {
    answer,
    boardId,
    input,
    takes,
    readSources,
    facts,
    kit,
    projectBrief,
    hasProductsFeed = false,
    history = [],
  } = ctx

  // Guard multi-line brands against ambiguous briefs/ideas when no line, product, or take is named.
  const ambiguousLines = findAmbiguousProductLines(kit, input, answer, history)
  if (ambiguousLines) {
    return {
      reply: 'Which product line is this for? Pick one below or attach a product from your feed.',
      payload: {
        tool: 'ask_clarification',
        ...(readSources.length > 0 ? { readSources } : {}),
        // The brand's first lines as many as fit beside "Whole brand".
        clarificationOptions: [
          ...ambiguousLines
            .slice(0, MAX_CLARIFICATION_OPTIONS - 1)
            .map((line) => clipText(line, CLARIFICATION_OPTION_MAX)),
          'Whole brand',
        ],
        ...(hasProductsFeed ? { suggestPickProduct: true } : {}),
      },
    }
  }

  const suggestPickProduct =
    hasProductsFeed && wantsProductVisualWithoutPhoto(answer.brief || input.text, input) ? true : undefined

  const basePayload: BoardChatMessagePayload = {
    tool: answer.tool,
    ...(readSources.length > 0 ? { readSources } : {}),
    ...(suggestPickProduct ? { suggestPickProduct } : {}),
    ...(answer.nextSteps.length > 0 ? { nextSteps: answer.nextSteps.slice(0, 3) } : {}),
  }

  switch (answer.tool) {
    case 'answer_brand':
      return { reply: answer.reply || 'Here is what I found.', payload: basePayload }

    case 'write_ideas': {
      if (!deps.chatCall) throw new ChatCallRefused(503, 'Chat AI is not available here')
      const productRef = resolveProduct(input)
      const product = productRef
        ? await resolvePickedProduct(deps.db, starter.workspace, starter.brand.id, productRef)
        : undefined
      const requestText =
        input.directAction?.kind === 'write_ideas'
          ? (input.directAction.words?.trim() ?? '')
          : answer.brief.trim() || input.text
      const callInput = ideasCall({
        request: requestText || undefined,
        brand: facts,
        kit,
        projectBrief,
        product,
      })
      if (callInput.kind !== 'text') throw new Error('ideas must build a text call')
      const result = await deps.chatCall({
        workspace: starter.workspace,
        member: starter.member,
        fn: 'ideas',
        input: callInput,
      })
      const parsed = IdeasAnswer.safeParse(result.json)
      if (!parsed.success) throw new ChatCallRefused(503, 'Ideas came back in an unreadable shape. Try again.')
      const first = parsed.data.angles[0]
      const nextSteps =
        answer.nextSteps.length > 0
          ? answer.nextSteps.slice(0, 3)
          : [
              ...(first
                ? [
                    {
                      label: `Make 4 · ${first.title}`,
                      tool: 'make_takes' as const,
                      prompt: `Make 4 takes for "${first.title}"`,
                    },
                  ]
                : []),
              {
                label: 'Try fresh angles',
                tool: 'write_ideas' as const,
                prompt: 'Give me 6 different ad angles',
              },
            ]
      return {
        reply: parsed.data.note.trim() || `Here are ${parsed.data.angles.length} ad angles to pick from.`,
        payload: {
          ...basePayload,
          ideas: parsed.data.angles,
          ...(productRef ? { product: productRef } : {}),
          nextSteps,
        },
      }
    }

    case 'ask_clarification':
      return {
        reply: answer.reply || 'Could you clarify what you want to make?',
        payload: {
          ...basePayload,
          ...(answer.clarificationOptions.length > 0 ? { clarificationOptions: answer.clarificationOptions } : {}),
        },
      }

    case 'make_takes': {
      const boss = requireBoss(deps.boss)
      const words = clipWords(answer.brief.trim() || input.text)
      const sectionId = newId()
      const takeIds = [newId(), newId(), newId(), newId()]
      const directMake = input.directAction?.kind === 'make_takes' ? input.directAction : null
      const idea = directMake?.angle ? formatIdeaAngle(directMake.angle) : directMake?.idea
      const title = directMake?.angle?.title ?? directMake?.ideaTitle ?? briefTitle(words)
      const product = resolveProduct(input)
      const started = await startBoardFlowJob(
        { db: deps.db, storage: deps.storage, boss, queue: deps.flowQueue },
        starter,
        boardId,
        {
          kind: 'round',
          sectionId,
          takeIds,
          words,
          ...(idea ? { idea } : {}),
          ...(input.pageId ? { pageId: input.pageId } : {}),
          pictures: collectAssetIds(input),
          ...(product ? { product } : {}),
          size: input.size ?? DEFAULT_SIZE,
          ...(input.kit ? { kit: input.kit } : {}),
        },
      )
      if (!started.ok) throw chatRefusal(started.refusal)
      return {
        reply: answer.reply || `Making 4 takes for "${title}".`,
        payload: {
          ...basePayload,
          job: { jobId: started.job, kind: 'round', sectionId, takeIds, title },
        },
      }
    }

    case 'more_like_this': {
      const target = resolveTargetTake(answer.targetTakeId, input.context, takes)
      if (!target) return clarifyTake('Which take would you like 4 more like?', takes, readSources)
      const boss = requireBoss(deps.boss)
      const words = clipWords(answer.brief.trim() || input.text)
      const sectionId = newId()
      const takeIds = [newId(), newId(), newId(), newId()]
      const title = `More like ${target.name}`
      const product = resolveProduct(input)
      const started = await startBoardFlowJob(
        { db: deps.db, storage: deps.storage, boss, queue: deps.flowQueue },
        starter,
        boardId,
        {
          kind: 'more-like-this',
          likedAssetId: target.assetId,
          besideId: target.id,
          sectionId,
          takeIds,
          words,
          ...(input.pageId ? { pageId: input.pageId } : {}),
          pictures: collectAssetIds(input),
          ...(product ? { product } : {}),
          size: input.size ?? safeAiSize(target.width, target.height),
          ...(input.kit ? { kit: input.kit } : {}),
        },
      )
      if (!started.ok) throw chatRefusal(started.refusal)
      return {
        reply: answer.reply || `Making 4 more takes like ${target.name}.`,
        payload: {
          ...basePayload,
          job: { jobId: started.job, kind: 'more-like-this', sectionId, takeId: target.id, takeIds, title },
        },
      }
    }

    case 'other_sizes': {
      const target = resolveTargetTake(answer.targetTakeId, input.context, takes)
      if (!target) return clarifyTake('Which take should I adapt to other sizes?', takes, readSources)
      const sizes = clampSizes(answer.sizes)
      if (sizes.length === 0) {
        return {
          reply: `Which sizes do you want for ${target.name}?`,
          payload: {
            tool: 'ask_clarification',
            ...(readSources.length > 0 ? { readSources } : {}),
            clarificationOptions: STANDARD_SIZE_OPTIONS,
            meta: { takeId: target.id },
          },
        }
      }
      const boss = requireBoss(deps.boss)
      const sectionId = newId()
      const sizeJobs = sizes.map((s) => ({ takeId: newId(), width: s.width, height: s.height }))
      const started = await startBoardFlowJob(
        { db: deps.db, storage: deps.storage, boss, queue: deps.flowQueue },
        starter,
        boardId,
        {
          kind: 'resize',
          takeId: target.id,
          pictureAssetId: target.assetId,
          sectionId,
          ...(input.pageId ? { pageId: input.pageId } : {}),
          sizes: sizeJobs,
        },
      )
      if (!started.ok) throw chatRefusal(started.refusal)
      const sizeWord = sizeJobs.length === 1 ? 'size' : 'sizes'
      return {
        reply: answer.reply || `Making ${sizeJobs.length} ${sizeWord} for ${target.name}.`,
        payload: {
          ...basePayload,
          job: {
            jobId: started.job,
            kind: 'resize',
            sectionId,
            takeId: target.id,
            takeIds: sizeJobs.map((s) => s.takeId),
            title: `${sizeJobs.length} ${sizeWord} · ${target.name}`,
          },
        },
      }
    }

    case 'refine_take': {
      const marks = input.context?.find((c) => c.kind === 'marks')
      const target = resolveTargetTake(marks?.takeId ?? answer.targetTakeId, input.context, takes)
      if (!target) return clarifyTake('Which take should I refine?', takes, readSources)
      const boss = requireBoss(deps.boss)
      const message = clipWords(answer.brief.trim() || input.text)
      const started = await startBoardFlowJob(
        { db: deps.db, storage: deps.storage, boss, queue: deps.flowQueue },
        starter,
        boardId,
        {
          kind: 'refine',
          takeId: target.id,
          pictureAssetId: target.assetId,
          message,
          ...(marks ? { marksAssetId: marks.marksAssetId } : {}),
          size: safeAiSize(target.width, target.height),
        },
      )
      if (!started.ok) throw chatRefusal(started.refusal)
      return {
        reply: answer.reply || `Refining ${target.name}.`,
        payload: {
          ...basePayload,
          job: { jobId: started.job, kind: 'refine', takeId: target.id, title: `Refine · ${target.name}` },
        },
      }
    }
  }
}

function resolveTargetTake(
  preferredId: string,
  context: readonly ChatContextItem[] | undefined,
  takes: readonly ReadyTake[],
): ReadyTake | null {
  const candidates = [preferredId.trim(), ...(context?.filter((c) => c.kind === 'take').map((c) => c.id) ?? [])].filter(
    Boolean,
  )
  for (const id of candidates) {
    const found = takes.find((t) => t.id === id)
    if (found) return found
  }
  return null
}

function clarifyTake(
  question: string,
  takes: readonly ReadyTake[],
  readSources: string[],
): { reply: string; payload: BoardChatMessagePayload } {
  return {
    reply: question,
    payload: {
      tool: 'ask_clarification',
      ...(readSources.length > 0 ? { readSources } : {}),
      ...(takes.length > 0 ? { clarificationOptions: takes.slice(0, 6).map((t) => t.name) } : {}),
    },
  }
}

function clampSizes(sizes: readonly { width: number; height: number }[]): AiSize[] {
  return sizes
    .map((s) => ({ width: Math.min(Math.round(s.width), 4096), height: Math.min(Math.round(s.height), 4096) }))
    .filter((s) => s.width >= 64 && s.height >= 64 && isAiSize(s))
    .slice(0, 8)
}

function safeAiSize(width: number, height: number): AiSize {
  const candidate = { width: Math.min(Math.round(width), 4096), height: Math.min(Math.round(height), 4096) }
  return candidate.width >= 64 && candidate.height >= 64 && isAiSize(candidate) ? candidate : DEFAULT_SIZE
}

function clipWords(text: string): string {
  return text.trim().slice(0, 4000)
}

function collectAssetIds(input: SendBoardChatMessage): string[] {
  const ids = new Set<string>(input.pictures ?? [])
  for (const item of input.context ?? []) {
    if (item.kind === 'asset') ids.add(item.assetId)
  }
  return [...ids].slice(0, MAX_REFERENCES)
}

function resolveProduct(input: SendBoardChatMessage): PickedFeedProduct | undefined {
  if (input.product) return input.product
  const chip = input.context?.find((c) => c.kind === 'product')
  return chip ? { feedId: chip.feedId, rowId: chip.rowId } : undefined
}

function requireBoss(boss: PgBoss | null): PgBoss {
  if (!boss) throw new ChatCallRefused(503, 'AI jobs can’t be started here')
  return boss
}

const PRODUCT_VISUAL_RE =
  /\b(product|close[\s-]?up|pack\s?shot|packshot|packaging|bottle|can|cans|jar|box|tin|pouch|tube|hero\s+shot|real\s+photo|sku|variant)\b/i

/** Returns true when the prompt asks for product visuals without a picked product or uploaded photo (F7). */
function wantsProductVisualWithoutPhoto(text: string, input: SendBoardChatMessage): boolean {
  if (resolveProduct(input) || collectAssetIds(input).length > 0) return false
  return PRODUCT_VISUAL_RE.test(text)
}

/**
 * Returns the brand's product line names when a multi-line brand receives an ambiguous brief/ideas
 * request naming neither a product line nor a picked product nor a selected take.
 */
function findAmbiguousProductLines(
  kit: KitSummary | null,
  input: SendBoardChatMessage,
  answer: ChatRouterAnswer,
  history: readonly { role: string; text: string }[],
): string[] | null {
  if (!kit || input.directAction) return null
  if (answer.tool !== 'make_takes' && answer.tool !== 'write_ideas') return null
  if (resolveProduct(input)) return null
  if (input.context?.some((c) => c.kind === 'take' || c.kind === 'marks')) return null
  const lines = kit.core.product_lines.map((line) => line.name.trim()).filter(Boolean)
  if (lines.length < 2) return null
  const combined = `${input.text} ${answer.brief} ${history
    .slice(-4)
    .map((h) => h.text)
    .join(' ')}`.toLowerCase()
  if (/\b(whole brand|all lines|all products|brand[\s-]?wide)\b/i.test(combined)) return null
  const matchesLine = lines.some((line) => {
    const tokens = line
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((tok) => tok.length >= 4)
    return combined.includes(line.toLowerCase()) || tokens.some((tok) => combined.includes(tok))
  })
  return matchesLine ? null : lines
}
