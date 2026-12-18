// The brand scan's tests' fixtures: the two recorded brands, Sleepy Owl and Rocketlane, their sites standing in for
// their own, a seller answering every call from their recorded scan, and the scan run end to end by the feature
// runner, against Postgres. Imported by tests only.
import { existsSync, readdirSync, readFileSync } from 'node:fs'

import { and, asc, eq } from 'drizzle-orm'
import { afterAll, beforeAll } from 'vitest'

import { aiPrices, brandKits, fontFaces, newId, pastAds } from '@dazbee/db'
import { loadCanvasKit } from '@dazbee/renderer/node'
import type { BrandScanInput, UsageUnit } from '@dazbee/schema'

import type { PictureFiles } from '../call.ts'
import { PUBLIC_ADDRESS, type TestSites, testSites } from '../outside/test-sites.ts'
import type { RecordedCall } from '../sellers/recording.ts'
import { type SellerAdapter, SellerError, type SellerOutput, type SellerRequest, useSeller } from '../sellers/seller.ts'
import { db, memoryFiles, newSeller, pngOf } from '../test-ai.ts'
import { type FlowWorkspace, runFlow, saveFlow } from './test-features.ts'
import type { FeatureRun } from './types.ts'

/** The two recorded brands' keys. */
export type Brand = 'sleepyowl' | 'rocketlane'

/** A recorded Firecrawl page, as a test changes it. */
export type Page = { branding: Record<string, unknown>; metadata: Record<string, unknown> } & Record<string, unknown>

/**
 * Each AI function's output, or how to answer a request with it, by its name, or by its name and the call's place
 * (`ad-library#4`), which wins, for a seller to answer with in place of the recorded one.
 */
export type Answers = Partial<Record<string, SellerOutput | 'fail' | ((request: SellerRequest) => SellerOutput)>>

/** The two recorded brands: their names, websites and where their logos are served. */
export const BRANDS = {
  sleepyowl: {
    name: 'Sleepy Owl',
    website: 'https://sleepyowl.co',
    logo: {
      host: 'sleepyowl.co',
      path: '/cdn/shop/files/logo_107a2c0c-7f30-46ef-b852-05b27807f310_110x.png?v=1629351406',
    },
  },
  rocketlane: {
    name: 'Rocketlane',
    website: 'https://www.rocketlane.com',
    logo: { host: 'cdn.prod.website-files.com', path: '/6360d3edc696260ba2aecbc7/637615eae7b1c63dd172c518_logo.svg' },
  },
} as const satisfies Record<Brand, unknown>

/** A logo as a site serves it: an SVG file. */
export const LOGO_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 40"><rect width="120" height="40"/></svg>'

/** The recorded scan's calls, by brand and AI function. */
const RECORDED = new URL('./fixtures/brand-scan/', import.meta.url)

/** A price for each unit the recorded calls report: US$1 a million each. */
const PRICES = (
  [
    'seller-credit',
    'input-token',
    'cached-input-token',
    'cache-write-input-token',
    'output-token',
  ] satisfies UsageUnit[]
).map((unit) => ({ unit, pricePerMillion: 1_000_000n }))

/** The keys a scraper's answer names a picture's link by. */
const PICTURE_KEYS = new Set(['image', 'original_image_url', 'resized_image_url', 'display_uri', 'url'])

/** The answers of the functions no recorded scan made, made up from each request. */
const MADE_UP: Partial<Record<string, (request: SellerRequest) => SellerOutput>> = {
  screen: screenAnswer(),
  'full-read': fullReadAnswer,
  'design-families': familiesAnswer(),
  'looks-group': groupAnswer,
  'looks-assign': assignAnswer,
  'look-card': cardAnswer,
  'brand-core': () => ({ kind: 'text', text: '', json: coreAnswer() }),
}

let sites: TestSites

