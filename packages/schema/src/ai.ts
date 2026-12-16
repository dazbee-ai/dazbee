// AI calls and metering (ADR-0022, ADR-0023): the AI functions, the modes, the sellers, the kinds of AI call,
// the units the price list counts usage in, and what each kind of call takes and gives back.
import { z } from 'zod'

import { AssetId } from './primitives.ts'

/**
 * Every AI function: one thing the AI is asked to do, a kind of call with the words it is given and the shape of
 * its answer.
 */
export const AI_FUNCTIONS = [
  'reference-read',
  'round-plan',
  'draft',
  'refine-plan',
  'refine-edit',
  'resize',
  'layer-plan',
  'layer-split',
  'reading',
  'site-scrape',
  'brand-profile',
  'ad-library',
  'posts',
  'linkedin-ads',
  'ad-read',
  'shop',
  'post-pick',
  'brand-style',
  'chat-router',
  'ideas',
  'screen',
  'full-read',
  'design-families',
  'looks-group',
  'looks-assign',
  'look-card',
  'brand-core',
  'round-strict-idea',
  'round-strict-picture',
  'round-free-idea',
  'round-free-picture',
] as const

export const AiFunction = z.enum(AI_FUNCTIONS)
export type AiFunction = z.infer<typeof AiFunction>

/** The AI function of layering that splits a draft into picture layers, at a fixed amount. */
export const LAYER_SPLIT = 'layer-split' satisfies AiFunction

/** The mode a pick is kept under: empty string (all AI functions run a single pipeline). */
export const PickMode = z.literal('')
export type PickMode = z.infer<typeof PickMode>

/** The sellers an AI call can go to, the scrapers among them. */
export const SELLERS = [
  'openai',
  'meta',
  'openrouter',
  'zenmux',
  'pixazo',
  'modal',
  'firecrawl',
  'scrapecreators',
] as const

export const Seller = z.enum(SELLERS)
export type Seller = z.infer<typeof Seller>

/** The kinds of AI call a seller's adapter makes. */
export const CALL_KINDS = ['text', 'picture', 'layer-split', 'scrape'] as const

export const CallKind = z.enum(CALL_KINDS)
export type CallKind = z.infer<typeof CallKind>

/**
 * The units usage is counted and priced in. A seller that bills its fast tier at a price of its own reports a
 * call that ran on that tier in the fast token units. Input tokens a call wrote to the seller's prompt cache are
 * counted apart from the tokens it read from the cache and from its other input tokens. A scraper bills in its own
 * credits, bought in packs (`seller-credit`).
 */
export const USAGE_UNITS = [
  'input-token',
  'cached-input-token',
  'cache-write-input-token',
  'output-token',
  'fast-input-token',
  'fast-cached-input-token',
  'fast-cache-write-input-token',
  'fast-output-token',
  'image-input-token',
  'image-output-token',
  'picture',
  'reference-picture',
  'gpu-second',
  'cpu-core-second',
  'memory-gib-second',
  'seller-credit',
] as const

export const UsageUnit = z.enum(USAGE_UNITS)
export type UsageUnit = z.infer<typeof UsageUnit>

/** Usage as a seller reported it: an amount of each unit, at most six decimal places counted. */
export const Usage = z.partialRecord(UsageUnit, z.number().nonnegative())
export type Usage = z.infer<typeof Usage>

/**
 * A call's container seconds as the seller's app timed them, for a seller that runs on our own containers: the start
 * of the container, for the first call it serves, or the wait since its last call, for a later one; the seconds the
 * call worked; and the wait before the container stops.
 */
export const CallTiming = z.strictObject({
  startSeconds: z.number().nonnegative().optional(),
  idleSeconds: z.number().nonnegative().optional(),
  workSeconds: z.number().nonnegative(),
  waitSeconds: z.number().nonnegative().optional(),
})
export type CallTiming = z.infer<typeof CallTiming>

/** The states of a call-log row. An unknown call may have been made and billed by its seller. */
export const CALL_STATES = ['running', 'done', 'failed', 'unknown'] as const

export const CallState = z.enum(CALL_STATES)
export type CallState = z.infer<typeof CallState>

