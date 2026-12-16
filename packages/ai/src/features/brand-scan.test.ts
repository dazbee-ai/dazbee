// The brand scan run end to end by the feature runner, against Postgres and a seller answering every Firecrawl and
// OpenAI call from a recorded scan of two real brands, Sleepy Owl and Rocketlane: what it writes into the kit and the
// profile, what it leaves alone, how it fails, and what it costs.
import { asc, eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'

import { aiCalls, assets, brandKits } from '@dazbee/db'
import { BrandProfile, LOGO_TAG, type SaveBrandKit } from '@dazbee/schema'

import { getBrandKit, saveBrandKit } from '../brand-kit/save.ts'
import { db, memoryFiles } from '../test-ai.ts'
import {
  type Answers,
  besideKit,
  BRANDS,
  LOGO_SVG,
  recordedOutput,
  scan,
  siteWith,
  uploadFonts,
} from './test-brand-scan.ts'
import { flowWorkspace, ledgerOf } from './test-features.ts'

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
    const screens = calls.filter((call) => call.fn === 'screen').length
    const reads = calls.filter((call) => call.fn === 'full-read').length
    expect(screens).toBeGreaterThan(0)
    expect(reads).toBeGreaterThan(screens)
    const assigns = calls.filter((call) => call.fn === 'looks-assign').length
    expect(assigns).toBeGreaterThan(0)
    expect(calls.map(({ fn, state, charge }) => [fn, state, charge])).toEqual(
      [
        'site-scrape',
        'brand-profile',
        'ad-library',
        'ad-library',
        'posts',
        'shop',
        ...Array<string>(screens).fill('screen'),
        ...Array<string>(reads).fill('full-read'),
        'design-families',
        'looks-group',
        ...Array<string>(assigns).fill('looks-assign'),
        // The made-up looks are two: a card each.
        'look-card',
        'look-card',
      ].map((fn) => [fn, 'done', 0n]),
    )
    // A Shopify shop's product list is read for nothing.
    expect(calls.every((call) => (call.real ?? 0n) > 0n || call.fn === 'shop')).toBe(true)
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