beforeAll(async () => {
  sites = await testSites()
  const png = await pngOf(110, 40, [23, 116, 255, 255])
  sites.resolveTo(BRANDS.sleepyowl.logo.host, [PUBLIC_ADDRESS])
  sites.serve(BRANDS.sleepyowl.logo.host, BRANDS.sleepyowl.logo.path, (_request, response) =>
    response.writeHead(200, { 'content-type': 'image/png' }).end(png),
  )
  sites.resolveTo(BRANDS.rocketlane.logo.host, [PUBLIC_ADDRESS])
  sites.serve(BRANDS.rocketlane.logo.host, BRANDS.rocketlane.logo.path, (_request, response) =>
    response.writeHead(200, { 'content-type': 'image/svg+xml' }).end(LOGO_SVG),
  )
  // Every picture the recorded ads and posts link to, each a small picture of its own using one shared surface.
  const ck = await loadCanvasKit()
  const surface = ck.MakeSurface(8, 8)
  if (!surface) throw new Error('no surface')
  const paint = new ck.Paint()
  const canvas = surface.getCanvas()
  const rect = ck.XYWHRect(0, 0, 8, 8)
  let made = 0
  try {
    for (const brand of Object.keys(BRANDS) as Brand[]) {
      for (const fn of ['ad-library', 'linkedin-ads', 'posts']) {
        for (const call of recordedCalls(brand, fn)) {
          if (call.output.kind !== 'text') continue
          for (const link of pictureLinks(call.output.json)) {
            const url = new URL(link)
            made++
            paint.setColor(ck.Color(made % 256, Math.floor(made / 256), 90, 1))
            canvas.clear(ck.TRANSPARENT)
            canvas.drawRect(rect, paint)
            const snap = surface.makeImageSnapshot()
            const picture = snap.encodeToBytes()
            snap.delete()
            if (!picture) throw new Error('no PNG')
            sites.resolveTo(url.hostname, [PUBLIC_ADDRESS])
            sites.serve(url.hostname, `${url.pathname}${url.search}`, (_request, response) =>
              response.writeHead(200, { 'content-type': 'image/png' }).end(picture),
            )
          }
        }
      }
    }
  } finally {
    paint.delete()
    surface.dispose()
  }
})
afterAll(() => sites.close())

/**
 * Runs a scan of `brand`'s website for `who`, or the next attempt of its saved scan `job`, answered from its recording,
 * each function in `answers` as it says, aborted by `signal`; the job, how it ended, and the requests its seller was
 * sent.
 */
export async function scan(
  who: FlowWorkspace,
  brand: Brand,
  answers: Answers = {},
  {
    files = memoryFiles(),
    onCall,
    job: saved,
    signal,
    outside = sites.settings,
  }: {
    files?: PictureFiles
    onCall?: (fn: string) => Promise<void>
    job?: string
    signal?: AbortSignal
    outside?: TestSites['settings']
  } = {},
) {
  const requests: SellerRequest[] = []
  const seller = await recordedSeller(brand, answers, async (request) => {
    requests.push(request)
    await onCall?.(request.call.function)
  })
  const input: BrandScanInput = { brandId: who.brand, name: BRANDS[brand].name, website: BRANDS[brand].website }
  const job = saved ?? (await saveFlow(who, { kind: 'brand-scan', input }))
  const ended = await runFlow(job, { db, files, sellers: [seller.seller], outside }, signal)
  return { job, ended, requests }
}

/**
 * Runs a kit rebuild of `who`'s brand, each call answered as a scan of `brand` was, each function in `answers` as it
 * says, `onCall` run before each answer; the job, how it ended, and the requests its seller was sent.
 */
export async function rebuild(
  who: FlowWorkspace,
  brand: Brand,
  answers: Answers = {},
  { files = memoryFiles(), onCall }: { files?: PictureFiles; onCall?: (fn: string) => Promise<void> } = {},
) {
  const requests: SellerRequest[] = []
  const seller = await recordedSeller(brand, answers, async (request) => {
    requests.push(request)
    await onCall?.(request.call.function)
  })
  const job = await saveFlow(who, { kind: 'kit-rebuild', input: { brandId: who.brand } })
  const ended = await runFlow(job, { db, files, sellers: [seller.seller], outside: sites.settings })
  return { job, ended, requests }
}