/** The states of an AI job. */
export const AI_JOB_STATES = ['waiting', 'running', 'done', 'failed', 'cancelled'] as const

export const AiJobState = z.enum(AI_JOB_STATES)
export type AiJobState = z.infer<typeof AiJobState>

/** Where a grant came from. Gifts are the only source until plans and payments. */
export const GRANT_SOURCES = ['gift'] as const

export const GrantSource = z.enum(GRANT_SOURCES)
export type GrantSource = z.infer<typeof GrantSource>

/** The kinds of allowance-ledger row: a hold and a charge take allowance, a give-back returns it. */
export const LEDGER_KINDS = ['hold', 'charge', 'give-back'] as const

export const LedgerKind = z.enum(LEDGER_KINDS)
export type LedgerKind = z.infer<typeof LedgerKind>

/** The most reference pictures a picture call sends, its marked copy counted. */
export const MAX_REFERENCES = 16

/** A stored picture: the storage key of a workspace original. */
export const PictureKey = z.string().min(1).max(500)

/** The most pictures a text call reads: every design of a brand, read in one call. */
export const MAX_TEXT_PICTURES = 240

/** The longest label of a text call's picture: an ad's full read. */
export const MAX_PICTURE_LABEL = 8000

/** The details a text call's picture is read at. */
export const PICTURE_DETAILS = ['low', 'high'] as const

/** How a text call's picture is sent: shrunk to fit a square of `side` pixels, and read at `detail`. */
export const PictureView = z.object({
  side: z.number().int().min(64).max(4096),
  detail: z.enum(PICTURE_DETAILS),
})
export type PictureView = z.infer<typeof PictureView>

/**
 * A text call: instructions and a prompt, with optional pictures to read, each with an optional label sent just before
 * it and an optional view (the side it is shrunk to and the detail it is read at), and an optional JSON schema for
 * the answer. A picture with no view is sent as it is stored, read at the seller's own detail.
 */
export const TextCall = z
  .object({
    kind: z.literal('text'),
    instructions: z.string().max(100_000),
    prompt: z.string().max(100_000),
    pictures: z.array(PictureKey).max(MAX_TEXT_PICTURES).default([]),
    labels: z.array(z.string().max(MAX_PICTURE_LABEL)).max(MAX_TEXT_PICTURES).optional(),
    views: z.array(PictureView).max(MAX_TEXT_PICTURES).optional(),
    schema: z.record(z.string(), z.unknown()).optional(),
    maxOutputTokens: z.number().int().positive().max(100_000).optional(),
  })
  .refine((call) => !call.labels || call.labels.length === call.pictures.length, {
    message: 'a text call labels each of its pictures or none',
    path: ['labels'],
  })
  .refine((call) => !call.views || call.views.length === call.pictures.length, {
    message: 'a text call gives each of its pictures a view or none',
    path: ['views'],
  })
export type TextCall = z.infer<typeof TextCall>

/**
 * A picture call: one picture from a prompt, at a size, with up to 16 reference pictures (a product, a logo, a
 * style) and an optional picture of marks, drawn over a copy of the first reference to show where to change it.
 */
export const PictureCall = z
  .object({
    kind: z.literal('picture'),
    prompt: z.string().max(100_000),
    pictures: z.array(PictureKey).max(MAX_REFERENCES).default([]),
    marks: PictureKey.optional(),
    width: z.number().int().positive().max(8192),
    height: z.number().int().positive().max(8192),
  })
  .refine((call) => !call.marks || call.pictures.length > 0, {
    message: 'marks need a picture to be drawn on',
    path: ['marks'],
  })
  .refine((call) => referenceCount(call) <= MAX_REFERENCES, {
    message: `a picture call sends at most ${MAX_REFERENCES} reference pictures, the marked copy counted`,
    path: ['pictures'],
  })
export type PictureCall = z.infer<typeof PictureCall>

/** The layer split's two sizes: 512 px for people not paying, 1024 px for those paying. */
export const LayerSplitSize = z.union([z.literal(512), z.literal(1024)])
export type LayerSplitSize = z.infer<typeof LayerSplitSize>

/** The most guidance a layer split takes; with none, it runs unguided. */
const LayerSplitGuidance = z.number().positive().max(20)

