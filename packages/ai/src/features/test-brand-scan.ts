// The brand scan's tests' fixtures: the two recorded brands, Sleepy Owl and Rocketlane, their sites standing in for
// their own, a seller answering every call from their recorded scan, and the scan run end to end by the feature
// runner, against Postgres. Imported by tests only.
import { readdirSync, readFileSync } from 'node:fs'

import { and, eq } from 'drizzle-orm'
import { afterAll, beforeAll } from 'vitest'

import { brandKits, fontFaces, newId } from '@dazbee/db'
import type { BrandScanInput, UsageUnit } from '@dazbee/schema'

import type { PictureFiles } from '../call.ts'
import { PUBLIC_ADDRESS, type TestSites, testSites } from '../outside/test-sites.ts'
import type { RecordedCall } from '../sellers/recording.ts'
import { type SellerAdapter, SellerError, type SellerOutput, type SellerRequest, useSeller } from '../sellers/seller.ts'
import { addPrices, db, memoryFiles, newSeller, pngOf } from '../test-ai.ts'
import { type FlowWorkspace, runFlow, saveFlow } from './test-features.ts'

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
} as const

export type Brand = keyof typeof BRANDS

/** The recorded scan's calls, by brand and AI function. */
const RECORDED = new URL('./fixtures/brand-scan/', import.meta.url)

/** A logo as a site serves it: an SVG file. */
export const LOGO_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 40"><rect width="120" height="40"/></svg>'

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

/** A recorded Firecrawl page, as a test changes it. */
export type Page = { branding: Record<string, unknown>; metadata: Record<string, unknown> } & Record<string, unknown>

/** Each AI function's recorded output, for a seller to answer with in its place. */
export type Answers = Partial<Record<string, SellerOutput | 'fail'>>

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
})
afterAll(() => sites.close())

/** Runs a scan of `brand`'s website for `who`, answered from its recording, each function in `answers` as it says. */
export async function scan(
  who: FlowWorkspace,
  brand: Brand,
  answers: Answers = {},
  { files = memoryFiles(), onCall }: { files?: PictureFiles; onCall?: (fn: string) => Promise<void> } = {},
) {
  const seller = await recordedSeller(brand, answers, onCall)
  const input: BrandScanInput = { brandId: who.brand, name: BRANDS[brand].name, website: BRANDS[brand].website }
  const job = await saveFlow(who, { kind: 'brand-scan', input })
  const ended = await runFlow(job, { db, files, sellers: [seller.seller], outside: sites.settings })
  return { job, ended }
}

/** The recorded site of `brand`, its page changed by `change`, as the site scrape's answer. */
export function siteWith(brand: Brand, change: (page: Page) => Page): Answers {
  const site = recordedOutput(brand, 'site-scrape')
  if (site.kind !== 'text') throw new Error('the site is text')
  return { 'site-scrape': { ...site, json: change(site.json as Page) } }
}

/**
 * A seller that answers each call as the recorded scan of `brand` did, or as `answers` says, as a seller making it
 * would: priced, never marked replayed.
 */
async function recordedSeller(
  brand: Brand,
  answers: Answers,
  onCall?: (fn: string) => Promise<void>,
): Promise<SellerAdapter> {
  const seller = newSeller(brand)
  const adapter: SellerAdapter = {
    seller,
    async call(request: SellerRequest) {
      const { function: fn } = request.call
      await onCall?.(fn)
      const answer = answers[fn] ?? recordedOutput(brand, fn)
      if (answer === 'fail') throw new SellerError('refused', { status: 400 })
      return { output: answer, usage: recordedCall(brand, fn).usage }
    },
  }
  useSeller(adapter)
  for (const model of ['firecrawl-scrape-v2', 'gpt-6.1-terra']) await addPrices(seller, model, PRICES)
  return adapter
}

/** The recorded call of `fn` in the scan of `brand`. */
function recordedCall(brand: Brand, fn: string): RecordedCall {
  const dir = new URL(`${fn}/`, RECORDED)
  for (const preset of readdirSync(dir)) {
    for (const folder of readdirSync(new URL(`${preset}/`, dir))) {
      const call = JSON.parse(readFileSync(new URL(`${preset}/${folder}/call.json`, dir), 'utf8')) as RecordedCall
      if (call.job === `recorded-${brand}`) return call
    }
  }
  throw new Error(`no recording of ${fn} for ${brand}`)
}

/** The recorded output of `fn` in the scan of `brand`, which holds no pictures. */
export function recordedOutput(brand: Brand, fn: string): SellerOutput {
  const { output } = recordedCall(brand, fn)
  if (output.kind !== 'text') throw new Error(`the recording of ${fn} holds pictures`)
  return output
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

/** What the scans wrote beside the brand's kit: its profile and its unmatched fonts. */
export async function besideKit(who: FlowWorkspace) {
  const [row] = await db
    .select({ profile: brandKits.profile, unmatchedFonts: brandKits.unmatchedFonts })
    .from(brandKits)
    .where(and(eq(brandKits.brandId, who.brand), eq(brandKits.workspaceId, who.workspace)))
  return { profile: row?.profile ?? null, unmatchedFonts: row?.unmatchedFonts ?? [] }
}
