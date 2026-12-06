// A Board's document and API contracts (ADR-0026): flat Takes, uploaded reference pictures,
// sticky notes, Sections, Connectors and comments on an infinite moodboard, kept separate from
// editable Designs.
import { z } from 'zod'

import { DesignSummary, RecordId } from './api.ts'
import { AssetId, byCodeUnits, FractionalIndex, Id } from './primitives.ts'
import { MAX_SECTION_TITLE } from './sections.ts'
import { Member } from './sync.ts'

export const BoardId = RecordId
export type BoardId = z.infer<typeof BoardId>
export const BoardPageId = Id
export type BoardPageId = z.infer<typeof BoardPageId>
export const TakeId = Id
export type TakeId = z.infer<typeof TakeId>
export const BoardRefId = Id
export type BoardRefId = z.infer<typeof BoardRefId>
export const BoardNoteId = Id
export type BoardNoteId = z.infer<typeof BoardNoteId>
export const BoardSectionId = Id
export type BoardSectionId = z.infer<typeof BoardSectionId>
export const BoardConnectorId = Id
export type BoardConnectorId = z.infer<typeof BoardConnectorId>
export const BoardCommentId = Id
export type BoardCommentId = z.infer<typeof BoardCommentId>

/** The default page id seeded on every newly created Board. */
export const DEFAULT_BOARD_PAGE_ID: BoardPageId = 'p1'

/** One page of a Board: its name and fractional order among the Board's pages. */
export const BoardPage = z.object({
  name: z
    .string()
    .min(1)
    .max(120)
    .refine((name) => name === name.trim(), 'a page name has no space at either end'),
  order: FractionalIndex,
})
export type BoardPage = z.infer<typeof BoardPage>

/** The states a Take's generation passes through on the Board. */
export const TAKE_STATES = ['waiting', 'running', 'ready', 'failed'] as const
export const TakeState = z.enum(TAKE_STATES)
export type TakeState = z.infer<typeof TakeState>

/** One refine version kept on a Take so a person can flip through Variations. */
export const TakeVersion = z.object({
  assetId: AssetId,
  message: z.string().max(4000).optional(),
  createdAt: z.iso.datetime(),
})
export type TakeVersion = z.infer<typeof TakeVersion>

/** One flat AI-generated image placed on the Board. */
export const BoardTake = z.object({
  name: z.string().max(120),
  x: z.number(),
  y: z.number(),
  width: z.number().int().positive().max(8192),
  height: z.number().int().positive().max(8192),
  order: FractionalIndex,
  /** The Board page holding this Take; omitted on legacy Boards, where it defaults to the first page. */
  pageId: BoardPageId.optional(),
  sectionId: BoardSectionId.optional(),
  state: TakeState.default('ready'),
  /** Current picture's asset id; omitted while waiting or failed. */
  assetId: AssetId.optional(),
  /** Refine versions shown in the Variations popover, oldest first. */
  versions: z.array(TakeVersion).max(40).default([]),
  prompt: z.string().max(4000).optional(),
  starred: z.literal(true).optional(),
  /** Set once Make editable has promoted this Take into a real Design. */
  designId: RecordId.optional(),
  /** The Design this Take is a snapshot of, when Snapshot to board put it here. */
  snapshotOf: RecordId.optional(),
  /** When the snapshot this Take shows was taken. */
  snapshotAt: z.iso.datetime().optional(),
})
export type BoardTake = z.infer<typeof BoardTake>

/** One uploaded or pasted reference picture on the Board. */
export const BoardRef = z.object({
  name: z.string().max(120),
  x: z.number(),
  y: z.number(),
  width: z.number().int().positive().max(8192),
  height: z.number().int().positive().max(8192),
  order: FractionalIndex,
  assetId: AssetId,
  pageId: BoardPageId.optional(),
  sectionId: BoardSectionId.optional(),
})
export type BoardRef = z.infer<typeof BoardRef>

