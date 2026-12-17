// The AI flow's contracts: what each flow job kind is given, the sizes the AI is offered, and the answers its
// text calls are asked for. The answers follow the answer formats the ad prompts ask for, field names
// included, since the model reads them there (packages/ai/src/prompts/ads).
import { z } from 'zod'

import { type AiFeature, GridPoint, LayerSplitSize, MAX_REFERENCES, PartKind, PartShadow, PictureKey } from './ai.ts'
import { MAX_URL_LENGTH } from './api.ts'
import { KitSummary } from './brand-looks.ts'
import type { Design, DesignInput, DesignMeta } from './design.ts'
import { FRAME_GAP, NEW_FRAME_FILLS } from './frames.ts'
import type { Layer } from './layers.ts'
import type { SolidPaint } from './paint.ts'
import { Id } from './primitives.ts'

/** The most one side of a size may be to the other for the AI to be offered it: 3:1 and 1:3. */
export const AI_RATIO_LIMIT = 3

/** The tag of a picture the AI flow made, which the brand's images show under their own filter. */
export const AI_TAG = 'ai'

/** The tag of a picture the AI flow uses on the way, such as a layer piece or marks, which the images never show. */
export const AI_PART_TAG = 'ai-part'

/** The tag of an ad the brand runs or ran, which the brand scan brings into the brand's library. */
export const PAST_AD_TAG = 'past-ad'

/** The tag of a product's photo, which the brand scan brings in from the brand's shop. */
export const PRODUCT_TAG = 'product'

/** The tag of a brand's logo, which the brand scan brings in from the brand's website. */
export const LOGO_TAG = 'logo'

/** The tags of the pictures the AI makes, and of the ones it brings in from outside. */
export type AiAssetTag = typeof AI_TAG | typeof AI_PART_TAG | typeof PAST_AD_TAG | typeof PRODUCT_TAG | typeof LOGO_TAG

/** The most characters of a brief's title. */
export const BRIEF_TITLE_LENGTH = 120

/** How many drafts a round makes. */
export const ROUND_DRAFTS = 4

/** The fill a picture layer waits in until its picture arrives: a plain warm grey, as a waiting frame exports. */
export const WAITING_FILL: SolidPaint = { type: 'solid', color: '#EFE9E1FF' }

/** The name of a draft's picture layer. */
export const PICTURE_NAME = 'Picture'

/** The most layers made from an AI frame's picture: as many as Back to picture hides at once (`frame.showPicture`). */
export const MAX_PICTURE_LAYERS = 500

/** A frame's size in design pixels. */
const FrameSize = z.object({
  width: z.number().int().positive().max(8192),
  height: z.number().int().positive().max(8192),
})

/** A size the AI is offered: from 1:3 to 3:1. */
export const AiSize = FrameSize.refine(isAiSize, { message: 'the AI is offered sizes from 1:3 to 3:1' })
export type AiSize = z.infer<typeof AiSize>

/** The ids a tab made for a frame a job fills and the picture layer in it that takes the picture (ADR-0015). */
export const AiFrameTarget = z.object({ frameId: Id, pictureLayerId: Id })
export type AiFrameTarget = z.infer<typeof AiFrameTarget>

/** A round's section and frames as a tab or the brand home made their ids, before they are placed. */
export interface RoundPlan {
  sectionId: string
  /** The four frames, one per draft, in the order of the round plan's ads. */
  frames: AiFrameTarget[]
}

/** A frame a resize fills, with the size it is redrawn at, from 1:3 to 3:1. */
export const AiSizeTarget = AiFrameTarget.extend(FrameSize.shape).refine(isAiSize, {
  message: 'the AI is offered sizes from 1:3 to 3:1',
})
export type AiSizeTarget = z.infer<typeof AiSizeTarget>

/** The brand kit's picks, told to the round planner as the brand's facts. */
export const BrandFacts = z.object({
  name: z.string().max(200),
  colors: z.array(z.string().max(100)).max(50),
  fonts: z.array(z.string().max(200)).max(50),
  voice: z.string().max(2000),
})
export type BrandFacts = z.infer<typeof BrandFacts>

/** What every flow job is given: the brand its pictures become assets of, and the design or board it fills. */
const FlowJob = z.object({ brandId: Id, designId: Id.optional(), boardId: Id.optional() })