/**
 * The layer plan a layer split follows: "Decompose this image into N layers with the following
 * specifications:", then a line for each layer, top first. With none, the picture is split into 5 layers.
 */
const LayerPlan = z.string().min(1).max(10_000)

/** The kinds of part a layer plan lists: what a designer would move or edit as one. */
export const PART_KINDS = ['text', 'logo', 'shape', 'graphic', 'cutout', 'photo', 'background'] as const

export const PartKind = z.enum(PART_KINDS)
export type PartKind = z.infer<typeof PartKind>

/** The shadows a planned part casts: a soft one around it, one cast on what is behind, a glow, or none. */
export const PART_SHADOWS = ['drop', 'cast', 'glow', 'none'] as const

export const PartShadow = z.enum(PART_SHADOWS)
export type PartShadow = z.infer<typeof PartShadow>

/** A whole number on the layer plan's 0 to 999 grid, laid over the whole picture whatever its shape. */
export const GridPoint = z.number().int().min(0).max(999)

/** The most planned parts a layer split takes, and the deepest split layer one may be planned in. */
export const MAX_SPLIT_PARTS = 60
export const MAX_SPLIT_LAYERS = 20

/**
 * A planned part as the layer split reads it: its id in the plan, its kind and shadow, the split layer it is
 * planned in (1 is the top one), and its box on the plan's grid.
 */
export const SplitPart = z.object({
  id: z.string().min(1).max(100),
  kind: PartKind,
  shadow: PartShadow,
  layer: z.number().int().min(1).max(MAX_SPLIT_LAYERS),
  box: z.object({ left: GridPoint, top: GridPoint, right: GridPoint, bottom: GridPoint }),
})
export type SplitPart = z.infer<typeof SplitPart>

/** The planned parts a layer split cuts its split layers by. */
export const SplitParts = z.array(SplitPart).min(1).max(MAX_SPLIT_PARTS)

/**
 * A layer split: a draft picture split into layers at a size, with no guidance unless one is given, and cut into
 * split pieces by its planned parts when it has any.
 */
export const LayerSplitCall = z.object({
  kind: z.literal('layer-split'),
  picture: PictureKey,
  size: LayerSplitSize,
  guidance: LayerSplitGuidance.optional(),
  plan: LayerPlan.optional(),
  parts: SplitParts.optional(),
})
export type LayerSplitCall = z.infer<typeof LayerSplitCall>

/**
 * What the layer split app (python/layering) is sent, the job contract its Python model is generated from
 * (ADR-0002): the picture's bytes, base64, the call's size, guidance and plan, the planned parts to cut split
 * pieces by, when there are any, and when it was asked for, in milliseconds since 1970, from which a container
 * that starts for the call tells how long its start took.
 */
export const LayerSplitRequest = z.object({
  picture: z.base64().max(40_000_000),
  size: LayerSplitSize,
  guidance: LayerSplitGuidance.optional(),
  plan: LayerPlan.optional(),
  parts: SplitParts.optional(),
  askedAt: z.number().int().positive().optional(),
})
export type LayerSplitRequest = z.infer<typeof LayerSplitRequest>

/** One layer the layer split app made: a PNG with transparency, base64, at the size it was split at. */
const SplitLayer = z.object({
  png: z.base64(),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
})

/** The kinds of split piece: a planned part's kind, or `other` for loose bits of a split layer that are no part's. */
export const SplitPieceKind = z.enum([...PART_KINDS, 'other'])
export type SplitPieceKind = z.infer<typeof SplitPieceKind>

/**
 * A split piece's box turned to the angle the piece is drawn at, in the picture's own pixels: its centre, its size
 * along and across the piece (for text, along and across its lines), and its angle in degrees, clockwise, from
 * -45 to 45: the turn nearest to upright, and 0 for a piece that is upright or as tight upright as turned.
 */
export const PieceTurned = z.object({
  cx: z.number(),
  cy: z.number(),
  width: z.number().positive(),
  height: z.number().positive(),
  angle: z.number().min(-45).max(45),
})
export type PieceTurned = z.infer<typeof PieceTurned>

/**
 * What every split piece says of itself: its top-left corner in the picture's own pixels, the planned part it
 * is (null for loose bits of no part), its kind, the split layer it was cut from (1 is the top one), and its
 * turned box (null for the backdrop, and for a piece too small to measure).
 */