/** One sticky note on the Board. */
export const BoardNote = z.object({
  x: z.number(),
  y: z.number(),
  width: z.number().positive().max(2048),
  height: z.number().positive().max(2048),
  order: FractionalIndex,
  text: z.string().max(4000),
  author: z.string().max(120).optional(),
  pageId: BoardPageId.optional(),
  sectionId: BoardSectionId.optional(),
})
export type BoardNote = z.infer<typeof BoardNote>

/** One titled direction or prompt cluster on the Board. */
export const BoardSection = z.object({
  title: z
    .string()
    .min(1)
    .max(MAX_SECTION_TITLE)
    .refine((title) => title === title.trim(), 'a section title has no space at either end'),
  order: FractionalIndex,
  pageId: BoardPageId.optional(),
})
export type BoardSection = z.infer<typeof BoardSection>

/** A curve joining two Takes, Refs or Sections on the Board. */
export const BoardConnector = z.object({
  from: Id,
  to: Id,
  order: FractionalIndex,
  pageId: BoardPageId.optional(),
})
export type BoardConnector = z.infer<typeof BoardConnector>

/** A pinned comment or threaded reply on the Board. */
export const BoardComment = z.object({
  x: z.number(),
  y: z.number(),
  pageId: BoardPageId.optional(),
  /** Parent comment id when this comment is a reply in a thread. */
  parentId: BoardCommentId.optional(),
  targetId: Id.optional(),
  author: z.string().max(120),
  text: z.string().min(1).max(4000),
  resolved: z.literal(true).optional(),
  createdAt: z.iso.datetime(),
})
export type BoardComment = z.infer<typeof BoardComment>

/** Everything a Board stores: pages, flat exploration items, sections, connectors and comments. */
export const BoardContent = z.object({
  pages: z.record(BoardPageId, BoardPage).optional().default({}),
  sections: z.record(BoardSectionId, BoardSection).default({}),
  takes: z.record(TakeId, BoardTake).default({}),
  refs: z.record(BoardRefId, BoardRef).default({}),
  notes: z.record(BoardNoteId, BoardNote).default({}),
  connectors: z.record(BoardConnectorId, BoardConnector).default({}),
  comments: z.record(BoardCommentId, BoardComment).default({}),
})
export type BoardContent = z.infer<typeof BoardContent>

/** A Board as Home, Projects and the Board header list it. */
export const BoardSummary = z.object({
  id: BoardId,
  brandId: RecordId,
  /** The Project this Board belongs to, or null for a loose Draft Board. */
  projectId: RecordId.nullable(),
  name: z.string(),
  takeCount: z.number().int().nonnegative(),
  sectionCount: z.number().int().nonnegative(),
  /** Up to 4 picture asset ids for the 2×2 Board collage thumbnail on Home and Project Hub. */
  previewAssetIds: z.array(AssetId).max(4),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
})
export type BoardSummary = z.infer<typeof BoardSummary>

/** One opened Board with its summary, full content, and optional member identity for sync tabs. */
export const OpenedBoard = BoardSummary.extend({
  content: BoardContent,
  member: Member.optional(),
})
export type OpenedBoard = z.infer<typeof OpenedBoard>

export const CreateBoard = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  /** Omit or pass null to create a loose Draft Board. */
  projectId: RecordId.nullable().optional(),
  content: BoardContent.optional(),
})
export type CreateBoard = z.infer<typeof CreateBoard>

export const UpdateBoard = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
    /** Move a Draft Board into a Project, or detach it to Drafts with null. */
    projectId: RecordId.nullable().optional(),
    content: BoardContent.optional(),
    /** Optional optimistic concurrency guard: returns 409 if the Board changed since this timestamp. */
    expectedUpdatedAt: z.iso.datetime().optional(),
  })
  .refine(
    (value) => value.name !== undefined || value.projectId !== undefined || value.content !== undefined,
    'provide at least one field to update',
  )
export type UpdateBoard = z.infer<typeof UpdateBoard>

/** Promotes one Take (or a size batch of Takes) on a Board into a new editable Design. */
export const BoardMakeEditable = z.object({
  takeIds: z.array(TakeId).min(1).max(20),
  name: z.string().trim().min(1).max(120).optional(),
})
export type BoardMakeEditable = z.infer<typeof BoardMakeEditable>

