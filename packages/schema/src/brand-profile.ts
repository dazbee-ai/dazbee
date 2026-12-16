// The brand profile and the brand scan that writes it: what the AI knows about a brand in words, as the profile
// call answers it and as the brand kit keeps it, each field the scan's text and the person's edit; and a scan as the
// kit page and agents start it and read its progress.
import { z } from 'zod'

import { AiJobRefusal } from './ai.ts'
import { MAX_URL_LENGTH } from './api.ts'
import { BrandScanProgress } from './brand-scan-progress.ts'
import { BrandStyle } from './brand-style.ts'

/** What a brand sells, by kind: things you hold, software, or a service. */
export const PRODUCT_KINDS = ['physical', 'software', 'service'] as const

export const ProductKind = z.enum(PRODUCT_KINDS)
export type ProductKind = z.infer<typeof ProductKind>

/** The most characters of each text field of a profile, and of each item of its lists. */
export const PROFILE_TEXT_LIMITS = {
  oneLine: 300,
  audience: 1000,
  positioning: 1000,
  voice: 2000,
  look: 1500,
  loudness: 600,
  item: 300,
  name: 120,
  adKindLook: 600,
  adKindWhen: 400,
} as const

/** The most items of each list field of a profile. */
export const PROFILE_LIST_LIMITS = {
  pains: 8,
  productLines: 12,
  offersSeen: 10,
  adKinds: 6,
  dos: 10,
  donts: 10,
  devices: 10,
  finishWords: 8,
} as const

/**
 * The brand profile call's answer, as its prompt asks for it: the brand in one line, its audience and their pains,
 * its positioning, its product lines by name and kind, the offers seen, its voice and look, the kinds of ad it runs,
 * the do's and don'ts, how loud its ads are, its recurring devices and the words for its finish. A model's answer
 * has no length limits; they are kept when it is stored.
 */
export const BrandProfileAnswer = z.object({
  one_line: z.string(),
  audience: z.string(),
  pains: z.array(z.string()),
  positioning: z.string(),
  product_lines: z.array(z.object({ name: z.string(), kind: ProductKind })),
  offers_seen: z.array(z.string()),
  voice: z.string(),
  look: z.string(),
  ad_kinds: z.array(z.object({ name: z.string(), look: z.string(), when: z.string() })),
  dos: z.array(z.string()),
  donts: z.array(z.string()),
  loudness: z.string(),
  devices: z.array(z.string()),
  finish_words: z.array(z.string()),
})
export type BrandProfileAnswer = z.infer<typeof BrandProfileAnswer>

/** A short text of a profile. */
const ProfileText = (max: number) => z.string().max(max)

/** A list of short texts of a profile. */
const ProfileList = (items: number) => z.array(ProfileText(PROFILE_TEXT_LIMITS.item)).max(items)

/** One product line: its name and its kind, with no looks, products or prices. */
export const ProductLine = z.object({ name: ProfileText(PROFILE_TEXT_LIMITS.name), kind: ProductKind })
export type ProductLine = z.infer<typeof ProductLine>

/** One kind of ad a brand runs: its name, how it looks and when the brand uses it. */
export const AdKindNote = z.object({
  name: ProfileText(PROFILE_TEXT_LIMITS.name),
  look: ProfileText(PROFILE_TEXT_LIMITS.adKindLook),
  when: ProfileText(PROFILE_TEXT_LIMITS.adKindWhen),
})
export type AdKindNote = z.infer<typeof AdKindNote>

/** A profile field: the text the latest scan found, and the person's edit, which every read prefers, if any. */
const ProfileField = <T extends z.ZodType>(value: T) => z.object({ scanned: value, edited: value.optional() })

/** Each profile field's contract: what its scanned text and its edit may hold. */
export const PROFILE_VALUES = {
  oneLine: ProfileText(PROFILE_TEXT_LIMITS.oneLine),
  audience: ProfileText(PROFILE_TEXT_LIMITS.audience),
  pains: ProfileList(PROFILE_LIST_LIMITS.pains),
  positioning: ProfileText(PROFILE_TEXT_LIMITS.positioning),
  productLines: z.array(ProductLine).max(PROFILE_LIST_LIMITS.productLines),
  offersSeen: ProfileList(PROFILE_LIST_LIMITS.offersSeen),
  voice: ProfileText(PROFILE_TEXT_LIMITS.voice),
  look: ProfileText(PROFILE_TEXT_LIMITS.look),
  adKinds: z.array(AdKindNote).max(PROFILE_LIST_LIMITS.adKinds),
  dos: ProfileList(PROFILE_LIST_LIMITS.dos),
  donts: ProfileList(PROFILE_LIST_LIMITS.donts),
  loudness: ProfileText(PROFILE_TEXT_LIMITS.loudness),
  devices: ProfileList(PROFILE_LIST_LIMITS.devices),
  finishWords: ProfileList(PROFILE_LIST_LIMITS.finishWords),
}

