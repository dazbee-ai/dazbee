// Board chat tool execution (Spec B, #485, #489): executes the tool picked by `chat-router`
// immediately (Q29 = NO: picture tools run straight away via `startBoardFlowJob`).
import type { PgBoss } from 'pg-boss'

import type { ChatRouterTake } from '@dazbee/ai'
import { type Db, newId } from '@dazbee/db'
import {
  type AiSize,
  type BoardChatDirectAction,
  type BoardChatMessagePayload,
  type BoardContent,
  briefTitle,
  type ChatContextItem,
  type ChatRouterAnswer,
  isAiSize,
  MAX_REFERENCES,
  type PickedFeedProduct,
  type SendBoardChatMessage,
} from '@dazbee/schema'
import type { Storage } from '@dazbee/storage'

import { startBoardFlowJob } from '../ai/board-flow.ts'
import type { Starter } from '../ai/start-job.ts'
import { ChatCallRefused, chatRefusal } from './chat-runner.ts'

/** A ready take on the board with its resolved asset id. */
export interface ReadyTake extends ChatRouterTake {
  assetId: string
}

/** Dependencies for executing picture tools from board chat. */
export interface ChatToolDeps {
  db: Db
  storage: Storage
  boss: PgBoss | null
  flowQueue: string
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
    case 'make_takes':
      return {
        tool: 'make_takes',
        reply: action.ideaTitle ? `Making 4 takes for "${action.ideaTitle}".` : 'Making 4 takes now.',
        brief: action.words,
        targetTakeId: '',
        sizes: [],
        clarificationOptions: [],
        nextSteps: [],
      }
    case 'write_ideas':
      return {
        tool: 'write_ideas',
        reply: 'Writing 6 ad angles.',
        brief: action.words || userText,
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
  },
): Promise<{ reply: string; payload: BoardChatMessagePayload }> {
  const { answer, boardId, input, takes, readSources } = ctx
  const basePayload: BoardChatMessagePayload = {
    tool: answer.tool,
    ...(readSources.length > 0 ? { readSources } : {}),
    ...(answer.nextSteps.length > 0 ? { nextSteps: answer.nextSteps.slice(0, 3) } : {}),
  }

  switch (answer.tool) {
    case 'answer_brand':
    case 'write_ideas':
      return { reply: answer.reply || 'Here is what I found.', payload: basePayload }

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
      const idea = input.directAction?.kind === 'make_takes' ? input.directAction.idea : undefined
      const title =
        (input.directAction?.kind === 'make_takes' ? input.directAction.ideaTitle : undefined) ?? briefTitle(words)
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
      return {
        reply: answer.reply || `Making ${sizeJobs.length} sizes for ${target.name}.`,
        payload: {
          ...basePayload,
          job: {
            jobId: started.job,
            kind: 'resize',
            sectionId,
            takeId: target.id,
            takeIds: sizeJobs.map((s) => s.takeId),
            title: `${sizeJobs.length} sizes · ${target.name}`,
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
