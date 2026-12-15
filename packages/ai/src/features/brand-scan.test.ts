// The brand scan run end to end by the feature runner, against Postgres and a seller answering every Firecrawl and
// OpenAI call from a recorded scan of two real brands, Sleepy Owl and Rocketlane: what it writes into the kit and the
// profile, what it leaves alone, how it fails, and what it costs.
import { readdirSync, readFileSync } from 'node:fs'

import { and, asc, eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { aiCalls, assets, brandKits, fontFaces, newId } from '@dazbee/db'
import { BrandProfile, type BrandScanInput, LOGO_TAG, type SaveBrandKit, type UsageUnit } from '@dazbee/schema'

import { getBrandKit, saveBrandKit } from '../brand-kit/save.ts'
import type { PictureFiles } from '../call.ts'
import { PUBLIC_ADDRESS, type TestSites, testSites } from '../outside/test-sites.ts'
import type { RecordedCall } from '../sellers/recording.ts'
import { type SellerAdapter, SellerError, type SellerOutput, type SellerRequest, useSeller } from '../sellers/seller.ts'
import { addPrices, db, memoryFiles, newSeller, pngOf } from '../test-ai.ts'
import { type FlowWorkspace, flowWorkspace, ledgerOf, runFlow, saveFlow } from './test-features.ts'

/** The two recorded brands: their names, websites and where their logos are served. */
const BRANDS = {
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

type Brand = keyof typeof BRANDS

/** The recorded scan's calls, by brand and AI function. */
const RECORDED = new URL('./fixtures/brand-scan/', import.meta.url)

/** A logo as a site serves it: an SVG file. */
const LOGO_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 40"><rect width="120" height="40"/></svg>'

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
type Page = { branding: Record<string, unknown>; metadata: Record<string, unknown> } & Record<string, unknown>

/** Each AI function's recorded output, for a seller to answer with in its place. */
type Answers = Partial<Record<string, SellerOutput | 'fail'>>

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

describe('the brand scan', () => {
  it('fills an empty kit from the site, writes the profile, and logs each call’s real cost with nothing charged', async () => {
    const who = await flowWorkspace()
    await uploadFonts(who, ['Rubik'])
    const { job, ended } = await scan(who, 'sleepyowl')
    expect(ended.state).toBe('done')

    const kit = await getBrandKit(db, who.workspace, who.brand)
    expect(kit.colors.map(({ token, value }) => [token, value])).toEqual([
      ['primary', '#1774FFFF'],
      ['secondary', '#D7E5FAFF'],
      ['accent', '#083386FF'],
      ['background', '#FFFFFFFF'],
      ['text', '#252427FF'],
    ])
    expect(kit.fonts.map(({ token, family }) => [token, family])).toEqual([
      ['heading', 'Rubik'],
      ['body', 'Rubik'],
    ])
    const [logo] = await db
      .select()
      .from(assets)
      .where(eq(assets.id, kit.logoAssetId ?? ''))
    expect(logo).toMatchObject({
      brandId: who.brand,
      name: 'Sleepy Owl logo',
      tags: [LOGO_TAG],
      contentType: 'image/png',
    })
    expect(kit.voice).toMatch(/playful/i)

    const { profile, unmatchedFonts } = await besideKit(who)
    expect(BrandProfile.safeParse(profile).success).toBe(true)
    expect(profile?.productLines.scanned.map((line) => line.name)).toContain('Cold Brew')
    expect(profile?.voice.scanned).toBe(kit.voice)
    expect(unmatchedFonts).toEqual([])

    const calls = await db
      .select({ fn: aiCalls.function, state: aiCalls.state, real: aiCalls.realCost, charge: aiCalls.chargeCost })
      .from(aiCalls)
      .where(eq(aiCalls.jobId, job))
      .orderBy(asc(aiCalls.callIndex))
    expect(calls.map(({ fn, state, charge }) => [fn, state, charge])).toEqual([
      ['site-scrape', 'done', 0n],
      ['brand-profile', 'done', 0n],
    ])
    expect(calls.every((call) => (call.real ?? 0n) > 0n)).toBe(true)
    expect(await ledgerOf(job)).toEqual([])
  })

  it('leaves every kit field the person set, and the kit’s last save, as they were', async () => {
    const who = await flowWorkspace()
    const set: SaveBrandKit = {
      colors: [{ token: 'primary', name: 'Primary', value: '#112233FF' }],
      fonts: [{ token: 'heading', name: 'Heading', family: 'Lora' }],
      logoAssetId: null,
      voice: 'Our own words.',
      textStyles: [],
    }
    const saved = await saveBrandKit(db, who.workspace, who.brand, set)
    if (saved === 'changed') throw new Error('the kit was saved meanwhile')
    await uploadFonts(who, ['Rubik'])
    const { ended } = await scan(who, 'sleepyowl')
    expect(ended.state).toBe('done')

    const kit = await getBrandKit(db, who.workspace, who.brand)
    expect(kit.colors.find((c) => c.token === 'primary')?.value).toBe('#112233FF')
    expect(kit.fonts.find((f) => f.token === 'heading')?.family).toBe('Lora')
    expect(kit.fonts.find((f) => f.token === 'body')?.family).toBe('Rubik')
    expect(kit.voice).toBe('Our own words.')
    // A full kit gets only its profile, beside it, and its last save stays the person's.
    const full = await saveBrandKit(db, who.workspace, who.brand, { ...kit, basedOn: kit.updatedAt })
    if (full === 'changed') throw new Error('the kit was saved meanwhile')
    await scan(who, 'sleepyowl')
    const after = await getBrandKit(db, who.workspace, who.brand)
    expect(after.updatedAt).toBe(full.updatedAt)
    expect((await besideKit(who)).profile).not.toBeNull()
  })

  it('sets a font only when the catalog has the site’s own, naming the rest, and adds an SVG logo', async () => {
    const who = await flowWorkspace()
    await uploadFonts(who, ['Geist'])
    const { ended } = await scan(who, 'rocketlane')
    expect(ended.state).toBe('done')
    const kit = await getBrandKit(db, who.workspace, who.brand)
    expect(kit.fonts.map(({ token, family }) => [token, family])).toEqual([['heading', 'Geist']])
    expect((await besideKit(who)).unmatchedFonts).toEqual(['Sf Pro Display'])
    const [logo] = await db
      .select()
      .from(assets)
      .where(eq(assets.id, kit.logoAssetId ?? ''))
    expect(logo?.contentType).toBe('image/svg+xml')
  })

  it('keeps each profile field the person edited when the profile is scanned again', async () => {
    const who = await flowWorkspace()
    await scan(who, 'rocketlane')
    const first = (await besideKit(who)).profile
    if (!first) throw new Error('no profile')
    const edited = { ...first, oneLine: { ...first.oneLine, edited: 'Our own line.' } }
    await db.update(brandKits).set({ profile: edited }).where(eq(brandKits.brandId, who.brand))
    await scan(who, 'rocketlane')
    const again = (await besideKit(who)).profile
    expect(again?.oneLine).toEqual({ scanned: first.oneLine.scanned, edited: 'Our own line.' })
    expect(again && Date.parse(again.scannedAt)).toBeGreaterThan(Date.parse(first.scannedAt))
  })

  it('fails with its reason when the site can’t be read, writing no profile and making no profile call', async () => {
    const who = await flowWorkspace()
    const refused = await scan(who, 'sleepyowl', { 'site-scrape': 'fail' })
    expect(refused.ended.state).toBe('failed')
    expect(refused.ended.error).toMatch(/refused site-scrape/)
    const empty = await scan(who, 'sleepyowl', { 'site-scrape': { kind: 'text', text: '', json: { markdown: ' ' } } })
    expect(empty.ended).toMatchObject({ state: 'failed', error: 'the website gave no page to read' })
    const made = await db.select({ fn: aiCalls.function }).from(aiCalls).where(eq(aiCalls.jobId, empty.job))
    expect(made.map((call) => call.fn)).toEqual(['site-scrape'])
    expect((await besideKit(who)).profile).toBeNull()
  })

  it('fails without its profile, keeping what the site filled', async () => {
    const who = await flowWorkspace()
    const refused = await scan(who, 'sleepyowl', { 'brand-profile': 'fail' })
    expect(refused.ended.state).toBe('failed')
    expect((await getBrandKit(db, who.workspace, who.brand)).colors).toHaveLength(5)
    expect((await besideKit(who)).profile).toBeNull()
  })

  it('adds a logo the site gives as a path on its page, or inside the link itself', async () => {
    const site = recordedOutput('sleepyowl', 'site-scrape')
    if (site.kind !== 'text') throw new Error('the site is text')
    const page = site.json as { branding: object; metadata: object }
    const withLogo = (logo: string): Answers => ({
      'site-scrape': {
        ...site,
        json: {
          ...page,
          branding: { ...page.branding, logo },
          metadata: { ...page.metadata, url: 'https://sleepyowl.co/' },
        },
      },
    })
    const types = []
    for (const logo of [
      BRANDS.sleepyowl.logo.path,
      `data:image/svg+xml;base64,${Buffer.from(LOGO_SVG).toString('base64')}`,
    ]) {
      const who = await flowWorkspace()
      const { ended } = await scan(who, 'sleepyowl', withLogo(logo))
      expect(ended.state).toBe('done')
      const kit = await getBrandKit(db, who.workspace, who.brand)
      const [added] = await db
        .select()
        .from(assets)
        .where(eq(assets.id, kit.logoAssetId ?? ''))
      types.push(added?.contentType)
    }
    expect(types).toEqual(['image/png', 'image/svg+xml'])
  })

  it('saves the kit once, after its last call', async () => {
    const who = await flowWorkspace()
    const seen: (string | null)[] = []
    const onCall = async (fn: string) => {
      if (fn === 'brand-profile') seen.push((await getBrandKit(db, who.workspace, who.brand)).updatedAt)
    }
    const { ended } = await scan(who, 'sleepyowl', {}, { onCall })
    expect(ended.state).toBe('done')
    expect(seen).toEqual([null])
    const kit = await getBrandKit(db, who.workspace, who.brand)
    expect([kit.colors.length, kit.voice !== '']).toEqual([5, true])
  })

  it('fills the kit without its logo when adding the logo fails', async () => {
    const who = await flowWorkspace()
    const files = { ...memoryFiles(), save: () => Promise.reject(new Error('storage is down')) }
    const { ended } = await scan(who, 'sleepyowl', {}, { files })
    expect(ended.state).toBe('done')
    const kit = await getBrandKit(db, who.workspace, who.brand)
    expect([kit.logoAssetId, kit.colors.length]).toEqual([null, 5])
  })

  it('takes no colour more than half see-through, and names only a site font that is no generic family', async () => {
    const who = await flowWorkspace()
    const answers = siteWith('sleepyowl', (page) => ({
      ...page,
      branding: {
        ...page.branding,
        colors: {
          primary: 'rgba(0, 0, 0, 0.2)',
          secondary: '#1122337f',
          accent: '#11223380',
          background: '#fff',
          textPrimary: 'rgb(1 2 3 / 60%)',
        },
        fonts: [
          { family: 'system-ui, "Brand Sans", sans-serif', role: 'heading' },
          { family: 'sans-serif', role: 'body' },
        ],
        typography: null,
      },
    }))
    expect((await scan(who, 'sleepyowl', answers)).ended.state).toBe('done')
    const kit = await getBrandKit(db, who.workspace, who.brand)
    expect(kit.colors.map(({ token, value }) => [token, value])).toEqual([
      ['accent', '#112233FF'],
      ['background', '#FFFFFFFF'],
      ['text', '#010203FF'],
    ])
    expect((await besideKit(who)).unmatchedFonts).toEqual(['Brand Sans'])
  })

  it('fails as unreadable when the site answered its page with an error', async () => {
    const who = await flowWorkspace()
    const answers = siteWith('sleepyowl', (page) => ({ ...page, metadata: { ...page.metadata, statusCode: 404 } }))
    const { ended } = await scan(who, 'sleepyowl', answers)
    expect(ended).toMatchObject({ state: 'failed', error: 'the website gave no page to read' })
  })

  it('leaves a kit no one saved open to the first save of a tab that read it empty', async () => {
    const who = await flowWorkspace()
    const noVoice = recordedOutput('rocketlane', 'brand-profile')
    if (noVoice.kind !== 'text') throw new Error('the profile is text')
    const answers: Answers = {
      'site-scrape': { kind: 'text', text: '', json: { markdown: '# Harbour Coffee' } },
      'brand-profile': { ...noVoice, json: { ...(noVoice.json as object), voice: '' } },
    }
    const { ended } = await scan(who, 'rocketlane', answers)
    expect(ended.state).toBe('done')
    expect((await besideKit(who)).profile).not.toBeNull()
    expect((await getBrandKit(db, who.workspace, who.brand)).updatedAt).toBeNull()
    const saved = await saveBrandKit(db, who.workspace, who.brand, {
      colors: [],
      fonts: [],
      logoAssetId: null,
      voice: 'Mine.',
      basedOn: null,
    })
    expect(saved).not.toBe('changed')
  })
})

/** Runs a scan of `brand`'s website for `who`, answered from its recording, each function in `answers` as it says. */
async function scan(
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
function siteWith(brand: Brand, change: (page: Page) => Page): Answers {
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
function recordedOutput(brand: Brand, fn: string): SellerOutput {
  const { output } = recordedCall(brand, fn)
  if (output.kind !== 'text') throw new Error(`the recording of ${fn} holds pictures`)
  return output
}

/** Adds `families` to the brand's own fonts, one regular face each. */
async function uploadFonts(who: FlowWorkspace, families: string[]): Promise<void> {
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
async function besideKit(who: FlowWorkspace) {
  const [row] = await db
    .select({ profile: brandKits.profile, unmatchedFonts: brandKits.unmatchedFonts })
    .from(brandKits)
    .where(and(eq(brandKits.brandId, who.brand), eq(brandKits.workspaceId, who.workspace)))
  return { profile: row?.profile ?? null, unmatchedFonts: row?.unmatchedFonts ?? [] }
}