/** The brand profile as the brand kit keeps it: each field's scanned text and edit, and when it was last scanned. */
export const BrandProfile = z.object({
  oneLine: ProfileField(PROFILE_VALUES.oneLine),
  audience: ProfileField(PROFILE_VALUES.audience),
  pains: ProfileField(PROFILE_VALUES.pains),
  positioning: ProfileField(PROFILE_VALUES.positioning),
  productLines: ProfileField(PROFILE_VALUES.productLines),
  offersSeen: ProfileField(PROFILE_VALUES.offersSeen),
  voice: ProfileField(PROFILE_VALUES.voice),
  look: ProfileField(PROFILE_VALUES.look),
  adKinds: ProfileField(PROFILE_VALUES.adKinds),
  dos: ProfileField(PROFILE_VALUES.dos),
  donts: ProfileField(PROFILE_VALUES.donts),
  loudness: ProfileField(PROFILE_VALUES.loudness),
  devices: ProfileField(PROFILE_VALUES.devices),
  finishWords: ProfileField(PROFILE_VALUES.finishWords),
  /** How the brand's own ads look, read from their pictures; none until a scan or a rebuild reads one. */
  style: BrandStyle.optional(),
  scannedAt: z.iso.datetime(),
})
export type BrandProfile = z.infer<typeof BrandProfile>

/** The profile's fields, in the order the profile call answers them. */
export const PROFILE_FIELDS = Object.keys(PROFILE_VALUES) as (keyof typeof PROFILE_VALUES)[]

/** The name of a profile field, as a route names the field it edits. */
export const ProfileFieldName = z.enum(
  PROFILE_FIELDS as [keyof typeof PROFILE_VALUES, ...(keyof typeof PROFILE_VALUES)[]],
)
export type ProfileFieldName = z.infer<typeof ProfileFieldName>

/** A profile field's value as a person's edit sends it; checked against the field's own contract when stored. */
export const EditProfileField = z.object({ value: z.unknown() })
export type EditProfileField = z.infer<typeof EditProfileField>

/** The value of a profile field: the person's edit when there is one, else the scanned text. */
export type ProfileValue<F extends ProfileFieldName> = BrandProfile[F]['scanned']

/**
 * The stages of a brand scan, in order: the site read, its ads, posts and LinkedIn ads found, the past ads read, their
 * designs found and grouped into looks, then the brand core written.
 */
export const BRAND_SCAN_STAGES = ['site', 'ads', 'reads', 'looks', 'core'] as const

export const BrandScanStage = z.enum(BRAND_SCAN_STAGES)
export type BrandScanStage = z.infer<typeof BrandScanStage>

/**
 * The place of each call of a brand scan in its job: the site, the Facebook page search, the LinkedIn ads, the page's
 * ads, the Instagram posts, the shop read, which no stage waits on, then the screens of the items collected and the
 * full reads of those kept, the families of the designs read, then the group of the designs into looks, the sorting
 * of each design into one, each look's card, and the brand core. The profile and the style are no longer made: stored
 * jobs hold them at their places, as they hold other calls at places 6 to 29.
 */
export const BRAND_SCAN_CALL = {
  site: 0,
  profile: 1,
  pageSearch: 2,
  linkedinAds: 3,
  pageAds: 4,
  posts: 5,
  shop: 13,
  style: 30,
  screens: 40,
  fullReads: 50,
  families: 110,
  looksGroup: 111,
  looksAssigns: 112,
  lookCards: 132,
  core: 140,
} as const

/** The most items a scan screens: the paid ads first, then the newest posts. */
export const MAX_SCREENED = 240

/** The most items a scan reads in full. */
export const MAX_FULL_READS = 180

/** The places of the screen calls, 24 items a call. */
export const SCREEN_CALL_INDEXES: readonly number[] = Array.from({ length: 10 }, (_, i) => BRAND_SCAN_CALL.screens + i)