/** A run of a feature as `who`'s workspace, outside any job's calls, for calling a feature's helpers directly. */
export function runOf(who: FlowWorkspace): FeatureRun {
  return { db, job: newId(), files: memoryFiles(), workspace: who.workspace, outside: sites.settings }
}

/** The recorded site of `brand`, its page changed by `change`, as the site scrape's answer. */
export function siteWith(brand: Brand, change: (page: Page) => Page): Answers {
  const site = recordedOutput(brand, 'site-scrape')
  if (site.kind !== 'text') throw new Error('the site is text')
  return { 'site-scrape': { ...site, json: change(site.json as Page) } }
}

const recordedCache = new Map<string, RecordedCall[]>()

/** The recorded calls of `fn` in the scan of `brand`, in their order (cached per process). */
export function recordedCalls(brand: Brand, fn: string): RecordedCall[] {
  const key = `${brand}:${fn}`
  const hit = recordedCache.get(key)
  if (hit) return hit
  const dir = new URL(`${fn}/`, RECORDED)
  const calls: RecordedCall[] = []
  if (existsSync(dir)) {
    for (const preset of readdirSync(dir)) {
      for (const folder of readdirSync(new URL(`${preset}/`, dir))) {
        const call = JSON.parse(readFileSync(new URL(`${preset}/${folder}/call.json`, dir), 'utf8')) as RecordedCall
        if (call.job === `recorded-${brand}`) calls.push(call)
      }
    }
  }
  calls.sort((a, b) => a.callIndex - b.callIndex)
  recordedCache.set(key, calls)
  return calls
}

/** The recorded output of `fn` in the scan of `brand`, at its place `index` or its first, which holds no pictures. */
export function recordedOutput(brand: Brand, fn: string, index?: number): SellerOutput & { kind: 'text' } {
  const call = recordedCalls(brand, fn).find((each) => index === undefined || each.callIndex === index)
  if (!call) throw new Error(`no recording of ${fn} for ${brand}`)
  if (call.output.kind !== 'text') throw new Error(`the recording of ${fn} holds pictures`)
  return call.output
}

/** Adds `families` to the brand's own fonts, one regular face each. */
export async function uploadFonts(who: FlowWorkspace, families: string[]): Promise<void> {
  for (const family of families) {
    await db.insert(fontFaces).values({
      id: newId(),
      workspaceId: who.workspace,
      brandId: who.brand,
      source: 'upload',
      family,
      weight: 400,
      style: 'normal',
      sha256: newId(),
      byteSize: 1000,
    })
  }
}

/** What the scans wrote beside the brand's kit: its brand core and looks, its unmatched fonts and its accounts. */
export async function besideKit(who: FlowWorkspace) {
  const [row] = await db
    .select({ looks: brandKits.looks, unmatchedFonts: brandKits.unmatchedFonts, accounts: brandKits.accounts })
    .from(brandKits)
    .where(and(eq(brandKits.brandId, who.brand), eq(brandKits.workspaceId, who.workspace)))
  return { looks: row?.looks ?? null, unmatchedFonts: row?.unmatchedFonts ?? [], accounts: row?.accounts ?? null }
}

/**
 * A seller that answers each call as the recorded scan of `brand` did at its place, or as `answers` says, as a seller
 * making it would: priced, never marked replayed. A call the recording doesn't hold fails.
 */
async function recordedSeller(
  brand: Brand,
  answers: Answers,
  onCall: (request: SellerRequest) => Promise<void>,
): Promise<SellerAdapter> {
  const seller = newSeller(brand)
  const adapter: SellerAdapter = {
    seller,
    async call(request: SellerRequest) {
      const { function: fn, index } = request.call
      await onCall(request)
      const recorded = recordedCalls(brand, fn).find((call) => call.callIndex === index)
      const given = answers[`${fn}#${index}`] ?? answers[fn] ?? recorded?.output ?? MADE_UP[fn]
      const answer = typeof given === 'function' ? given(request) : given
      if (answer === 'fail') throw new SellerError('refused', { status: 400 })
      if (!answer || answer.kind !== 'text')
        throw new SellerError(`no recording of ${fn} at ${index}`, { status: 404, code: 'not_recorded' })
      return { output: answer, usage: recorded?.usage ?? { 'seller-credit': 1 } }
    },
  }
  useSeller(adapter)
  const models = ['firecrawl-scrape-v2', 'scrapecreators-api', 'gpt-6-luna', 'gpt-6.1-terra']
  await db.insert(aiPrices).values(
    models.flatMap((model) =>
      PRICES.map((p) => ({
        seller,
        model,
        unit: p.unit,
        currency: 'USD',
        pricePerMillion: p.pricePerMillion,
        fee: 0,
      })),
    ),
  )
  return adapter
}