export const pieceFacts = {
  x: z.number().int().nonnegative(),
  y: z.number().int().nonnegative(),
  part: z.string().nullable(),
  kind: SplitPieceKind,
  layer: z.number().int().min(1),
  turned: PieceTurned.nullable(),
}

/** The most split pieces a layer split gives back. */
export const MAX_SPLIT_PIECES = 80

/** One split piece the layer split app made: a PNG cropped to what it shows, base64, its size and its facts. */
const SplitPiece = z.object({
  png: z.base64(),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  ...pieceFacts,
})

/**
 * How close the split pieces, drawn over each other, are to the picture they were cut from: the mean difference
 * of 255, and the percent of pixels off by more than 8 of 255.
 */
export const PieceCloseness = z.object({ mean: z.number().nonnegative(), off: z.number().min(0).max(100) })
export type PieceCloseness = z.infer<typeof PieceCloseness>

/**
 * The split pieces of a layer split that was given planned parts: the picture's own size, which every place is
 * in; the pieces, front to back, the backdrop last; the ids of the cut-outs left in the backdrop, which show but
 * can't be moved; how close the pieces are to the picture; and the seconds cutting them took.
 */
const SplitPieces = z.object({
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  items: z.array(SplitPiece).min(1).max(MAX_SPLIT_PIECES),
  stuck: z.array(z.string()).max(MAX_SPLIT_PARTS),
  closeness: PieceCloseness,
  seconds: z.number().nonnegative(),
})

/**
 * What the layer split app gives back: the layers, top first, the split pieces when the request had planned
 * parts and they could be cut, and the seconds its container worked on the
 * call, timed inside the function, with the CPU cores and memory the function declares. The rest of the time the
 * container is billed for falls to its calls: the first call a container serves carries `startSeconds`, from when
 * it was asked for to when the container began it, and `waitSeconds`, how long a container waits for another call
 * before it stops; each later call carries `idleSeconds`, how long the container had waited for it.
 */
export const LayerSplitResult = z.object({
  layers: z.array(SplitLayer).min(1).max(MAX_SPLIT_LAYERS),
  pieces: SplitPieces.nullable().optional(),
  seconds: z.number().nonnegative(),
  cpuCores: z.number().positive(),
  memoryGib: z.number().positive(),
  startSeconds: z.number().nonnegative().nullable().optional(),
  idleSeconds: z.number().nonnegative().nullable().optional(),
  waitSeconds: z.number().nonnegative().optional(),
})
export type LayerSplitResult = z.infer<typeof LayerSplitResult>

/** The most pages beside its target one scrape call names. */
export const MAX_SCRAPE_PAGES = 3

/**
 * A scrape call: what a scraper reads, a website's address, a page's id, a handle or words to search for, and the
 * site's pages it may read beside it; the preset's settings say which of its endpoints reads it and how.
 */
export const ScrapeCall = z.object({
  kind: z.literal('scrape'),
  target: z.string().trim().min(1).max(2000),
  /** Which of the preset's endpoints reads it, for a preset that names several. */
  endpoint: z.string().min(1).max(50).optional(),
  pages: z.array(z.string().trim().min(1).max(2000)).max(MAX_SCRAPE_PAGES).optional(),
  /** For an endpoint read in pages: the time, in Unix seconds, past which no more pages are read. */
  since: z.number().int().nonnegative().optional(),
})
export type ScrapeCall = z.infer<typeof ScrapeCall>

/** What an AI call is asked to do. */
export const CallInput = z.discriminatedUnion('kind', [TextCall, PictureCall, LayerSplitCall, ScrapeCall])
export type CallInput = z.infer<typeof CallInput>

/** A stored picture an AI call made, with its size, and the brand asset recorded on its key when there is one. */
export const MadePicture = z.object({
  key: PictureKey,
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  assetId: AssetId.optional(),
})
export type MadePicture = z.infer<typeof MadePicture>

/** A stored split piece: its picture, whose size is the piece's, and its facts. */
export const MadePiece = z.object({ picture: MadePicture, ...pieceFacts })
export type MadePiece = z.infer<typeof MadePiece>