/** The places of the full read calls, 3 items a call. */
export const FULL_READ_CALL_INDEXES: readonly number[] = Array.from(
  { length: 60 },
  (_, i) => BRAND_SCAN_CALL.fullReads + i,
)

/** The places of the calls that sort the designs into looks, 12 designs a call. */
export const LOOKS_ASSIGN_CALL_INDEXES: readonly number[] = Array.from(
  { length: 20 },
  (_, i) => BRAND_SCAN_CALL.looksAssigns + i,
)

/** The places of the card calls, one a look, as many as a kit's most looks. */
export const LOOK_CARD_CALL_INDEXES: readonly number[] = Array.from(
  { length: 5 },
  (_, i) => BRAND_SCAN_CALL.lookCards + i,
)

/** The calls each stage of a brand scan may make, by their place in the job. */
export const BRAND_SCAN_STAGE_CALLS: Readonly<Record<BrandScanStage, readonly number[]>> = {
  site: [BRAND_SCAN_CALL.site],
  ads: [
    BRAND_SCAN_CALL.pageSearch,
    BRAND_SCAN_CALL.linkedinAds,
    BRAND_SCAN_CALL.pageAds,
    BRAND_SCAN_CALL.posts,
    ...SCREEN_CALL_INDEXES,
  ],
  reads: [...FULL_READ_CALL_INDEXES],
  looks: [
    BRAND_SCAN_CALL.families,
    BRAND_SCAN_CALL.looksGroup,
    ...LOOKS_ASSIGN_CALL_INDEXES,
    ...LOOK_CARD_CALL_INDEXES,
  ],
  core: [BRAND_SCAN_CALL.core],
}

/** Where a stage of a scan is. */
export const BrandScanStageState = z.enum(['waiting', 'running', 'done', 'failed'])
export type BrandScanStageState = z.infer<typeof BrandScanStageState>

/**
 * Where a brand's scan is: scanning is off (Dazbee has no scraper keys), the brand was never scanned, or its latest
 * scan is waiting, running, done or failed.
 */
export const BRAND_SCAN_STATES = ['off', 'none', 'waiting', 'running', 'done', 'failed'] as const

export const BrandScanState = z.enum(BRAND_SCAN_STATES)
export type BrandScanState = z.infer<typeof BrandScanState>

/** Why a scan failed: the website couldn't be read, or something else went wrong. */
export const BrandScanFailure = z.enum(['site', 'other'])
export type BrandScanFailure = z.infer<typeof BrandScanFailure>

/**
 * A brand's latest scan as the kit page and agents read it: its state, its job, each stage's state, how far it has got
 * as its page plays it (null before it reported any), why it failed, when it was asked for and ended, and when the
 * next scan may start (null when one may start now, or never while scanning is off).
 */
export const BrandScanStatus = z.object({
  state: BrandScanState,
  job: z.string().nullable(),
  stages: z.array(z.object({ stage: BrandScanStage, state: BrandScanStageState })),
  progress: BrandScanProgress.nullable(),
  failure: BrandScanFailure.nullable(),
  createdAt: z.iso.datetime().nullable(),
  endedAt: z.iso.datetime().nullable(),
  nextAt: z.iso.datetime().nullable(),
})
export type BrandScanStatus = z.infer<typeof BrandScanStatus>

/** Starts a scan of the brand's website; a website given, such as example.com, is saved as the brand's website first. */
export const StartBrandScan = z.object({ website: z.string().trim().min(1).max(MAX_URL_LENGTH).optional() })
export type StartBrandScan = z.infer<typeof StartBrandScan>

/**
 * Why a scan wasn't started: scanning is off, the brand has no website, it was scanned today or its workspace scanned
 * as many brands as it may today, its looks are being rebuilt, or saving its AI job was refused.
 */
export const BrandScanRefusal = z.union([
  z.enum(['off', 'no-website', 'brand-limit', 'workspace-limit', 'busy']),
  AiJobRefusal,
])
export type BrandScanRefusal = z.infer<typeof BrandScanRefusal>

/** A refused scan as the API answers it: why, in a sentence and as a refusal, and when the next may start. */
export const BrandScanRefused = z.object({
  error: z.string(),
  refusal: BrandScanRefusal,
  nextAt: z.iso.datetime().nullable(),
})
export type BrandScanRefused = z.infer<typeof BrandScanRefused>

