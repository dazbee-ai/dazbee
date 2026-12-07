// A Board's document and API contracts (ADR-0026): pictures (a Take is one with an AI part),
// sticky notes, section boxes, connectors and comments on an infinite Board, kept separate from
// editable Designs.
import { z } from 'zod'

import { DesignSummary, MAX_URL_LENGTH, RecordId } from './api.ts'
import { AssetId, byCodeUnits, FractionalIndex, Id } from './primitives.ts'
import { Member } from './sync.ts'

export const BoardId = RecordId
export type BoardId = z.infer<typeof BoardId>
export const BoardPageId = Id
export type BoardPageId = z.infer<typeof BoardPageId>
export const BoardPictureId = Id
export type BoardPictureId = z.infer<typeof BoardPictureId>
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

/** The longest section title, as a frame's name. */
export const MAX_SECTION_TITLE = 120

/**
 * A section title as stored: trimmed, and when longer than `MAX_SECTION_TITLE` cut at the last
 * word that fits and ended with "…", so a long name never stops mid-word.
 */
export function sectionTitle(typed: string): string {
  const title = typed.trim()
  if (title.length <= MAX_SECTION_TITLE) return title
  const room = title.slice(0, MAX_SECTION_TITLE - 1)
  const lastSpace = room.lastIndexOf(' ')
  const cut = lastSpace > MAX_SECTION_TITLE / 2 ? room.slice(0, lastSpace) : room
  return `${cut.trimEnd()}…`
}

/** The Board's fixed colours, which sticky notes and sections are drawn in (sections faintly). */
export const BOARD_COLOURS = ['yellow', 'pink', 'green', 'blue', 'purple', 'grey'] as const
export const BoardColour = z.enum(BOARD_COLOURS)
export type BoardColour = z.infer<typeof BoardColour>

/** Set on an item a person locked, so it isn't moved or resized by accident. */
const Locked = z.literal(true).optional()

/** One page of a Board: its name and fractional order among the Board's pages. */
export const BoardPage = z.strictObject({
  name: z
    .string()
    .min(1)
    .max(120)
    .refine((name) => name === name.trim(), 'a page name has no space at either end'),
  order: FractionalIndex,
})
export type BoardPage = z.infer<typeof BoardPage>

/** The states an AI picture's generation passes through on the Board. */
export const TAKE_STATES = ['waiting', 'running', 'ready', 'failed'] as const
export const TakeState = z.enum(TAKE_STATES)
export type TakeState = z.infer<typeof TakeState>

/** One refine version kept on an AI picture so a person can flip through Variations. */
export const TakeVersion = z.object({
  assetId: AssetId,
  message: z.string().max(4000).optional(),
  createdAt: z.iso.datetime(),
})
export type TakeVersion = z.infer<typeof TakeVersion>

/**
 * A picture's AI part, which makes it a Take: what the AI flow, Make editable and Snapshot write.
 * Only the server writes it, so a tab's change to a picture never replaces it.
 */
export const PictureAi = z.object({
  state: TakeState.default('ready'),
  /** Refine versions shown in the Variations popover, oldest first. */
  versions: z.array(TakeVersion).max(40).default([]),
  prompt: z.string().max(4000).optional(),
  /** Set once Make editable has promoted this picture into a real Design. */
  designId: RecordId.optional(),
  /** The Design this picture is a snapshot of, when Snapshot to board put it here. */
  snapshotOf: RecordId.optional(),
  /** When the snapshot this picture shows was taken. */
  snapshotAt: z.iso.datetime().optional(),
})
export type PictureAi = z.infer<typeof PictureAi>

