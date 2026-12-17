// The brand scan's Products feed, run end to end by the feature runner against Postgres and a seller answering every
// call from a recorded scan: Sleepy Owl's site and Shopify shop, and The Whole Truth's shop pages read by Firecrawl.
// What the feed holds after a first scan, what a later scan adds and updates and what it leaves alone, and when no
// feed is made.
import { readdirSync, readFileSync } from 'node:fs'

import { and, asc, eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { aiCalls, aiJobs, assets, feedRows, feeds } from '@dazbee/db'
import { type BrandScanInput, PRODUCT_TAG, type UsageUnit } from '@dazbee/schema'

import { shopItemsOf } from '../functions/shop.ts'
import { PUBLIC_ADDRESS, type TestSites, testSites } from '../outside/test-sites.ts'
import type { ShopAnswer, ShopifyProduct } from '../sellers/firecrawl.ts'
import type { RecordedCall } from '../sellers/recording.ts'
import { type SellerAdapter, SellerError, type SellerOutput, useSeller } from '../sellers/seller.ts'
import { addPrices, db, memoryFiles, newSeller, pngOf } from '../test-ai.ts'
import { markProductsFeedDeleted, PRODUCT_COLUMNS } from './products-feed.ts'
import { type FlowWorkspace, flowWorkspace, runFlow, saveFlow } from './test-features.ts'

/** The recorded brands: their names and websites. */
const BRANDS = {
  sleepyowl: { name: 'Sleepy Owl', website: 'https://sleepyowl.co' },
  rocketlane: { name: 'Rocketlane', website: 'https://www.rocketlane.com' },
} as const

type Brand = keyof typeof BRANDS

/** The recorded scans' calls, by AI function. */
const RECORDED = new URL('./fixtures/brand-scan/', import.meta.url)

/** A price for each unit the recorded calls report: US$1 a million each. */
const PRICES = (['seller-credit', 'input-token', 'cached-input-token', 'output-token'] satisfies UsageUnit[]).map(
  (unit) => ({ unit, pricePerMillion: 1_000_000n }),
)

/** A seller's text output. */
type TextOutput = Extract<SellerOutput, { kind: 'text' }>

/** Each AI function's output, for a seller to answer with in place of its recording. */
type Answers = Partial<Record<string, SellerOutput | 'fail'>>

/** A feed row as a test reads it: its values, shop key and when it was edited. */
type Row = { values: Record<string, unknown>; sourceKey: string | null; editedAt: Date | null }

let sites: TestSites

beforeAll(async () => {
  sites = await testSites()
  const links = [sleepyowlShop(), recordedOutput('wholetruth', 'shop')].flatMap((output) =>
    shopItemsOf(output).flatMap((item) => (item.photo ? [item.photo] : [])),
  )
  for (const [n, link] of [...new Set(links)].entries()) {
    const url = new URL(link)
    const png = await pngOf(8, 8, [n * 20, 80, 160, 255])
    sites.resolveTo(url.hostname, [PUBLIC_ADDRESS])
    sites.serve(url.hostname, url.pathname + url.search, (_request, response) =>
      response.writeHead(200, { 'content-type': 'image/png' }).end(png),
    )
  }
})
afterAll(() => sites.close())

describe('the brand scan’s Products feed', () => {
  it('makes a Products feed from a recorded Shopify shop: one row for each variant for sale, marked as the scan’s', async () => {
    const who = await flowWorkspace()
    const { job, ended } = await scan(who, 'sleepyowl')
    expect(ended.state).toBe('done')

    const feed = await scanFeedOf(who)
    expect(feed).toMatchObject({ name: 'Products', fromScan: true, variables: PRODUCT_COLUMNS })
    const rows = await rowsOf(feed?.id)
    const items = shopItemsOf(sleepyowlShop())
    expect(rows.map((row) => row.sourceKey)).toEqual(items.map((item) => item.key))
    // Sold-out variants are left out: the recording's 7 products have 12 variants, 9 for sale.
    expect(rows).toHaveLength(9)
    const sizes = rows.filter((row) => row.values.product === 'Hot Brew Bags / Dark Roast')
    expect(sizes.map((row) => [row.values.option, row.values.price])).toEqual([
      ['10 Bags', '₹449'],
      ['20 Bags', '₹779'],
      ['30 Bags', '₹1,169'],
    ])
    expect(rows.find((row) => row.values.product === 'Tumbler')?.values).toMatchObject({
      option: '',
      link: expect.stringMatching(/^https:\/\/sleepyowl\.co\/products\/tumbler\?variant=\d+$/),
      description: expect.stringMatching(/Tumbler/),
    })
    const photo = await db
      .select({ tags: assets.tags, brand: assets.brandId })
      .from(assets)
      .where(eq(assets.id, String(sizes[0]?.values.photo)))
    expect(photo).toEqual([{ tags: [PRODUCT_TAG], brand: who.brand }])
    expect(rows.every((row) => row.editedAt === null)).toBe(true)

    const [shopCall] = await db
      .select({ state: aiCalls.state, charge: aiCalls.chargeCost })
      .from(aiCalls)
      .where(and(eq(aiCalls.jobId, job), eq(aiCalls.function, 'shop')))
    expect(shopCall).toEqual({ state: 'done', charge: 0n })
  })

  it('adds new variants and updates the price of rows no one edited on a later scan, deleting nothing', async () => {
    const who = await flowWorkspace()
    await scan(who, 'sleepyowl')
    const feed = await scanFeedOf(who)
    const first = await rowsOf(feed?.id)
    // The person edits the Tumbler's row in the feed editor, as a save through the feeds route marks it.
    const tumbler = first.find((row) => row.values.product === 'Tumbler')
    await db
      .update(feedRows)
      .set({ values: { ...tumbler?.values, product: 'Our Tumbler' }, editedAt: new Date() })
      .where(and(eq(feedRows.feedId, feed?.id ?? ''), eq(feedRows.sourceKey, tumbler?.sourceKey ?? '')))

    // The shop now sells a 40-bag size, has new prices, and no longer lists the Hazelnut Instant Coffee.
    const answer = sleepyowlShopWith((products) =>
      products
        .filter((product) => product.title !== 'Hazelnut Instant Coffee')
        .map((product) => ({
          ...product,
          variants: [
            ...product.variants.map((variant) => ({ ...variant, price: '1000.00' })),
            ...(product.title === 'Hot Brew Bags / Dark Roast'
              ? [{ id: 1, title: '40 Bags', price: '1499.00', available: true, featured_image: null }]
              : []),
          ],
        })),
    )
    expect((await scan(who, 'sleepyowl', { shop: answer })).ended.state).toBe('done')

    expect((await scanFeeds(who)).map((each) => each.id)).toEqual([feed?.id])
    const again = await rowsOf(feed?.id)
    expect(again.map((row) => row.sourceKey)).toEqual([...first.map((row) => row.sourceKey), '1'])
    expect(again.at(-1)?.values).toMatchObject({ product: 'Hot Brew Bags / Dark Roast', option: '40 Bags' })
    const byProduct = (product: string) => again.find((row) => row.values.product === product)?.values
    expect(byProduct('Strawberry Iced Matcha Premix')?.price).toBe('₹1,000')
    expect(byProduct('Our Tumbler')?.price).toBe(tumbler?.values.price)
    expect(byProduct('Hazelnut Instant Coffee')?.price).toBe('₹629')
  })

  it('fetches photos only for changed photo links, and never brings back a deleted photo', async () => {
    const who = await flowWorkspace()
    await scan(who, 'sleepyowl')
    const feed = await scanFeedOf(who)
    const first = await rowsOf(feed?.id)
    const tumbler = first.find((row) => row.values.product === 'Tumbler')
    const matcha = shopItemsOf(sleepyowlShop()).find((item) => item.product === 'Strawberry Iced Matcha Premix')
    const strawberry = first.find((row) => row.values.product === matcha?.product)
    // The person deletes the Matcha's photo, and the shop then shows that photo for the Tumbler.
    await db
      .update(assets)
      .set({ deletedAt: new Date() })
      .where(eq(assets.id, String(strawberry?.values.photo)))
    const answer = sleepyowlShopWith((products) =>
      products.map((product) =>
        product.title === 'Tumbler' ? { ...product, images: [{ src: matcha?.photo ?? '', variant_ids: [] }] } : product,
      ),
    )
    const visits = sites.visits.length
    expect((await scan(who, 'sleepyowl', { shop: answer })).ended.state).toBe('done')
    const photo = new URL(matcha?.photo ?? 'https://none.example/')
    expect(sites.visits.slice(visits).map((visit) => visit.path)).toEqual([photo.pathname + photo.search])
    const after = (await rowsOf(feed?.id)).find((row) => row.sourceKey === tumbler?.sourceKey)
    expect(after?.values.photo).toBe(tumbler?.values.photo)
    const [deleted] = await db
      .select({ at: assets.deletedAt })
      .from(assets)
      .where(eq(assets.id, String(strawberry?.values.photo)))
    expect(deleted?.at).not.toBeNull()
  })

  it('makes no feed again once the person deleted it', async () => {
    const who = await flowWorkspace()
    await scan(who, 'sleepyowl')
    await db.transaction(async (tx) => {
      await tx.delete(feeds).where(and(eq(feeds.brandId, who.brand), eq(feeds.fromScan, true)))
      await markProductsFeedDeleted(tx, who.workspace, who.brand)
    })
    expect((await scan(who, 'sleepyowl')).ended.state).toBe('done')
    expect(await scanFeeds(who)).toEqual([])
  })

  it('makes the feed with the same columns from a shop’s pages read by Firecrawl', async () => {
    const who = await flowWorkspace()
    const { ended } = await scan(who, 'sleepyowl', { shop: recordedOutput('wholetruth', 'shop') })
    expect(ended.state).toBe('done')
    const feed = await scanFeedOf(who)
    expect(feed?.variables).toEqual(PRODUCT_COLUMNS)
    const rows = await rowsOf(feed?.id)
    expect(rows).toHaveLength(6)
    expect(rows[0]?.values).toMatchObject({
      product: expect.stringMatching(/^Food Drink Jr/),
      price: '₹679',
      link: expect.stringMatching(/^https:\/\/thewholetruthfoods\.com\/products\//),
      photo: expect.any(String),
    })
  })

  it('runs a scan saved before the shop read existed, making its other calls', async () => {
    const who = await flowWorkspace()
    const seller = await recordedSeller('sleepyowl', {})
    const input: BrandScanInput = { brandId: who.brand, name: 'Sleepy Owl', website: 'https://sleepyowl.co' }
    const job = await saveFlow(who, { kind: 'brand-scan', input })
    const [saved] = await db.select({ presets: aiJobs.presets }).from(aiJobs).where(eq(aiJobs.id, job))
    const before = Object.fromEntries(Object.entries(saved?.presets ?? {}).filter(([fn]) => fn !== 'shop'))
    await db.update(aiJobs).set({ presets: before }).where(eq(aiJobs.id, job))
    const ended = await runFlow(job, { db, files: memoryFiles(), sellers: [seller.seller], outside: sites.settings })
    expect(ended.state).toBe('done')
    expect(await scanFeeds(who)).toEqual([])
  })

  it('makes no feed for a site with no shop, or a shop that can’t be read, and the scan still succeeds', async () => {
    for (const shop of [{ kind: 'text', text: '', json: { source: 'none' } }, 'fail'] as const) {
      const who = await flowWorkspace()
      const { ended } = await scan(who, 'rocketlane', { shop })
      expect(ended.state).toBe('done')
      expect(await scanFeeds(who)).toEqual([])
    }
  })
})

/** Runs a scan of `brand`'s website for `who`, answered from its recording, each function in `answers` as it says. */
async function scan(who: FlowWorkspace, brand: Brand, answers: Answers = {}) {
  const seller = await recordedSeller(brand, answers)
  const input: BrandScanInput = { brandId: who.brand, name: BRANDS[brand].name, website: BRANDS[brand].website }
  const job = await saveFlow(who, { kind: 'brand-scan', input })
  const ended = await runFlow(job, { db, files: memoryFiles(), sellers: [seller.seller], outside: sites.settings })
  return { job, ended }
}

/** The brand's feeds the scan made. */
function scanFeeds(who: FlowWorkspace) {
  return db
    .select()
    .from(feeds)
    .where(and(eq(feeds.brandId, who.brand), eq(feeds.fromScan, true)))
}

/** The brand's feed the scan made, if any. */
async function scanFeedOf(who: FlowWorkspace) {
  return (await scanFeeds(who))[0] ?? null
}

/** The feed's rows in order. */
async function rowsOf(feed: string | undefined): Promise<Row[]> {
  return db
    .select({ values: feedRows.values, sourceKey: feedRows.sourceKey, editedAt: feedRows.editedAt })
    .from(feedRows)
    .where(eq(feedRows.feedId, feed ?? ''))
    .orderBy(asc(feedRows.position))
}

/** Sleepy Owl's recorded shop read. */
function sleepyowlShop(): TextOutput {
  return recordedOutput('sleepyowl', 'shop')
}

/** Sleepy Owl's recorded shop read, its products changed by `change`. */
function sleepyowlShopWith(change: (products: ShopifyProduct[]) => ShopifyProduct[]): SellerOutput {
  const json = sleepyowlShop().json as Extract<ShopAnswer, { source: 'shopify' }>
  return { kind: 'text', text: '', json: { ...json, products: change(json.products) } }
}

/** A brand core's answer, which no recorded scan made. */
const CORE: TextOutput = {
  kind: 'text',
  text: '',
  json: {
    one_line: 'A coffee brand',
    audience: 'Coffee drinkers',
    positioning: 'Cold brew first',
    product_lines: [{ name: 'Cold Brew', kind: 'physical' }],
    offers_seen: [],
    voice: { traits: ['playful'], how_it_writes: 'Short', uses: [], never: [], own_lines: [] },
    ad_voice: 'The same',
    logo: 'An owl',
    brand_colours: [],
  },
}

/** A seller that answers each call as the recorded scan of `brand` did, or as `answers` says, priced. */
async function recordedSeller(brand: Brand, answers: Answers): Promise<SellerAdapter> {
  const seller = newSeller(brand)
  const adapter: SellerAdapter = {
    seller,
    async call(request) {
      const { function: fn } = request.call
      const answer = answers[fn] ?? (fn === 'brand-core' ? CORE : recordedOutput(brand, fn))
      if (answer === 'fail') throw new SellerError('refused', { status: 400 })
      return { output: answer, usage: { 'seller-credit': 1 } }
    },
  }
  useSeller(adapter)
  for (const model of ['firecrawl-scrape-v2', 'scrapecreators-api', 'gpt-6-luna', 'gpt-6.1-terra'])
    await addPrices(seller, model, PRICES)
  return adapter
}

/** The recorded output of `fn` in the scan of `brand`, which holds no pictures. */
function recordedOutput(brand: string, fn: string): TextOutput {
  const dir = new URL(`${fn}/`, RECORDED)
  for (const preset of readdirSync(dir)) {
    for (const folder of readdirSync(new URL(`${preset}/`, dir))) {
      const call = JSON.parse(readFileSync(new URL(`${preset}/${folder}/call.json`, dir), 'utf8')) as RecordedCall
      if (call.job !== `recorded-${brand}`) continue
      if (call.output.kind !== 'text') throw new Error(`the recording of ${fn} holds pictures`)
      return call.output
    }
  }
  throw new Error(`no recording of ${fn} for ${brand}`)
}