/**
 * A layer split's stored split pieces: the picture's own size, which every place is in; the pieces, front to back,
 * the backdrop last; the ids of the cut-outs left in the backdrop; how close the pieces are to the picture; and the
 * seconds cutting them took.
 */
export const MadePieces = z.object({
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  items: z.array(MadePiece),
  stuck: z.array(z.string()),
  closeness: PieceCloseness,
  seconds: z.number().nonnegative(),
})
export type MadePieces = z.infer<typeof MadePieces>

/**
 * What an AI call gave back: text (and its JSON when a schema was asked for, or a scrape's answer), stored pictures, or a layer split's
 * layers, with its split pieces when it cut any.
 */
export const CallOutput = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('text'), text: z.string(), json: z.unknown().optional() }),
  z.object({ kind: z.literal('pictures'), pictures: z.array(MadePicture) }),
  z.object({
    kind: z.literal('layers'),
    layers: z.array(MadePicture),
    pieces: MadePieces.nullish(),
    gpuSeconds: z.number().nonnegative(),
  }),
])
export type CallOutput = z.infer<typeof CallOutput>

/** The AI features, each what a person asks the AI for in one go (input contracts in `ai-flow.ts`). */
export const AI_FEATURES = [
  'round',
  'more-like-this',
  'try-again',
  'refine',
  'resize',
  'layering',
  'brand-scan',
  'kit-rebuild',
] as const

export const AiFeature = z.enum(AI_FEATURES)
export type AiFeature = z.infer<typeof AiFeature>

/** Whether a stored job kind names a live AI feature (stored rows of removed kinds return false). */
export function isAiFeature(kind: string): kind is AiFeature {
  return (AI_FEATURES as readonly string[]).includes(kind)
}

/** The job kinds of AI job. `calls` runs a list of AI calls given when it is saved; the rest are the flow's. */
export const AI_JOB_KINDS = ['calls', ...AI_FEATURES] as const

export const AiJobKind = z.enum(AI_JOB_KINDS)
export type AiJobKind = z.infer<typeof AiJobKind>

/** What an AI job's pg-boss job carries: the AI job's id. */
export const AiJobMessage = z.object({ job: z.string().min(1) })
export type AiJobMessage = z.infer<typeof AiJobMessage>

/**
 * One call of a `calls` job: its AI function, the name of the preset it runs with, its input, and the only sellers
 * to try, in order, when given.
 */
export const JobCall = z.object({
  function: z.string().min(1).max(100),
  preset: z.string().min(1).max(100),
  input: CallInput,
  sellers: z.array(z.string().min(1).max(100)).min(1).max(10).optional(),
})
export type JobCall = z.infer<typeof JobCall>

/** What a `calls` job runs: its calls, by call index. */
export const CallsInput = z.object({ calls: z.array(JobCall).min(1).max(50) })
export type CallsInput = z.infer<typeof CallsInput>

/** What a done `calls` job gave back: each call's output, by call index. */
export const CallsOutput = z.object({ outputs: z.array(CallOutput) })
export type CallsOutput = z.infer<typeof CallsOutput>

/** Why saving an AI job was refused: the member may not use AI, the allowance is used up, or the day's spending stop is in force. */
export const AI_JOB_REFUSALS = ['not-allowed', 'used-up', 'stopped'] as const

export const AiJobRefusal = z.enum(AI_JOB_REFUSALS)
export type AiJobRefusal = z.infer<typeof AiJobRefusal>

/**
 * Why a call ended without a result, as its workspace reads it: no seller made it, its answer was cut off at its
 * ceiling, or it is an unknown call, which its seller may have made but whose result wasn't kept.
 */
export const AI_CALL_FAILURES = ['not-made', 'cut-off', 'unknown'] as const

export const AiCallFailure = z.enum(AI_CALL_FAILURES)
export type AiCallFailure = z.infer<typeof AiCallFailure>

/** Where one call of a job sits: its place in the job and its AI function. */
const CallPlace = z.object({
  index: z.number().int().nonnegative(),
  function: z.string(),
})