/** A picked feed product passed to a round: its label, text facts from the row, and optional real photo key. */
export const RoundProduct = z.object({
  name: z.string().trim().min(1).max(300),
  facts: z.array(z.string().max(1000)).max(20).default([]),
  photoKey: PictureKey.optional(),
})
export type RoundProduct = z.infer<typeof RoundProduct>

/**
 * A round: the brief (its words, its pictures, an optional reference ad, one size), the brand's
 * facts and kit logo, optional picked feed product, and the ids of its section and of the four
 * frames it fills, one per draft, in the order of the plan's ads.
 */
export const RoundInput = FlowJob.extend({
  briefId: Id,
  sectionId: Id,
  frames: z.array(AiFrameTarget).length(4),
  words: z.string().trim().min(1).max(4000),
  /** Optional single creative angle (from Ideas) carried by all four executions. */
  idea: z.string().trim().min(1).max(2000).optional(),
  /** Optional project brief text (included automatically on project boards; never attachments). */
  projectBrief: z.string().trim().min(1).max(4000).optional(),
  /** Optional feed product picked by the user; its real photo goes only to `shows_product: true` drafts. */
  product: RoundProduct.optional(),
  pictures: z.array(PictureKey).max(MAX_REFERENCES),
  referenceKey: PictureKey.optional(),
  size: AiSize,
  /** Legacy field accepted when reading older stored jobs; ignored. */
  mode: z.string().nullish().optional(),
  brand: BrandFacts,
  /** The brand kit's core and looks switched on, which the round plan reads after the facts; none before a scan. */
  kit: KitSummary.optional(),
  /** Whether the brand's kit had looks when the round started: then the strict and the free planner plan it. */
  looks: z.boolean().optional(),
  /**
   * How many of the round's four ads the strict planner builds on the brand's own designs when its kit has looks; the
   * free planner makes the rest fresh. Left out: none, or two with a reference ad, which the strict ads are built on.
   */
  strictAds: z.number().int().min(0).max(3).optional(),
  logoKey: PictureKey.optional(),
})
export type RoundInput = z.infer<typeof RoundInput>

/** More like this: a round, with the picture of the draft the person liked, which only the planner sees. */
export const MoreLikeThisInput = RoundInput.extend({ likedKey: PictureKey })
export type MoreLikeThisInput = z.infer<typeof MoreLikeThisInput>

/** Try again: one draft of a brief again, from the brief's stored plan, into its frame. */
export const TryAgainInput = FlowJob.extend({
  briefId: Id,
  draft: z.number().int().min(0).max(3),
  frame: AiFrameTarget,
})
export type TryAgainInput = z.infer<typeof TryAgainInput>

/**
 * Refine with AI: the frame's picture, the person's message and, when they marked places, a transparent marks
 * layer at the frame's size; the new version goes into the frame's picture layer.
 */
export const RefineInput = FlowJob.extend({
  briefId: Id.optional(),
  frame: AiFrameTarget,
  pictureKey: PictureKey,
  message: z.string().trim().min(1).max(4000),
  marksKey: PictureKey.optional(),
  size: AiSize,
  /** Legacy field accepted when reading older stored jobs; ignored. */
  mode: z.string().nullish().optional(),
})
export type RefineInput = z.infer<typeof RefineInput>

/** Other sizes: the draft's picture redrawn at each size, each a new frame of a new section. */
export const ResizeInput = FlowJob.extend({
  briefId: Id.optional(),
  sectionId: Id,
  pictureKey: PictureKey,
  sizes: z.array(AiSizeTarget).min(1).max(20),
})
export type ResizeInput = z.infer<typeof ResizeInput>

/**
 * Layering: the picture of each frame to make editable, one per size, each planned from its own picture and split
 * at 512 or 1024 px.
 */
/** The id a tab makes for itself, which holds a layering finish's lease. */
export const FinishHolderId = z.string().regex(/^[\w-]{8,64}$/)

export const LayeringInput = FlowJob.extend({
  designId: Id,
  briefId: Id.optional(),
  /** The tab that asked for the layering: it alone may hold the finish's lease before the layers are made. */
  requester: FinishHolderId.optional(),
  frames: z
    .array(z.object({ frameId: Id, pictureKey: PictureKey }))
    .min(1)
    .max(20),
  size: LayerSplitSize,
})
export type LayeringInput = z.infer<typeof LayeringInput>

/** A brand scan: the brand's name and the website it reads, an https or http link. */
export const BrandScanInput = FlowJob.extend({
  name: z.string().max(200),
  website: z.url({ protocol: /^https?$/ }).max(MAX_URL_LENGTH),
})
export type BrandScanInput = z.infer<typeof BrandScanInput>

