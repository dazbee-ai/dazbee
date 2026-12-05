// Wire messages, changes, presence, previews, limits, and journal shapes for real-time Board
// multiplayer sync (ADR-0026). Mirrors `sync.ts` so Boards share the same protocol, presence,
// drag previews, role enforcement, catch-up log, and fenced Postgres journaling as Designs.
import { z } from 'zod'

import { type BoardContent, BoardPageId } from './board.ts'
import { isRecord } from './json.ts'
import { Id } from './primitives.ts'
import {
  type Access,
  ChangeSetKind,
  Member,
  PRESENCE_NOTE,
  PRESENCE_SELECTION,
  type Processed,
  type RejectReason,
  Resume,
  SavedTab,
  SYNC_LIMITS,
} from './sync.ts'

/** The query parameter of the sync URL that names the Board the tab opens. */
export const BOARD_PARAM = 'board'

/** Record count and byte limits of one synced Board. */
export const BOARD_SYNC_LIMITS = {
  pages: 100,
  takes: 2_000,
  refs: 2_000,
  notes: 2_000,
  sections: 500,
  connectors: 5_000,
  comments: 5_000,
  bytes: SYNC_LIMITS.designBytes,
  changeSetChanges: 10_000,
  messageBytes: SYNC_LIMITS.messageBytes,
  warnAt: SYNC_LIMITS.warnAt,
  logChangeSets: SYNC_LIMITS.logChangeSets,
  logBytes: SYNC_LIMITS.logBytes,
  catchUpWork: SYNC_LIMITS.catchUpWork,
  previewBytes: SYNC_LIMITS.previewBytes,
  previewsPerSecond: SYNC_LIMITS.previewsPerSecond,
  presenceBytes: SYNC_LIMITS.presenceBytes,
  presencePerSecond: SYNC_LIMITS.presencePerSecond,
  tabIds: SYNC_LIMITS.tabIds,
  rejectedIds: SYNC_LIMITS.rejectedIds,
  tabIdleMs: SYNC_LIMITS.tabIdleMs,
  foldEntries: SYNC_LIMITS.foldEntries,
  foldBytes: SYNC_LIMITS.foldBytes,
} as const

/** The seven record parts of a Board: flat maps on `BoardContent`. */
export const BoardPart = z.enum(['page', 'take', 'ref', 'note', 'section', 'connector', 'comment'])
export type BoardPart = z.infer<typeof BoardPart>

/** A record's id on the wire. */
const BoardRecordId = z.string().min(1).max(256)

/** One synced field of a Board record, replaced whole. */
export const BoardTarget = z.strictObject({
  part: BoardPart,
  id: BoardRecordId,
  key: z.string().min(1),
})
export type BoardTarget = z.infer<typeof BoardTarget>

/** One Board change: create a record whole, set/unset a field, or delete a record. */
export const BoardChange = z.discriminatedUnion('op', [
  z.strictObject({
    op: z.literal('create'),
    part: BoardPart,
    id: BoardRecordId,
    record: z.custom<Record<string, unknown>>(isRecord, 'a record is an object'),
  }),
  z.strictObject({ op: z.literal('set'), value: BoardTarget, to: z.unknown().optional() }),
  z.strictObject({ op: z.literal('delete'), part: BoardPart, id: BoardRecordId }),
])
export type BoardChange = z.infer<typeof BoardChange>

/** A live drag preview change on a Board, sent unchecked at up to 30fps. */
export const BoardPreviewChange = z.union([
  z.tuple([z.literal('s'), BoardPart, BoardRecordId, z.string(), z.unknown()]),
  z.tuple([z.literal('u'), BoardPart, BoardRecordId, z.string()]),
  z.tuple([z.literal('c'), BoardPart, BoardRecordId, z.record(z.string(), z.unknown())]),
  z.tuple([z.literal('d'), BoardPart, BoardRecordId]),
])
export type BoardPreviewChange = z.infer<typeof BoardPreviewChange>

/** A tab's live pointer, selected item ids, active Board page, and optional agent note on a Board. */
export const BoardPresence = z.strictObject({
  pointer: z.tuple([z.number(), z.number()]).nullable(),
  selection: Id.array().max(PRESENCE_SELECTION),
  pageId: BoardPageId.optional(),
  note: z.string().max(PRESENCE_NOTE).optional(),
})
export type BoardPresence = z.infer<typeof BoardPresence>