/** Sets the brand's website, such as example.com, without scanning it. */
export const SetBrandWebsite = z.object({ website: z.string().trim().min(1).max(MAX_URL_LENGTH) })
export type SetBrandWebsite = z.infer<typeof SetBrandWebsite>

/** The brand's website as it is saved. */
export const BrandWebsite = z.object({ website: z.string() })
export type BrandWebsite = z.infer<typeof BrandWebsite>

/** A profile field's value: the person's edit when there is one, else the latest scanned text. */
export function profileValue<F extends ProfileFieldName>(profile: BrandProfile, field: F): ProfileValue<F> {
  const { scanned, edited } = profile[field]
  return (edited ?? scanned) as ProfileValue<F>
}

/**
 * The profile with the person's `value` as the field's edit, or with its edit dropped when `value` is undefined or the
 * same as the scanned text; `value` is checked against the field's contract first, and a value it refuses gives null.
 */
export function profileWithEdit(profile: BrandProfile, field: ProfileFieldName, value: unknown): BrandProfile | null {
  const { scanned } = profile[field]
  if (value === undefined) return { ...profile, [field]: { scanned } }
  const parsed = PROFILE_VALUES[field].safeParse(value)
  if (!parsed.success) return null
  const same = JSON.stringify(parsed.data) === JSON.stringify(scanned)
  return { ...profile, [field]: same ? { scanned } : { scanned, edited: parsed.data } }
}

/**
 * The profile a scan's answer makes of the profile `before`: every field's scanned text new, each edit kept, and the
 * scan's `style`, or the one before when the scan read none.
 */
export function scannedProfile(
  answer: BrandProfileAnswer,
  before: BrandProfile | null,
  at: Date,
  style: BrandStyle | null = null,
): BrandProfile {
  const list = (items: string[], max: number) =>
    items.map((item) => clipText(item, PROFILE_TEXT_LIMITS.item)).slice(0, max)
  const scanned = {
    oneLine: clipText(answer.one_line, PROFILE_TEXT_LIMITS.oneLine),
    audience: clipText(answer.audience, PROFILE_TEXT_LIMITS.audience),
    pains: list(answer.pains, PROFILE_LIST_LIMITS.pains),
    positioning: clipText(answer.positioning, PROFILE_TEXT_LIMITS.positioning),
    productLines: answer.product_lines
      .map((line) => ({ name: clipText(line.name, PROFILE_TEXT_LIMITS.name), kind: line.kind }))
      .slice(0, PROFILE_LIST_LIMITS.productLines),
    offersSeen: list(answer.offers_seen, PROFILE_LIST_LIMITS.offersSeen),
    voice: clipText(answer.voice, PROFILE_TEXT_LIMITS.voice),
    look: clipText(answer.look, PROFILE_TEXT_LIMITS.look),
    adKinds: answer.ad_kinds
      .map((kind) => ({
        name: clipText(kind.name, PROFILE_TEXT_LIMITS.name),
        look: clipText(kind.look, PROFILE_TEXT_LIMITS.adKindLook),
        when: clipText(kind.when, PROFILE_TEXT_LIMITS.adKindWhen),
      }))
      .slice(0, PROFILE_LIST_LIMITS.adKinds),
    dos: list(answer.dos, PROFILE_LIST_LIMITS.dos),
    donts: list(answer.donts, PROFILE_LIST_LIMITS.donts),
    loudness: clipText(answer.loudness, PROFILE_TEXT_LIMITS.loudness),
    devices: list(answer.devices, PROFILE_LIST_LIMITS.devices),
    finishWords: list(answer.finish_words, PROFILE_LIST_LIMITS.finishWords),
  }
  const fields = Object.fromEntries(
    Object.entries(scanned).map(([name, value]) => {
      const edited = before?.[name as ProfileFieldName].edited
      return [name, edited === undefined ? { scanned: value } : { scanned: value, edited }]
    }),
  )
  const kept = style ?? before?.style
  return BrandProfile.parse({ ...fields, ...(kept ? { style: kept } : {}), scannedAt: at.toISOString() })
}

/** `text` trimmed and cut to at most `max` characters, at a whole code point. */
export function clipText(text: string, max: number): string {
  const trimmed = text.trim()
  if (trimmed.length <= max) return trimmed
  return Array.from(trimmed.slice(0, max))
    .join('')
    .replace(/[\uD800-\uDBFF]$/, '')
    .trimEnd()
}
