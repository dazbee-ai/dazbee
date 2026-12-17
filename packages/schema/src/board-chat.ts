// Board chat contracts (Spec B, #485, #489): persistent per-board chats, messages, context chips,
// router tool union, structured ideas, suggested next steps, and action log payloads.
import { z } from 'zod'

import { MAX_REFERENCES } from './ai.ts'
import { KitPicks, PickedFeedProduct } from './ai-api.ts'
import { AiSize } from './ai-flow.ts'
import { AssetId, Id } from './primitives.ts'

/** Every tool the board chat router can invoke. */
export const CHAT_TOOLS = [
  'write_ideas',
  'make_takes',
  'more_like_this',
  'other_sizes',
  'refine_take',
  'answer_brand',
  'ask_clarification',
] as const

export const ChatTool = z.enum(CHAT_TOOLS)
export type ChatTool = z.infer<typeof ChatTool>

/** Who wrote a message in a board chat: a workspace member, the assistant, or a board-side action log. */
export const BOARD_CHAT_ROLES = ['user', 'assistant', 'log'] as const

export const BoardChatRole = z.enum(BOARD_CHAT_ROLES)
export type BoardChatRole = z.infer<typeof BoardChatRole>

/** Board-side clicks recorded into the chat as single-line action log entries. */
export const CHAT_LOG_ACTIONS = [
  'more_like_this',
  'refine_opened',
  'try_again',
  'put_on_board',
  'make_editable',
  'other_sizes',
  'picked_idea',
] as const

export const ChatLogAction = z.enum(CHAT_LOG_ACTIONS)
export type ChatLogAction = z.infer<typeof ChatLogAction>

/** A picked feed product as a chat chip: the feed row, and its name, option and photo to show. */
export const ChatProductChip = z.object({
  kind: z.literal('product'),
  feedId: Id,
  rowId: Id,
  label: z.string().trim().min(1).max(200),
  option: z.string().max(120).optional(),
  photoAssetId: AssetId.optional(),
})
export type ChatProductChip = z.infer<typeof ChatProductChip>

/** Context attached to a chat message (selection, @ mentions, painted refine marks, picked product, uploads). */
export const ChatContextItem = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('take'),
    id: Id,
    label: z.string().trim().min(1).max(160),
    assetId: AssetId.optional(),
    width: z.number().int().positive().optional(),
    height: z.number().int().positive().optional(),
    sectionId: Id.optional(),
  }),
  z.object({
    kind: z.literal('section'),
    id: Id,
    label: z.string().trim().min(1).max(160),
  }),
  z.object({
    kind: z.literal('note'),
    id: Id,
    label: z.string().trim().min(1).max(160),
    text: z.string().max(4000).optional(),
  }),
  z.object({
    kind: z.literal('asset'),
    assetId: AssetId,
    label: z.string().trim().min(1).max(160),
  }),
  z.object({
    kind: z.literal('marks'),
    takeId: Id,
    marksAssetId: AssetId,
    label: z.string().trim().min(1).max(160),
  }),
  ChatProductChip,
])
export type ChatContextItem = z.infer<typeof ChatContextItem>

/** One structured ad idea angle (strict schema compatible with LLM JSON outputs). */
export const IdeaAngle = z.object({
  id: z.string(),
  title: z.string(),
  audience: z.string(),
  pain: z.string(),
  hook: z.string(),
  offer: z.string(),
})
export type IdeaAngle = z.infer<typeof IdeaAngle>

/** Strict JSON answer returned by the `ideas` AI function (~6 distinct ad angles). */
export const IdeasAnswer = z.object({
  angles: z.array(IdeaAngle).min(4).max(8),
  note: z.string(),
})
export type IdeasAnswer = z.infer<typeof IdeasAnswer>

/** One suggested follow-up chip in chat, restricted to the live tool list. */
export const ChatNextStep = z.object({
  label: z.string(),
  tool: ChatTool,
  prompt: z.string(),
})
export type ChatNextStep = z.infer<typeof ChatNextStep>

/** A size chosen by the router for an `other_sizes` call. */
export const ChatRouterSize = z.object({
  width: z.number().int(),
  height: z.number().int(),
  label: z.string(),
})
export type ChatRouterSize = z.infer<typeof ChatRouterSize>

/**
 * The strict JSON answer the `chat-router` AI function returns. Every property is required (no optional/default)
 * so OpenAI strict structured outputs accept it cleanly; unused fields are empty strings or empty arrays.
 */
export const ChatRouterAnswer = z.object({
  tool: ChatTool,
  reply: z.string(),
  brief: z.string(),
  targetTakeId: z.string(),
  sizes: z.array(ChatRouterSize),
  clarificationOptions: z.array(z.string()),
  nextSteps: z.array(ChatNextStep),
})
export type ChatRouterAnswer = z.infer<typeof ChatRouterAnswer>

/** Reference to a Board AI job started from or logged in chat. */
export const BoardChatJobRef = z.object({
  jobId: Id,
  kind: z.enum(['round', 'more-like-this', 'resize', 'refine']),
  sectionId: Id.optional(),
  takeId: Id.optional(),
  takeIds: z.array(Id).max(20).optional(),
  title: z.string().max(200),
})
export type BoardChatJobRef = z.infer<typeof BoardChatJobRef>

/** Extra metadata on an action log or assistant message. */
export const BoardChatMessageMeta = z.object({
  takeId: Id.optional(),
  sectionId: Id.optional(),
  noteId: Id.optional(),
  designId: Id.optional(),
  ideaTitle: z.string().max(200).optional(),
})
export type BoardChatMessageMeta = z.infer<typeof BoardChatMessageMeta>