/** One call of an AI job as its workspace reads it: being made, made with its output, or failed with why. */
export const AiCallView = z.discriminatedUnion('state', [
  CallPlace.extend({ state: z.literal('running') }),
  CallPlace.extend({ state: z.literal('done'), output: CallOutput }),
  CallPlace.extend({ state: z.literal('failed'), failure: AiCallFailure }),
])
export type AiCallView = z.infer<typeof AiCallView>

/**
 * An AI job as its workspace reads it: its state, its output once done or why it failed, and each call it has
 * started, by call index, so a tab can show each picture as soon as it is made.
 */
export const AiJobView = z.object({
  id: z.string(),
  kind: AiJobKind,
  state: AiJobState,
  output: CallsOutput.nullable(),
  calls: z.array(AiCallView),
  error: z.string().nullable(),
  createdAt: z.iso.datetime(),
  endedAt: z.iso.datetime().nullable(),
  /** A layering job's: the tab that asked for it, by the id that holds its finish's lease. */
  requester: z.string().optional(),
})
export type AiJobView = z.infer<typeof AiJobView>

/** How a seller-day's check came out: within 2% (or ₹1), past it, or still waiting on the seller's figure. */
export const DAILY_CHECK_STATES = ['ok', 'red', 'waiting'] as const

export const DailyCheckState = z.enum(DAILY_CHECK_STATES)
export type DailyCheckState = z.infer<typeof DailyCheckState>

/** Where a seller's own figure for a day came from: its cost report, or a file an admin uploaded. */
export const DAILY_CHECK_SOURCES = ['report', 'upload'] as const

export const DailyCheckSource = z.enum(DAILY_CHECK_SOURCES)
export type DailyCheckSource = z.infer<typeof DailyCheckSource>

/** A UTC day, as YYYY-MM-DD. */
export const UtcDay = z.iso.date()
export type UtcDay = z.infer<typeof UtcDay>

/**
 * One seller-day of the daily check, in the seller's currency before GST or fee: our call log's cost, the
 * seller's own figure, and for Modal the GPU time outside our calls, which is never red.
 */
export const DailyCheck = z.object({
  seller: z.string(),
  day: UtcDay,
  currency: z.string(),
  ourCost: z.number(),
  sellerCost: z.number().nullable(),
  outsideCalls: z.number().nullable(),
  state: DailyCheckState,
  source: DailyCheckSource.nullable(),
  checkedAt: z.iso.datetime(),
})
export type DailyCheck = z.infer<typeof DailyCheck>

/** The sellers whose usage file an admin uploads, having no cost report to fetch. */
export const UPLOADED_SELLERS = ['meta', 'pixazo'] as const

export const UploadedSeller = z.enum(UPLOADED_SELLERS)
export type UploadedSeller = z.infer<typeof UploadedSeller>

/** A seller's usage file, as an admin uploads it: the CSV's text and its file name. */
export const SellerFileUpload = z.object({
  seller: UploadedSeller,
  name: z.string().trim().min(1).max(200),
  text: z.string().min(1).max(2_000_000),
})
export type SellerFileUpload = z.infer<typeof SellerFileUpload>

/** What an uploaded file covered: the days it gave a figure for. */
export const SellerFileResult = z.object({ days: z.array(UtcDay) })
export type SellerFileResult = z.infer<typeof SellerFileResult>

/** The unknown calls of one seller on one UTC day: how many, and their cost where it is known. */
export const UnknownCalls = z.object({ seller: z.string(), day: UtcDay, calls: z.number().int() })
export type UnknownCalls = z.infer<typeof UnknownCalls>

/** A seller that said it is out of money, and when it last said so. */
export const OutOfMoney = z.object({ seller: z.string(), at: z.iso.datetime() })
export type OutOfMoney = z.infer<typeof OutOfMoney>

/** When each seller checked from uploads was last checked: the last day an uploaded file covered. */
export const LastChecked = z.object({
  seller: UploadedSeller,
  day: UtcDay.nullable(),
  uploadedAt: z.iso.datetime().nullable(),
})
export type LastChecked = z.infer<typeof LastChecked>

/** How many reference pictures a picture call sends: its pictures, and the marked copy when it has marks. */
export function referenceCount(call: { pictures: string[]; marks?: string | undefined }): number {
  return call.pictures.length + (call.marks ? 1 : 0)
}