/** Messages a Board tab sends to the sync server. */
export const BoardTabMessage = z.discriminatedUnion('type', [
  z.strictObject({
    type: z.literal('hello'),
    protocol: z.number().int(),
    token: z.string().min(1),
    resume: Resume.optional(),
    waiting: z.number().int().min(0),
  }),
  z.strictObject({
    type: z.literal('changes'),
    id: z.number().int().min(1),
    base: z.number().int().min(0),
    kind: ChangeSetKind,
    changes: BoardChange.array().max(BOARD_SYNC_LIMITS.changeSetChanges),
  }),
  z.strictObject({
    type: z.literal('preview'),
    after: z.number().int().min(0),
    changes: BoardPreviewChange.array(),
  }),
  z.strictObject({ type: z.literal('presence'), ...BoardPresence.shape }),
  z.strictObject({ type: z.literal('token'), token: z.string().min(1) }),
  z.strictObject({ type: z.literal('ping') }),
])
export type BoardTabMessage = z.infer<typeof BoardTabMessage>

/** A Board change set accepted and ordered by the sync server. */
export const BoardAccepted = z.strictObject({
  seq: z.number().int().min(1),
  /** Tab id that sent it; 0 for server-initiated writes (AI arrivals, snapshots, Make editable). */
  author: z.number().int().min(0),
  changeSetId: z.number().int().min(0),
  changes: BoardChange.array(),
})
export type BoardAccepted = z.infer<typeof BoardAccepted>

/** A Board's record counts and JSON size against its limits. */
export interface BoardSize {
  pages: number
  takes: number
  refs: number
  notes: number
  sections: number
  connectors: number
  comments: number
  bytes: number
}

/** What a joining Board tab missed: delta change sets since its `seq`, or the whole Board. */
export type BoardCatchUp = { changeSets: BoardAccepted[] } | { board: BoardContent }

/** Messages the sync server sends to a Board tab. */
export type BoardServerMessage =
  | {
      type: 'welcome'
      syncId: string
      tabId: number
      seq: number
      secret: string
      access: Access
      size: BoardSize
      tabs: Record<number, string>
      processed: Processed
      catchUp: BoardCatchUp
      presence: true
      presenceNote: true
      presencePage: true
    }
  | ({ type: 'accepted'; size: BoardSize } & BoardAccepted)
  | { type: 'reject'; changeSetId: number; reason: RejectReason }
  | { type: 'preview'; tabId: number; after: number; changes: BoardPreviewChange[] }
  | { type: 'presence'; tabId: number; person: number; colour: number; agent?: true; presence: BoardPresence }
  | { type: 'joined'; tabId: number; name: string }
  | { type: 'left'; tabId: number }
  | { type: 'token' }
  | { type: 'access'; access: Access }
  | { type: 'notice'; kind: 'nearLimit'; size: BoardSize }
  | { type: 'pong' }

/** A Board's raw records as stored in `board_saves`. */
export const BoardRecords = z.strictObject({
  pages: z.record(z.string(), z.unknown()).optional().default({}),
  sections: z.record(z.string(), z.unknown()),
  takes: z.record(z.string(), z.unknown()),
  refs: z.record(z.string(), z.unknown()),
  notes: z.record(z.string(), z.unknown()),
  connectors: z.record(z.string(), z.unknown()),
  comments: z.record(z.string(), z.unknown()),
})
export type BoardRecords = z.infer<typeof BoardRecords>

/** A Board's folded state in `board_saves`. */
export const BoardSaved = z.strictObject({
  syncId: z.string().min(1),
  entry: z.number().int().min(0),
  seq: z.number().int().min(0),
  state: BoardRecords,
  tabs: z.record(z.string(), SavedTab),
  nextTabId: z.number().int().min(1),
})
export type BoardSaved = z.infer<typeof BoardSaved>

/** One Board journal entry stored in `board_journal`. */
export const BoardEntry = z.discriminatedUnion('kind', [
  z.strictObject({
    entry: z.number().int().min(1),
    kind: z.literal('issued'),
    tabId: z.number().int().min(1),
    member: Member,
    secretHash: z.string().min(1),
    at: z.number(),
    dropped: z.number().int().min(1).array(),
  }),
  z.strictObject({
    entry: z.number().int().min(1),
    kind: z.literal('accepted'),
    member: Member,
    changeSet: BoardAccepted,
    bytes: z.number().int().min(0),
  }),
  z.strictObject({
    entry: z.number().int().min(1),
    kind: z.literal('rejected'),
    tabId: z.number().int().min(1),
    changeSetId: z.number().int().min(1),
  }),
])
export type BoardEntry = z.infer<typeof BoardEntry>