/** A kit rebuild's input: the brand whose style is read again from its past ads. */
export const KitRebuildInput = FlowJob
export type KitRebuildInput = z.infer<typeof KitRebuildInput>

/** Each AI feature's input contract. */
export const AI_FEATURE_INPUTS = {
  round: RoundInput,
  'more-like-this': MoreLikeThisInput,
  'try-again': TryAgainInput,
  refine: RefineInput,
  resize: ResizeInput,
  layering: LayeringInput,
  'brand-scan': BrandScanInput,
  'kit-rebuild': KitRebuildInput,
} satisfies Record<AiFeature, z.ZodType>

/** A job of each AI feature with its input. */
export type AiFeatureInput = {
  [K in AiFeature]: { kind: K; input: z.infer<(typeof AI_FEATURE_INPUTS)[K]> }
}[AiFeature]

/** What an AI frame holds: a draft of a round, a size redrawn from a draft, or a refined version. */
export const AI_FRAME_KINDS = ['draft', 'size', 'refine'] as const

export const AiFrameKind = z.enum(AI_FRAME_KINDS)
export type AiFrameKind = z.infer<typeof AiFrameKind>

/**
 * The states of an AI frame: waiting for its picture, its picture arrived in the design, its call failed, being
 * made editable, or editable.
 */
export const AI_FRAME_STATES = ['waiting', 'arrived', 'failed', 'layering', 'editable'] as const

export const AiFrameState = z.enum(AI_FRAME_STATES)
export type AiFrameState = z.infer<typeof AiFrameState>

/** The round's four kinds of ad, which the round planner and the reference reader name. */
export const AD_KINDS = ['photographic', 'graphical', 'composite', 'free'] as const

export const AdKind = z.enum(AD_KINDS)
export type AdKind = z.infer<typeof AdKind>

/** One ad of a round plan: its brand-native kind, whether it shows the product, its idea, arrangement, picture, and prompt. */
const PlannedAd = z.object({
  kind: z.string().min(1),
  shows_product: z.boolean(),
  idea: z.string(),
  arrangement: z.string(),
  picture: z.string(),
  prompt: z.string(),
})

/** The round planner's answer: its reading of the brand, ending with the advertiser's facts, and four ads in order. */
export const RoundPlanAnswer = z.object({ brand: z.string(), ads: z.array(PlannedAd).length(4) })
export type RoundPlanAnswer = z.infer<typeof RoundPlanAnswer>

/**
 * A round plan as a brief keeps it: the round planner's answer, or for a round of the two planners the round's idea
 * and its four ads, each also with the planner that planned it, its look and its blueprint: its past ad's id, or
 * "reference" for a strict ad built on the reference ad the advertiser attached.
 */
export const StoredRoundPlan = z.object({
  brand: z.string(),
  ads: z
    .array(
      PlannedAd.extend({
        planner: z.enum(['strict', 'free']).optional(),
        look: z.string().optional(),
        blueprint: z.string().optional(),
      }),
    )
    .length(4),
})
export type StoredRoundPlan = z.infer<typeof StoredRoundPlan>

/** A text an ad prints: its role (a headline, a note, a benefit line) and its exact words. */
export const AdText = z.object({ role: z.string(), words: z.string() })
export type AdText = z.infer<typeof AdText>

/**
 * The strict idea call's answer: the round's idea, and two ads, each with the look and the layout it is in by name,
 * its blueprint (the brand's own design it is built on) by its past ad's id, why and how it carries the idea, whether
 * it shows the product, and every text it prints. The call's words name a look a style and a layout a kind.
 */
export const StrictIdeaAnswer = z.object({
  idea: z.string(),
  ads: z.array(
    z.object({
      style: z.string(),
      kind: z.string(),
      blueprint: z.string(),
      why: z.string(),
      angle: z.string(),
      shows_product: z.boolean(),
      texts: z.array(AdText),
    }),
  ),
})
export type StrictIdeaAnswer = z.infer<typeof StrictIdeaAnswer>

/**
 * The free idea call's answer: the round's idea, and two ads, each with the look it is made in by name, why and how
 * it carries the idea, its direction (what the picture shows and how the canvas is laid out), whether it shows the
 * product, and every text it prints. The call's words name a look a style.
 */