/** A brand core's answer, its one line `oneLine`. */
export function coreAnswer(oneLine = 'A made-up brand that sells made-up things') {
  return {
    one_line: oneLine,
    audience: 'People who buy made-up things',
    positioning: 'The only made-up brand',
    product_lines: [{ name: 'Made-up things', kind: 'physical' }],
    offers_seen: [],
    voice: {
      traits: ['plain'],
      how_it_writes: 'Short sentences',
      uses: ['made up'],
      never: ['hype'],
      own_lines: ['It is made up.'],
    },
    ad_voice: 'The same as its posts',
    logo: 'A black wordmark',
    brand_colours: [{ hex: '#000000', name: 'black' }],
  }
}

/**
 * A screen's answer to `request` that keeps each item `keep` says, given the item's label and number; by default it
 * keeps every item.
 */
export function screenAnswer(keep: (label: string, n: number) => boolean = () => true) {
  return (request: SellerRequest): SellerOutput => {
    const labels = request.input.kind === 'text' ? (request.input.labels ?? []) : []
    const items = labels.map((label, i) => ({
      n: i + 1,
      kind: 'own_design',
      keep: keep(label, i + 1),
      purpose: 'product benefit',
      shows_product: true,
      note: 'made up',
    }))
    return { kind: 'text', text: '', json: { items } }
  }
}

/** A full read's answer to `request`: each item read with its headline the key of the first picture it was sent. */
export function fullReadAnswer(request: SellerRequest): SellerOutput {
  if (request.input.kind !== 'text') return { kind: 'text', text: '', json: { items: [] } }
  const { labels = [], pictures } = request.input
  const items = labels.flatMap((label, i) => {
    const n = /^Item (\d+)\. /.exec(label)?.[1]
    return n ? [readOf(Number(n), pictures[i] ?? '')] : []
  })
  return { kind: 'text', text: '', json: { items } }
}

/** A families call's answer to any request: `families`, each its members' numbers; by default none. */
export function familiesAnswer(families: number[][] = []) {
  return (): SellerOutput => ({
    kind: 'text',
    text: '',
    json: { families: families.map((members) => ({ members, varies: ['colours'], note: 'made up' })) },
  })
}

/**
 * A group call's answer to `request`: its designs in two looks, those numbered odd in "Look A" and the even in "Look
 * B", each look's first three its examples.
 */
export function groupAnswer(request: SellerRequest): SellerOutput {
  const count = request.input.kind === 'text' ? (request.input.labels ?? []).length : 0
  const numbers = Array.from({ length: count }, (_, i) => i + 1)
  const look = (name: string, members: number[]) => ({
    name,
    what_makes_it: 'made up',
    tells_apart: 'made up',
    examples: members.slice(0, 3),
    members,
  })
  const styles = [
    look(
      'Look A',
      numbers.filter((n) => n % 2 === 1),
    ),
    look(
      'Look B',
      numbers.filter((n) => n % 2 === 0),
    ),
  ]
  return { kind: 'text', text: '', json: { styles, outliers: [] } }
}

/**
 * An assign call's answer to `request`: each design it sorts in "Look A" when numbered odd in the call, the look's
 * name in another case, else in "Look B", every one fitting clearly.
 */
export function assignAnswer(request: SellerRequest): SellerOutput {
  const labels = request.input.kind === 'text' ? (request.input.labels ?? []) : []
  const items = labels.flatMap((label) => {
    const n = Number(/^Item (\d+) to sort$/.exec(label)?.[1] ?? 0)
    return n > 0 ? [{ n, style: n % 2 === 1 ? 'look a' : 'Look B', fit: 3 }] : []
  })
  return { kind: 'text', text: '', json: { items } }
}