/** One picture on the Board: uploaded, pasted, or made by AI, which gives it an AI part. */
export const BoardPicture = z
  .strictObject({
    name: z.string().max(120),
    x: z.number(),
    y: z.number(),
    width: z.number().int().positive().max(8192),
    height: z.number().int().positive().max(8192),
    /** Clockwise rotation about its centre, in degrees; omitted when upright. */
    rotation: z.number().finite().optional(),
    order: FractionalIndex,
    /** The Board page holding this picture; left out, the first page. */
    pageId: BoardPageId.optional(),
    sectionId: BoardSectionId.optional(),
    /** The picture shown; an AI picture has none while it waits or after it failed. */
    assetId: AssetId.optional(),
    /** A tab writes it, so it sits beside the AI part, never in it. */
    starred: z.literal(true).optional(),
    locked: Locked,
    ai: PictureAi.optional(),
  })
  .refine((picture) => picture.assetId !== undefined || picture.ai !== undefined, {
    message: 'a picture without an AI part shows an asset',
    path: ['assetId'],
  })
export type BoardPicture = z.infer<typeof BoardPicture>

/** A sticky note's text sizes, each a step of its words' size. */
export const NOTE_SIZES = ['small', 'medium', 'large'] as const
export const NoteSize = z.enum(NOTE_SIZES)
export type NoteSize = z.infer<typeof NoteSize>

/** The font styles a sticky note's words can take, each a family from the font catalog. */
export const FONT_STYLES = ['simple', 'bookish', 'technical', 'scribbled'] as const
export const FontStyle = z.enum(FONT_STYLES)
export type FontStyle = z.infer<typeof FontStyle>

/** A text item's styles, each a size of its words. */
export const TEXT_STYLES = ['heading', 'subheading', 'body'] as const
export const TextStyleName = z.enum(TEXT_STYLES)
export type TextStyleName = z.infer<typeof TextStyleName>

/** The longest link card title and site name kept. */
export const MAX_LINK_TITLE = 300
export const MAX_LINK_SITE = 120

/**
 * One sticky note on the Board; with `kind: 'text'` one text item: words with no background in a
 * text style and colour of their own; with `kind: 'swatch'` one colour swatch: a square of the colour
 * in `ink`, named by its text, with its hex code under it; with `kind: 'link'` one link card: a web
 * page's picture, title (its text) and site name, opening the page at `url`. A note's, text item's or
 * link card's height always fits its words: a tab writes it with any change to its words, width, size,
 * style or marks; a swatch is as tall as it is wide. Its marks (bold, italic, strike, list, alignment)
 * are the whole item's.
 */