export const FreeIdeaAnswer = z.object({
  idea: z.string(),
  ads: z.array(
    z.object({
      style: z.string(),
      why: z.string(),
      angle: z.string(),
      direction: z.string(),
      shows_product: z.boolean(),
      texts: z.array(AdText),
    }),
  ),
})
export type FreeIdeaAnswer = z.infer<typeof FreeIdeaAnswer>

/** A planner's picture call's answer: the paragraph an image model draws one ad from. */
export const AdParagraphAnswer = z.object({ prompt: z.string() })
export type AdParagraphAnswer = z.infer<typeof AdParagraphAnswer>

/**
 * Parses a stored round plan (e.g. from `ai_briefs.plan`), filling in `shows_product: true` on
 * legacy rows saved before Spec B so `try-again` keeps working on older briefs.
 */
export function parseStoredRoundPlan(raw: unknown): StoredRoundPlan | null {
  const direct = StoredRoundPlan.safeParse(raw)
  if (direct.success) return direct.data
  if (!raw || typeof raw !== 'object' || !Array.isArray((raw as { ads?: unknown }).ads)) return null
  const legacy = raw as { brand?: unknown; ads: unknown[] }
  const normalized = {
    ...legacy,
    ads: legacy.ads.map((ad) =>
      ad && typeof ad === 'object' && !('shows_product' in ad) ? { ...ad, shows_product: true } : ad,
    ),
  }
  const parsed = StoredRoundPlan.safeParse(normalized)
  return parsed.success ? parsed.data : null
}

/** The refine editor's answer: the instruction for the image editing model, the summary, and pinned only. */
export const RefinePlanAnswer = z.object({ instruction: z.string(), summary: z.string(), pinned_only: z.boolean() })
export type RefinePlanAnswer = z.infer<typeof RefinePlanAnswer>

/** The reference reader's answer: why, whether the picture is an ad, and the kind it is or comes closest to. */
export const ReferenceReadAnswer = z.object({ why: z.string(), is_ad: z.boolean(), kind: AdKind })
export type ReferenceReadAnswer = z.infer<typeof ReferenceReadAnswer>

/** One element of a layer plan, as the planner lists them, front to back. */
const PlanElement = z.object({
  id: z.string(),
  kind: PartKind,
  name: z.string(),
  content: z.string(),
  text_lines: z.array(z.string()),
  box: z.object({ x_min: GridPoint, y_min: GridPoint, x_max: GridPoint, y_max: GridPoint }),
  shadow: PartShadow,
  group: z.string().nullable(),
  ming_layer: z.number().int().min(1).max(6),
})

/** The layer planner's answer: the ad type, the elements, the layer split's prompt, the notes and the design's name. */
export const LayerPlanAnswer = z.object({
  ad_type: z.enum(['photographic', 'graphical', 'composite']),
  elements: z.array(PlanElement).min(1),
  prompt: z.string(),
  notes: z.array(z.string()),
  design_name: z.string(),
})
export type LayerPlanAnswer = z.infer<typeof LayerPlanAnswer>

/** The layer planner's answer with the product note: also the product's element, or null when the ad doesn't show it. */
export const ProductLayerPlanAnswer = LayerPlanAnswer.extend({ product_element: z.string().nullable() })
export type ProductLayerPlanAnswer = z.infer<typeof ProductLayerPlanAnswer>

/** One text block as the reading gives it back. */
const ReadBlock = z.object({
  id: z.string(),
  text: z.string(),
  corrections: z.array(z.string()),
  lettering: z.enum(['font', 'custom']),
  style: z.enum(['sans-serif', 'serif', 'slab-serif', 'script', 'display', 'monospace']),
  italic: z.boolean(),
  rounded: z.boolean(),
  mixed_styles: z.boolean(),
  mixed_note: z.string(),
})

/** The reading's answer: each text block of the ad as the advertiser intended it, and how it is lettered. */
export const ReadingAnswer = z.object({ blocks: z.array(ReadBlock) })
export type ReadingAnswer = z.infer<typeof ReadingAnswer>

/** The answer each of the flow's text calls is asked for. */
export const FLOW_ANSWERS = {
  roundPlan: RoundPlanAnswer,
  refinePlan: RefinePlanAnswer,
  referenceRead: ReferenceReadAnswer,
  layerPlan: LayerPlanAnswer,
  productLayerPlan: ProductLayerPlanAnswer,
  reading: ReadingAnswer,
} as const