/**
 * Drops a static snapshot of an Editor frame onto a Board as a new Take. With `update`, the picture
 * replaces the one on the Take this design last put on the Board, in its place and section, and the
 * Take keeps the picture it had among its versions; with no such Take it lands as a new one.
 */
export const BoardSnapshotFromDesign = z.object({
  designId: RecordId,
  /** The frame to snapshot; the design's cover frame when left out. */
  frameId: Id.optional(),
  name: z.string().trim().min(1).max(120).optional(),
  pageId: BoardPageId.optional(),
  sectionId: BoardSectionId.optional(),
  sectionTitle: z.string().trim().min(1).max(MAX_SECTION_TITLE).optional(),
  update: z.literal(true).optional(),
})
export type BoardSnapshotFromDesign = z.infer<typeof BoardSnapshotFromDesign>

/** The result of Make editable on a Board: the new Design and the updated Board. */
export const MakeEditableResult = z.object({
  design: DesignSummary,
  board: OpenedBoard,
})
export type MakeEditableResult = z.infer<typeof MakeEditableResult>

/** One item in a brand's Recents list: either an editable Design or a Board. */
export const RecentItem = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('design'), item: DesignSummary }),
  z.object({ kind: z.literal('board'), item: BoardSummary }),
])
export type RecentItem = z.infer<typeof RecentItem>

/** An empty Board document seeded with Page 1. */
export function blankBoardContent(): BoardContent {
  return {
    pages: { [DEFAULT_BOARD_PAGE_ID]: { name: 'Page 1', order: 'a0' } },
    sections: {},
    takes: {},
    refs: {},
    notes: {},
    connectors: {},
    comments: {},
  }
}

/**
 * The Board's pages in fractional-index order (tie-broken by id). For legacy Boards with an empty
 * `pages` map, returns a synthetic Page 1 entry so callers always have at least one page.
 */
export function orderedBoardPages(content: Pick<BoardContent, 'pages'>): { id: BoardPageId; page: BoardPage }[] {
  const entries = Object.entries(content.pages ?? {})
  if (entries.length === 0) return [{ id: DEFAULT_BOARD_PAGE_ID, page: { name: 'Page 1', order: 'a0' } }]
  return entries
    .sort(([idA, a], [idB, b]) => byCodeUnits(a.order, b.order) || byCodeUnits(idA, idB))
    .map(([id, page]) => ({ id, page }))
}

/** The first ordered page id of `content`, or `DEFAULT_BOARD_PAGE_ID` when `pages` is empty. */
export function defaultBoardPageId(content: Pick<BoardContent, 'pages'>): BoardPageId {
  return orderedBoardPages(content)[0]?.id ?? DEFAULT_BOARD_PAGE_ID
}

/** Validates untrusted JSON as a BoardContent record. */
export function parseBoardContent(
  input: unknown,
): { success: true; content: BoardContent } | { success: false; errors: string[] } {
  const result = BoardContent.safeParse(input)
  if (result.success) return { success: true, content: result.data }
  return {
    success: false,
    errors: result.error.issues.map((issue) => `${issue.path.join('.') || '(board)'}: ${issue.message}`),
  }
}

/** Counts Takes, Sections and picks up to 4 picture asset ids for a Board's 2×2 collage preview. */
export function summarizeBoardContent(content: BoardContent): {
  takeCount: number
  sectionCount: number
  previewAssetIds: string[]
} {
  const takes = Object.values(content.takes)
  const previewAssetIds: string[] = []
  for (const take of takes) {
    if (take.assetId && previewAssetIds.length < 4) previewAssetIds.push(take.assetId)
  }
  if (previewAssetIds.length < 4) {
    for (const ref of Object.values(content.refs)) {
      if (previewAssetIds.length < 4) previewAssetIds.push(ref.assetId)
    }
  }
  return {
    takeCount: takes.length,
    sectionCount: Object.keys(content.sections).length,
    previewAssetIds,
  }
}