export const BoardNote = z.strictObject({
  x: z.number(),
  y: z.number(),
  width: z.number().positive().max(2048),
  height: z.number().positive().max(2048),
  /** Clockwise rotation about its centre, in degrees; omitted when upright. */
  rotation: z.number().finite().optional(),
  /** A text item's world-units-per-screen-pixel font scale, decoupled from its wrapping width. */
  scale: z.number().positive().max(20).optional(),
  order: FractionalIndex,
  text: z.string().max(4000),
  author: z.string().max(120).optional(),
  /** Set when the author's name is hidden on the note. */
  authorHidden: z.literal(true).optional(),
  /** Its colour; the default note colour when left out. */
  colour: BoardColour.optional(),
  /** Left out, medium. */
  size: NoteSize.optional(),
  /** Left out, simple. */
  fontStyle: FontStyle.optional(),
  /** Set on a text item, a colour swatch or a link card; a sticky note leaves it out. */
  kind: z.enum(['text', 'swatch', 'link']).optional(),
  /** A text item's style; left out, body. */
  textStyle: TextStyleName.optional(),
  /** A text item's words' colour or a swatch's colour, `#RRGGBB`; left out, the theme's text colour. */
  ink: z
    .string()
    .regex(/^#[0-9A-F]{6}$/)
    .optional(),
  bold: z.literal(true).optional(),
  italic: z.literal(true).optional(),
  strike: z.literal(true).optional(),
  /** Every paragraph with words gets a bullet. */
  list: z.literal(true).optional(),
  /** Left out, the start. */
  align: z.enum(['center', 'end']).optional(),
  /** A link card's page, an https or http link. */
  url: z
    .string()
    .max(MAX_URL_LENGTH)
    .regex(/^https?:\/\//i)
    .optional(),
  /** A link card's site name. */
  site: z.string().max(MAX_LINK_SITE).optional(),
  /** A link card's page picture, saved as a brand asset the brand library leaves out. */
  assetId: AssetId.optional(),
  pageId: BoardPageId.optional(),
  sectionId: BoardSectionId.optional(),
  locked: Locked,
})
export type BoardNote = z.infer<typeof BoardNote>

/**
 * One titled box on the Board, in world units. A picture or note belongs to it by naming it
 * (`sectionId`), which a drop sets when the item's centre lands inside; sections never hold sections.
 */
export const BoardSection = z.strictObject({
  title: z
    .string()
    .min(1)
    .max(MAX_SECTION_TITLE)
    .refine((title) => title === title.trim(), 'a section title has no space at either end'),
  x: z.number(),
  y: z.number(),
  width: z.number().positive().max(10_000_000),
  height: z.number().positive().max(10_000_000),
  /** Drawn faintly in this colour; in the plain surface colour when left out. */
  colour: BoardColour.optional(),
  order: FractionalIndex,
  pageId: BoardPageId.optional(),
  locked: Locked,
})
export type BoardSection = z.infer<typeof BoardSection>

/** The longest connector label kept. */
export const MAX_CONNECTOR_LABEL = 80

/**
 * A curve joining two pictures, notes or sections on the Board, in its colour, with an arrowhead at
 * either end or both, and a label at its middle.
 */
export const BoardConnector = z.strictObject({
  from: Id,
  to: Id,
  /** Left out, the theme's connector colour. */
  colour: BoardColour.optional(),
  /** An arrowhead at the start; left out, none. */
  startArrow: z.boolean().optional(),
  /** An arrowhead at the end; left out, one. */
  endArrow: z.boolean().optional(),
  /** Words at its middle; left out, none. */
  label: z.string().max(MAX_CONNECTOR_LABEL).optional(),
  order: FractionalIndex,
  pageId: BoardPageId.optional(),
  locked: Locked,
})
export type BoardConnector = z.infer<typeof BoardConnector>

/**
 * A pinned comment or threaded reply on the Board. Pinned on an item (`targetId`), its place is
 * measured from the item's top-left corner, so the pin moves with the item; on empty space, it is a
 * place on the board.
 */
export const BoardComment = z.strictObject({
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

/** Everything a Board stores: pages, pictures, notes, sections, connectors and comments. */
export const BoardContent = z.object({
  pages: z.record(BoardPageId, BoardPage).optional().default({}),
  sections: z.record(BoardSectionId, BoardSection).default({}),
  pictures: z.record(BoardPictureId, BoardPicture).default({}),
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
  pictureCount: z.number().int().nonnegative(),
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
  takeIds: z.array(BoardPictureId).min(1).max(20),
  name: z.string().trim().min(1).max(120).optional(),
})
export type BoardMakeEditable = z.infer<typeof BoardMakeEditable>

/** Reads a web page for a link card. */
export const ReadLinkCard = z.object({ url: z.string().trim().min(1).max(MAX_URL_LENGTH) })
export type ReadLinkCard = z.infer<typeof ReadLinkCard>

/** A web page as a link card shows it: its title, site name and page picture, saved as a brand asset. */
export const LinkCard = z.object({
  url: z
    .string()
    .max(MAX_URL_LENGTH)
    .regex(/^https?:\/\//i),
  title: z.string().max(MAX_LINK_TITLE),
  site: z.string().max(MAX_LINK_SITE),
  assetId: AssetId.nullable(),
})
export type LinkCard = z.infer<typeof LinkCard>

/** The asset tag of a link card's page picture, which the brand library leaves out. */
export const LINK_PICTURE_TAG = 'link-picture'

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
    pictures: {},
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

/** Counts pictures and sections, and picks up to 4 picture asset ids for a Board's 2×2 collage preview. */
export function summarizeBoardContent(content: BoardContent): {
  pictureCount: number
  sectionCount: number
  previewAssetIds: string[]
} {
  const pictures = Object.values(content.pictures)
  const previewAssetIds: string[] = []
  for (const picture of pictures) {
    if (picture.assetId && previewAssetIds.length < 4) previewAssetIds.push(picture.assetId)
  }
  return {
    pictureCount: pictures.length,
    sectionCount: Object.keys(content.sections).length,
    previewAssetIds,
  }
}