/**
 * A card call's answer to `request`: a made-up look card whose two layouts hold the designs it is shown, those numbered
 * odd in the call in the first, the others in the second.
 */
export function cardAnswer(request: SellerRequest): SellerOutput {
  const labels = request.input.kind === 'text' ? (request.input.labels ?? []) : []
  const numbers = labels.flatMap((label) => {
    const n = Number(/^Item (\d+) \(/.exec(label)?.[1] ?? 0)
    return n > 0 ? [n] : []
  })
  return { kind: 'text', text: '', json: madeUpCard(numbers) }
}

/** A made-up look card, its first layout of the designs `numbers` holds numbered odd, its second of the others. */
export function madeUpCard(numbers: readonly number[]) {
  const layout = (name: string, designs: number[]) => ({
    name,
    for_what: 'made up',
    designs,
    layout: 'made up',
    pieces: 'made up',
  })
  return {
    look: 'made up',
    used_for: 'made up',
    picture_kind: 'studio product photo',
    colour_source: 'the product',
    colour_recipe: { most_common: 'made up', items: 1, other_ways: [] },
    colour_sets: [],
    lettering: [],
    kinds: [
      layout(
        'Layout one',
        numbers.filter((n) => n % 2 === 1),
      ),
      layout(
        'Layout two',
        numbers.filter((n) => n % 2 === 0),
      ),
    ],
    devices: [],
    ad_parts: [],
    product: 'made up',
    imagery: 'made up',
    copy: { headline: 'made up', other_texts: 'made up', call_to_action: 'made up', examples: [] },
    logo: 'made up',
    carousel: 'made up',
    keep: [],
    avoid: [],
    image_description: 'made up',
  }
}

/** A made-up full read of the item numbered `n`, its headline `headline`. */
export function readOf(n: number, headline: string) {
  return {
    n,
    picture_kind: 'studio product photo',
    purpose: 'product benefit',
    backdrop: 'a flat blue backdrop',
    colours: [{ hex: '#1774FF', role: 'backdrop' }],
    colour_scheme: 'brand colours only',
    texts: [
      { role: 'headline', words: headline, lettering: 'bold sans', colour: 'white', size: 'large', place: 'top' },
    ],
    layout: 'the product in the middle, the headline above',
    devices: [],
    ad_parts: [],
    product: 'one pack',
    imagery: 'a studio shot',
    mood: 'calm',
    slides: { each: [], same_across: '' },
  }
}

/** Every link to a picture in a scraper's answer, as the ad libraries and Instagram name them. */
function pictureLinks(json: unknown): string[] {
  if (Array.isArray(json)) return json.flatMap(pictureLinks)
  if (!json || typeof json !== 'object') return []
  return Object.entries(json).flatMap(([key, value]) =>
    typeof value === 'string'
      ? PICTURE_KEYS.has(key) && value.startsWith('https://')
        ? [value]
        : []
      : pictureLinks(value),
  )
}

/** The requests a scan's seller was sent. */
export type Requests = Awaited<ReturnType<typeof scan>>['requests']

/** The text calls of `fn` a scan's seller was sent, in the order of their places. */
export function sent(requests: Requests, fn: 'screen' | 'full-read' | 'looks-assign') {
  return requests
    .filter((request) => request.call.function === fn)
    .sort((a, b) => a.call.index - b.call.index)
    .flatMap((request) => (request.input.kind === 'text' ? [request.input] : []))
}

/** The brand's past ads, from `source` or every place, the longest-running first. */
export async function pastAdsOf(who: FlowWorkspace, source?: 'meta' | 'instagram' | 'linkedin') {
  return db
    .select()
    .from(pastAds)
    .where(and(eq(pastAds.brandId, who.brand), source ? eq(pastAds.source, source) : undefined))
    .orderBy(asc(pastAds.startedAt), asc(pastAds.sourceId))
}
