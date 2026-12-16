// The brand scan run end to end by the feature runner, against Postgres and a seller answering every Firecrawl and
// OpenAI call from a recorded scan of two real brands, Sleepy Owl and Rocketlane: what it writes into the kit, its
// brand core and its looks, what it leaves alone, how it fails, and what it costs.
import { and, asc, desc, eq, isNotNull } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'

import { aiCalls, aiJobs, assets, brandKits, pastAds } from '@dazbee/db'
import { BrandLooks, LOGO_TAG, type SaveBrandKit, StoredScanProgress } from '@dazbee/schema'

import { getBrandKit, saveBrandKit } from '../brand-kit/save.ts'
import { db, memoryFiles } from '../test-ai.ts'
import {
  type Answers,
  besideKit,
  BRANDS,
  coreAnswer,
  LOGO_SVG,
  recordedOutput,
  scan,
  siteWith,
  uploadFonts,
} from './test-brand-scan.ts'
import { flowWorkspace, ledgerOf } from './test-features.ts'

describe('the brand scan', () => {
  it('fills an empty kit from the site, writes its core and looks, and logs each call’s real cost with nothing charged', async () => {
    const who = await flowWorkspace()
    await uploadFonts(who, ['Rubik'])
    const files = memoryFiles()
    const { job, ended, requests } = await scan(who, 'sleepyowl', {}, { files })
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
    // The kit's voice is the person's own: a scan never writes it.
    expect(kit.voice).toBe('')

    const { looks, unmatchedFonts } = await besideKit(who)
    expect(BrandLooks.safeParse(looks).success).toBe(true)
    expect(looks?.core).toEqual(coreAnswer())
    expect(unmatchedFonts).toEqual([])
    // The made-up looks are two, each with its layouts' past ads, stored with its design sheet.
    expect(looks?.looks).toHaveLength(2)
    expect(looks?.off).toEqual([])
    expect(looks?.stale).toBe(false)
    for (const look of looks?.looks ?? []) {
      expect(look.layouts.flatMap((layout) => layout.pastAds).length).toBeGreaterThan(0)
      expect([...(files.saved.get(look.sheetKey ?? '') ?? []).slice(0, 2)]).toEqual([0xff, 0xd8])
    }
    // Every past ad in a look names it, and the counts add up.
    const placed = await db
      .select({ lookId: pastAds.lookId })
      .from(pastAds)
      .where(and(eq(pastAds.brandId, who.brand), isNotNull(pastAds.lookId)))
    const ids = new Set(looks?.looks.map((look) => look.id))
    expect(placed.length).toBeGreaterThan(0)
    expect(placed.every((ad) => ids.has(ad.lookId ?? ''))).toBe(true)
    const counts = looks?.counts
    expect(counts && counts.inLooks + counts.leftOut).toBe(counts?.designs)
    expect(counts?.kept).toBeGreaterThan(0)
    // The core was shown the site's logo, drawn as a PNG, and the words of the kept ads and posts.
    const core = requests.find((request) => request.call.function === 'brand-core')
    if (core?.input.kind !== 'text') throw new Error('no core call')
    expect(core.input.pictures).toHaveLength(1)
    expect(core.input.views).toEqual([{ side: 768, detail: 'high' }])
    expect(core.input.prompt).toMatch(/^Brand: Sleepy Owl, https:\/\/sleepyowl\.co\n\nSite branding: \{"colors": /)
    expect(core.input.prompt).toContain(`Words of its posts (`)
    expect(core.input.prompt).toMatch(/\n- post: caption '/)
    expect(core.input.prompt.endsWith('The logo image from the site is attached.')).toBe(true)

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
        'brand-core',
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
    // A full kit gets only its core and looks, beside it, and its last save stays the person's.
    const full = await saveBrandKit(db, who.workspace, who.brand, { ...kit, basedOn: kit.updatedAt })
    if (full === 'changed') throw new Error('the kit was saved meanwhile')
    await scan(who, 'sleepyowl')
    const after = await getBrandKit(db, who.workspace, who.brand)
    expect(after.updatedAt).toBe(full.updatedAt)
    expect((await besideKit(who)).looks?.looks).toHaveLength(2)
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

  it('keeps a look switched off when the new scan finds it again, and deletes the sheets it replaced', async () => {
    const who = await flowWorkspace()
    const files = memoryFiles()
    await scan(who, 'rocketlane', {}, { files })
    const first = (await besideKit(who)).looks
    const [off, on] = first?.looks ?? []
    if (!first || !off || !on) throw new Error('no looks')
    // The first look switched off, and the second's sheet one the next scan draws differently.
    const old = await files.save(new Uint8Array([1, 2, 3]), 'image/jpeg')
    const looks = first.looks.map((look) => (look.id === on.id ? { ...look, sheetKey: old } : look))
    await db
      .update(brandKits)
      .set({ looks: { ...first, looks, off: [off.id] } })
      .where(eq(brandKits.brandId, who.brand))
    await scan(who, 'rocketlane', {}, { files })
    const again = (await besideKit(who)).looks
    // The new looks hold the same designs: the one holding the switched-off look's stays off.
    const kept = again?.looks.find((look) => look.leads.join() === off.leads.join())
    expect(again?.off).toEqual([kept?.id])
    expect(kept?.id).not.toBe(off.id)
    expect(files.saved.has(old)).toBe(false)
    expect(again?.looks.every((look) => files.saved.has(look.sheetKey ?? ''))).toBe(true)
  })

  it('keeps the looks it has when a rescan can fetch none of the brand’s ads and posts', async () => {
    const who = await flowWorkspace()
    await scan(who, 'rocketlane')
    const first = (await besideKit(who)).looks
    const looked = await db
      .select({ id: pastAds.id })
      .from(pastAds)
      .where(and(eq(pastAds.brandId, who.brand), isNotNull(pastAds.lookId)))
    expect(first?.looks).toHaveLength(2)
    const again = await scan(who, 'rocketlane', { 'ad-library': 'fail', 'linkedin-ads': 'fail', posts: 'fail' })
    expect(again.ended.state).toBe('done')
    const after = (await besideKit(who)).looks
    expect(after?.looks).toEqual(first?.looks)
    const still = await db
      .select({ id: pastAds.id })
      .from(pastAds)
      .where(and(eq(pastAds.brandId, who.brand), isNotNull(pastAds.lookId)))
    expect(still).toHaveLength(looked.length)
  })

  it('writes its core and looks when a look’s sheet can’t be stored, the looks without sheets', async () => {
    const who = await flowWorkspace()
    const files = memoryFiles()
    let cored = false
    const failing = {
      ...files,
      save: async (bytes: Uint8Array, type: string) => {
        if (cored) throw new Error('storage is down')
        return files.save(bytes, type)
      },
    }
    const ran = await scan(
      who,
      'rocketlane',
      {},
      {
        files: failing,
        onCall: async (fn) => {
          if (fn === 'brand-core') cored = true
        },
      },
    )
    expect(ran.ended.state).toBe('done')
    const looks = (await besideKit(who)).looks
    expect(looks?.core).toEqual(coreAnswer())
    expect(looks?.looks).toHaveLength(2)
    expect(looks?.looks.every((look) => look.sheetKey === null)).toBe(true)
  })

  it('fails with its reason when the site can’t be read, writing no core and making no core call', async () => {
    const who = await flowWorkspace()
    const refused = await scan(who, 'sleepyowl', { 'site-scrape': 'fail' })
    expect(refused.ended.state).toBe('failed')
    expect(refused.ended.error).toMatch(/refused site-scrape/)
    const empty = await scan(who, 'sleepyowl', { 'site-scrape': { kind: 'text', text: '', json: { markdown: ' ' } } })
    expect(empty.ended).toMatchObject({ state: 'failed', error: 'the website gave no page to read' })
    const made = await db.select({ fn: aiCalls.function }).from(aiCalls).where(eq(aiCalls.jobId, empty.job))
    expect(made.map((call) => call.fn)).toEqual(['site-scrape'])
    expect((await besideKit(who)).looks).toBeNull()
  })

  it('fails without its core, keeping what the site filled, and the looks found beside an earlier core', async () => {
    const who = await flowWorkspace()
    const refused = await scan(who, 'sleepyowl', { 'brand-core': 'fail' })
    expect(refused.ended.state).toBe('failed')
    expect((await getBrandKit(db, who.workspace, who.brand)).colors).toHaveLength(5)
    // A kit is never written without a core.
    expect((await besideKit(who)).looks).toBeNull()

    await scan(who, 'sleepyowl', { 'brand-core': { kind: 'text', text: '', json: coreAnswer('The first core') } })
    const first = (await besideKit(who)).looks
    await db
      .update(brandKits)
      .set({ looks: first ? { ...first, looks: [] } : null })
      .where(eq(brandKits.brandId, who.brand))
    const unread = await scan(who, 'sleepyowl', { 'brand-core': { kind: 'text', text: '', json: { one_line: 1 } } })
    expect(unread.ended).toMatchObject({ state: 'failed', error: 'the brand core answer could not be read' })
    const after = (await besideKit(who)).looks
    expect(after?.core.one_line).toBe('The first core')
    expect(after?.looks).toHaveLength(2)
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

  it('reports its progress step by step for its page to play, ending with every item kept, set aside or folded', async () => {
    const who = await flowWorkspace()
    const progressNow = async () => {
      const [job] = await db
        .select({ progress: aiJobs.progress })
        .from(aiJobs)
        .where(eq(aiJobs.workspaceId, who.workspace))
        .orderBy(desc(aiJobs.createdAt))
        .limit(1)
      return job?.progress ? StoredScanProgress.parse(job.progress) : null
    }
    // The step the progress is at as each kind of call is made, in the order they are first made.
    // Calls of one stage run at once, so each kind is marked as seen before the progress is read.
    const seen = new Set<string>()
    const steps: [string, string | undefined][] = []
    const onCall = async (fn: string) => {
      if (seen.has(fn)) return
      seen.add(fn)
      const step: [string, string | undefined] = [fn, undefined]
      steps.push(step)
      step[1] = (await progressNow())?.step
    }
    const { ended } = await scan(who, 'sleepyowl', {}, { onCall })
    expect(ended.state).toBe('done')
    expect(steps.filter(([fn]) => !['ad-library', 'linkedin-ads', 'posts', 'shop'].includes(fn))).toEqual([
      ['site-scrape', 'site'],
      ['screen', 'screening'],
      ['full-read', 'reading'],
      ['design-families', 'reading'],
      ['looks-group', 'folding'],
      ['looks-assign', 'folding'],
      ['look-card', 'grouping'],
      ['brand-core', 'grouping'],
    ])

    const progress = await progressNow()
    const { looks } = await besideKit(who)
    const kit = await getBrandKit(db, who.workspace, who.brand)
    expect(progress?.step).toBe('done')
    expect(progress?.colours).toEqual(kit.colors.map(({ value }) => value.slice(0, 7)))
    expect(progress?.logo).not.toBeNull()
    const tiles = progress?.tiles ?? []
    expect(tiles).toHaveLength(looks?.counts.collected ?? -1)
    expect(tiles.filter((tile) => tile.setAside)).toHaveLength(looks?.counts.setAside ?? -1)
    // Every picture a tile shows is one the scan stored, each once.
    expect(new Set(tiles.map((tile) => tile.picture)).size).toBe(tiles.length)
    const kept = await db
      .select({ id: pastAds.id, leadId: pastAds.leadId, lookId: pastAds.lookId })
      .from(pastAds)
      .where(eq(pastAds.brandId, who.brand))
    const keptIds = new Set(kept.map((ad) => ad.id))
    expect(tiles.filter((tile) => tile.pastAdId && keptIds.has(tile.pastAdId)).length).toBe(kept.length)
    // Each repeat folds onto the lead the kit names, and each design sits in the look the kit put it in.
    const leadOf = new Map(kept.map((ad) => [ad.id, ad.leadId]))
    for (const tile of tiles.filter((tile) => tile.pastAdId)) expect(tile.lead).toBe(leadOf.get(tile.pastAdId ?? ''))
    expect(progress?.looks).toEqual(looks?.looks.map((look) => look.name))
    const lookOf = new Map(kept.map((ad) => [ad.id, ad.lookId]))
    for (const tile of tiles.filter((tile) => tile.pastAdId && !tile.lead)) {
      const look = tile.look === null ? null : (looks?.looks[tile.look]?.id ?? null)
      expect(look).toBe(lookOf.get(tile.pastAdId ?? '') ?? null)
    }
  })

  it('saves the kit once, after its last call', async () => {
    const who = await flowWorkspace()
    const seen: (string | null)[] = []
    const onCall = async (fn: string) => {
      if (fn === 'brand-core') seen.push((await getBrandKit(db, who.workspace, who.brand)).updatedAt)
    }
    const { ended } = await scan(who, 'sleepyowl', {}, { onCall })
    expect(ended.state).toBe('done')
    expect(seen).toEqual([null])
    const kit = await getBrandKit(db, who.workspace, who.brand)
    expect(kit.colors.length).toBe(5)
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
    const answers: Answers = { 'site-scrape': { kind: 'text', text: '', json: { markdown: '# Harbour Coffee' } } }
    const { ended } = await scan(who, 'rocketlane', answers)
    expect(ended.state).toBe('done')
    expect((await besideKit(who)).looks).toMatchObject({ looks: [], counts: { collected: 0, kept: 0 } })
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