/** The most choices a chat message offers to answer it with, and the most characters of each. */
export const MAX_CLARIFICATION_OPTIONS = 12
export const CLARIFICATION_OPTION_MAX = 200

/** Structured payload stored on a `board_chat_messages` row. */
export const BoardChatMessagePayload = z.object({
  context: z.array(ChatContextItem).max(20).optional(),
  readSources: z.array(z.string().max(200)).max(20).optional(),
  tool: ChatTool.optional(),
  job: BoardChatJobRef.optional(),
  ideas: z.array(IdeaAngle).max(12).optional(),
  /** The feed product a message's ideas were written for; takes made from one of those ideas use it too. */
  product: PickedFeedProduct.optional(),
  clarificationOptions: z.array(z.string().max(CLARIFICATION_OPTION_MAX)).max(MAX_CLARIFICATION_OPTIONS).optional(),
  /** Non-blocking F7 hint suggesting the user pick a real photo from the brand's Products feed. */
  suggestPickProduct: z.boolean().optional(),
  nextSteps: z.array(ChatNextStep).max(6).optional(),
  logAction: ChatLogAction.optional(),
  meta: BoardChatMessageMeta.optional(),
})
export type BoardChatMessagePayload = z.infer<typeof BoardChatMessagePayload>

/** One board chat summary in the history list. */
export const BoardChatSummary = z.object({
  id: Id,
  boardId: Id,
  title: z.string(),
  messageCount: z.number().int().nonnegative(),
  createdBy: Id.nullable(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
})
export type BoardChatSummary = z.infer<typeof BoardChatSummary>

/** One persisted message in a board chat. */
export const BoardChatMessageView = z.object({
  id: Id,
  chatId: Id,
  role: BoardChatRole,
  authorId: Id.nullable(),
  authorName: z.string().nullable(),
  text: z.string(),
  payload: BoardChatMessagePayload,
  createdAt: z.iso.datetime(),
})
export type BoardChatMessageView = z.infer<typeof BoardChatMessageView>

/** A board chat with all of its messages in chronological order. */
export const BoardChatDetail = z.object({
  chat: BoardChatSummary,
  messages: z.array(BoardChatMessageView),
})
export type BoardChatDetail = z.infer<typeof BoardChatDetail>

/** Response to `GET .../boards/:boardId/chats`: chat history plus the active (most recent) chat's messages. */
export const BoardChatListResponse = z.object({
  chats: z.array(BoardChatSummary),
  activeChat: BoardChatDetail.nullable(),
})
export type BoardChatListResponse = z.infer<typeof BoardChatListResponse>

/** Body for `POST .../boards/:boardId/chats`. */
export const CreateBoardChat = z.object({
  title: z.string().trim().min(1).max(120).optional(),
})
export type CreateBoardChat = z.infer<typeof CreateBoardChat>

/** Deterministic button action that skips the LLM router (e.g. clicking "Make 4" on an Idea card). */
export const BoardChatDirectAction = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('make_takes'),
    words: z.string().trim().min(1).max(4000),
    idea: z.string().trim().min(1).max(2000).optional(),
    ideaTitle: z.string().trim().min(1).max(200).optional(),
    angle: IdeaAngle.optional(),
  }),
  z.object({
    kind: z.literal('write_ideas'),
    words: z.string().trim().max(4000).optional(),
  }),
  z.object({
    kind: z.literal('other_sizes'),
    takeId: Id,
    sizes: z.array(AiSize).min(1).max(8),
  }),
])
export type BoardChatDirectAction = z.infer<typeof BoardChatDirectAction>

/** Body for `POST .../boards/:boardId/chats/:chatId/messages`. */
export const SendBoardChatMessage = z.object({
  text: z.string().trim().min(1).max(4000),
  size: AiSize.optional(),
  kit: KitPicks.optional(),
  context: z.array(ChatContextItem).max(20).optional(),
  pictures: z.array(AssetId).max(MAX_REFERENCES).optional(),
  product: PickedFeedProduct.optional(),
  pageId: Id.optional(),
  directAction: BoardChatDirectAction.optional(),
})
export type SendBoardChatMessage = z.infer<typeof SendBoardChatMessage>

/** Response to `POST .../boards/:boardId/chats/:chatId/messages`. */
export const SendBoardChatMessageResponse = z.object({
  chat: BoardChatSummary,
  userMessage: BoardChatMessageView,
  assistantMessage: BoardChatMessageView,
})
export type SendBoardChatMessageResponse = z.infer<typeof SendBoardChatMessageResponse>

/** Body for `POST .../boards/:boardId/chats/:chatId/logs`. */
export const LogBoardChatAction = z.object({
  action: ChatLogAction,
  text: z.string().trim().min(1).max(400),
  job: BoardChatJobRef.optional(),
  meta: BoardChatMessageMeta.optional(),
})
export type LogBoardChatAction = z.infer<typeof LogBoardChatAction>

/** Body for `POST .../boards/:boardId/chats/seed-home`: seeds a board's chat when a round starts from Home. */
export const SeedBoardChatFromHome = z.object({
  words: z.string().trim().min(1).max(4000),
  jobId: Id,
  sectionId: Id,
  takeIds: z.array(Id).min(1).max(12),
  pictureAssetIds: z.array(AssetId).max(MAX_REFERENCES).optional(),
  /** The feed product the round was started with, shown on the brief's message in the chat. */
  product: ChatProductChip.optional(),
})
export type SeedBoardChatFromHome = z.infer<typeof SeedBoardChatFromHome>