/** Whether the AI is offered `size`: its ratio is from 1:3 to 3:1. */
export function isAiSize(size: { width: number; height: number }): boolean {
  const ratio = size.width / size.height
  return ratio <= AI_RATIO_LIMIT && ratio >= 1 / AI_RATIO_LIMIT
}

/** A job of the AI feature `kind` with `input` as its contract reads it; throws on an input it refuses. */
export function parseFeatureJob(kind: AiFeature, input: unknown): AiFeatureInput {
  return { kind, input: AI_FEATURE_INPUTS[kind].parse(input) } as AiFeatureInput
}

/** A brief's title: its first line, trimmed, cut to `BRIEF_TITLE_LENGTH` characters with "…". */
export function briefTitle(words: string): string {
  const line = words.trim().split('\n')[0]?.trim() ?? ''
  return line.length > BRIEF_TITLE_LENGTH ? `${line.slice(0, BRIEF_TITLE_LENGTH - 1).trimEnd()}…` : line
}

/** An answer as the JSON schema a text call sends as its strict response format. */
export function answerSchema(answer: z.ZodType): Record<string, unknown> {
  const schema: Record<string, unknown> = { ...z.toJSONSchema(answer) }
  delete schema.$schema
  return schema
}

/**
 * The id of the picture layer of the AI frame `frameId`: any tab finds it from the frame's id alone, since the API
 * keeps the frame's id and not the layer's.
 */
export function pictureLayerOf(frameId: string): string {
  return `${frameId}-picture`
}

/**
 * A new design holding one brief and nothing else, as the brand home makes it: its section, titled with the brief's
 * first line, around its frames in a row FRAME_GAP apart from the page's top left, each named by `draftName` and
 * holding one picture layer that fills it in WAITING_FILL until its picture arrives. The frames and layers are the
 * ids the round is started with.
 */
export function briefDesignOf(
  meta: DesignMeta,
  brief: {
    sectionId: string
    frames: readonly AiFrameTarget[]
    words: string
    size: { width: number; height: number }
    /** Each draft's name, by its place from 0. */
    draftName: (n: number) => string
  },
): DesignInput {
  const { width, height } = brief.size
  const frames = brief.frames.map(({ frameId }, n) => [
    frameId,
    {
      pageId: 'p1',
      name: brief.draftName(n),
      width,
      height,
      x: n * (width + FRAME_GAP),
      y: 0,
      fills: NEW_FRAME_FILLS,
      order: `a${n}`,
      sectionId: brief.sectionId,
    },
  ])
  const nodes = brief.frames.map(({ frameId, pictureLayerId }) => [
    pictureLayerId,
    {
      type: 'graphic',
      parentId: frameId,
      link: pictureLayerId,
      index: 'a0',
      name: PICTURE_NAME,
      props: { x: 0, y: 0, width, height, shape: { kind: 'rect' }, fills: [WAITING_FILL] },
    },
  ])
  return {
    meta,
    pages: { p1: { name: 'Page 1', order: 'a0' } },
    frames: Object.fromEntries(frames),
    nodes: Object.fromEntries(nodes),
    sections: { [brief.sectionId]: { pageId: 'p1', title: briefTitle(brief.words), order: 'a0' } },
  }
}

/** A round's section, frame and picture layer ids, made with `newId` (ADR-0015). */
export function planRound(newId: () => string): RoundPlan {
  const frames = Array.from({ length: ROUND_DRAFTS }, () => {
    const frameId = newId()
    return { frameId, pictureLayerId: pictureLayerOf(frameId) }
  })
  return { sectionId: newId(), frames }
}

/**
 * `design` with frame `frameId`'s picture layer showing picture `assetId`, as the arrival of the frame's draft
 * writes it: an image fill that fills the layer. Null when the frame has no picture layer that still waits, in
 * WAITING_FILL alone, as once a tab wrote a picture or a person changed the layer.
 */
export function withDraftShown(design: Design, frameId: string, assetId: string): Design | null {
  const layerId = pictureLayerOf(frameId)
  const layer = design.nodes[layerId]
  if (layer?.type !== 'graphic' || layer.parentId !== frameId) return null
  const [only, ...more] = layer.props.fills
  if (more.length > 0 || only?.type !== 'solid' || only.color !== WAITING_FILL.color) return null
  const shown: Layer = {
    ...layer,
    props: { ...layer.props, fills: [{ type: 'image', assetId, fit: 'fill', opacity: 1 }] },
  }
  return { ...design, nodes: { ...design.nodes, [layerId]: shown } }
}
