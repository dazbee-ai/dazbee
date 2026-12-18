// Consolidated end-to-end brand scan tests: kit/core/looks filling, user-edit preservation, ads/posts screening, look staging, and failure resilience.
import { and, asc, eq, isNotNull } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'

import { aiCalls, assets, brandKits, pastAds } from '@dazbee/db'
import {
  BRAND_SCAN_CALL,
  BrandLooks,
  type CallOutput,
  FullRead,
  LOGO_TAG,
  LOOK_CARD_CALL_INDEXES,
  LOOKS_ASSIGN_CALL_INDEXES,
  NO_ACCOUNTS,
  PAST_AD_TAG,
  type SaveBrandKit,
} from '@dazbee/schema'

import { getBrandKit, saveBrandKit } from '../brand-kit/save.ts'
import { collectedMetaAds, metaAdsOf } from '../functions/ad-library.ts'
import { collectedPosts } from '../functions/posts.ts'
import { db, memoryFiles, pngOf } from '../test-ai.ts'
import { type LookPastAd, looksStaged, noLooks } from './brand-scan-looks.ts'
import {
  besideKit,
  coreAnswer,
  familiesAnswer,
  madeUpCard,
  pastAdsOf,
  readOf,
  recordedOutput,
  runOf,
  scan,
  screenAnswer,
  sent,
  uploadFonts,
} from './test-brand-scan.ts'
import { flowWorkspace, ledgerOf } from './test-features.ts'

describe('brand scan core & kit filling', () => {
  it('fills an empty kit from Sleepy Owl scan, writes core/looks/sheets, screens/reads ads & posts, and charges nothing', async () => {
    const who = await flowWorkspace()
    await uploadFonts(who, ['Rubik'])
    const files = memoryFiles()
    const { job, ended } = await scan(who, 'sleepyowl', {}, { files })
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
    expect(kit.voice).toBe('')
    const [logo] = await db
      .select()
      .from(assets)
      .where(eq(assets.id, kit.logoAssetId ?? ''))
    expect(logo).toMatchObject({ tags: [LOGO_TAG], contentType: 'image/png' })

    const { looks, unmatchedFonts, accounts } = await besideKit(who)
    expect(BrandLooks.safeParse(looks).success).toBe(true)
    expect(looks?.core).toEqual(coreAnswer())
    expect(unmatchedFonts).toEqual([])
    expect(looks?.looks).toHaveLength(2)
    expect(accounts?.found.facebook?.id).toBe('631432006996993')

    const library = collectedMetaAds(metaAdsOf(recordedOutput('sleepyowl', 'ad-library', 4)), () => false)
    const photos = collectedPosts(recordedOutput('sleepyowl', 'posts'), () => false)
    expect((await pastAdsOf(who, 'meta')).map((a) => a.sourceId).sort()).toEqual(library.map((a) => a.sourceId).sort())
    expect((await pastAdsOf(who, 'instagram')).map((a) => a.sourceId).sort()).toEqual(
      photos.map((p) => p.sourceId).sort(),
    )
    const adAssets = await db
      .select({ tags: assets.tags })
      .from(assets)
      .innerJoin(pastAds, eq(pastAds.assetId, assets.id))
      .where(eq(pastAds.brandId, who.brand))
    expect(adAssets.every((a) => a.tags.includes(PAST_AD_TAG))).toBe(true)
    expect([...files.saved.keys()].filter((k) => k.startsWith('test/temporary/'))).toEqual([])

    const calls = await db
      .select({ fn: aiCalls.function, charge: aiCalls.chargeCost })
      .from(aiCalls)
      .where(eq(aiCalls.jobId, job))
      .orderBy(asc(aiCalls.callIndex))
    expect(calls.every((c) => c.charge === 0n)).toBe(true)
    expect(await ledgerOf(job)).toEqual([])
  })

  it('preserves user-set kit fields and updatedAt, records unmatched fonts & SVG logo, and survives sheet-storage failure', async () => {
    const who = await flowWorkspace()
    const set: SaveBrandKit = {
      colors: [{ token: 'primary', name: 'Primary', value: '#112233FF' }],
      fonts: [{ token: 'heading', name: 'Heading', family: 'Lora' }],
      logoAssetId: null,
      voice: 'Our own words.',
      textStyles: [],
    }
    const saved = await saveBrandKit(db, who.workspace, who.brand, set)
    if (saved === 'changed') throw new Error('unexpected conflict')
    await uploadFonts(who, ['Geist'])
    const files = memoryFiles()
    // The looks' sheets can't be stored; the logo, an SVG saved after the core is asked for too, can.
    let cored = false
    const failing = {
      ...files,
      save: async (bytes: Uint8Array, type: string) => {
        if (cored && type !== 'image/svg+xml') throw new Error('storage is down')
        return files.save(bytes, type)
      },
    }
    const { ended } = await scan(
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
    expect(ended.state).toBe('done')

    const kit = await getBrandKit(db, who.workspace, who.brand)
    expect(kit.colors.find((c) => c.token === 'primary')?.value).toBe('#112233FF')
    expect(kit.fonts.find((f) => f.token === 'heading')?.family).toBe('Lora')
    expect(kit.voice).toBe('Our own words.')
    const [logo] = await db
      .select()
      .from(assets)
      .where(eq(assets.id, kit.logoAssetId ?? ''))
    expect(logo?.contentType).toBe('image/svg+xml')
    const beside = await besideKit(who)
    expect(beside.unmatchedFonts).toEqual(['Sf Pro Display'])
    expect(beside.looks?.looks.every((l) => l.sheetKey === null)).toBe(true)
  })

  it('fails cleanly when site-scrape fails or returns empty markdown, writing no core', async () => {
    const who = await flowWorkspace()
    expect((await scan(who, 'sleepyowl', { 'site-scrape': 'fail' })).ended.state).toBe('failed')
    const empty = await scan(who, 'sleepyowl', { 'site-scrape': { kind: 'text', text: '', json: { markdown: ' ' } } })
    expect(empty.ended).toMatchObject({ state: 'failed', error: 'the website gave no page to read' })
    const made = await db.select({ fn: aiCalls.function }).from(aiCalls).where(eq(aiCalls.jobId, empty.job))
    expect(made.map((c) => c.fn)).toEqual(['site-scrape'])
  })
})

describe('brand scan ads, rescans & look staging', () => {
  it('reads Rocketlane LinkedIn image ads, respects set-aside and removed/deleted ads on rescan, and keeps prior looks when group/card calls fail', async () => {
    const who = await flowWorkspace()
    const first = await scan(who, 'rocketlane', {
      'design-families': familiesAnswer([[1, 2, 3]]),
      screen: screenAnswer((label) => !label.includes('(instagram)')),
    })
    expect(first.ended.state).toBe('done')
    const linkedin = await pastAdsOf(who, 'linkedin')
    expect(linkedin.length).toBeGreaterThan(0)
    expect(await pastAdsOf(who, 'instagram')).toEqual([])

    const [removed] = linkedin
    if (!removed) throw new Error('expected linkedin ad')
    await db.update(pastAds).set({ removedAt: new Date(), fullRead: null }).where(eq(pastAds.id, removed.id))
    const beforeLooks = (await besideKit(who)).looks?.looks

    // Rescan: skips set-aside & removed ads, and preserves prior looks when looks-group fails.
    const again = await scan(who, 'rocketlane', { 'looks-group': 'fail' })
    expect(again.ended.state).toBe('done')
    expect(sent(again.requests, 'screen')).toEqual([])
    expect(sent(again.requests, 'full-read')).toEqual([])
    expect((await pastAdsOf(who, 'linkedin')).find((a) => a.id === removed.id)?.removedAt).not.toBeNull()
    expect((await besideKit(who)).looks?.looks).toEqual(beforeLooks)
  })

  it('writes core when screening fails, and honours corrected social accounts on rescan', async () => {
    const who = await flowWorkspace()
    const failedScreen = await scan(who, 'sleepyowl', { screen: 'fail' })
    expect(failedScreen.ended.state).toBe('done')
    expect(await pastAdsOf(who)).toEqual([])
    expect((await besideKit(who)).looks).not.toBeNull()

    await db
      .update(brandKits)
      .set({
        accounts: {
          ...NO_ACCOUNTS,
          corrected: { instagram: { link: 'https://www.instagram.com/otheraccount/', name: 'otheraccount' } },
        },
      })
      .where(eq(brandKits.brandId, who.brand))
    const corrected = await scan(who, 'sleepyowl', { posts: { kind: 'text', text: '', json: { items: [] } } })
    const postsReq = corrected.requests.find((r) => r.call.function === 'posts')
    expect(postsReq?.input.kind === 'scrape' && postsReq.input.target).toBe('otheraccount')
  })

  it('caps grouped looks at 5, deduplicates names case-insensitively, and drops looks whose card call failed', async () => {
    const on = runOf(await flowWorkspace())
    const look = (name: string, members = [1, 2, 3]) => ({
      name,
      what_makes_it: 'm',
      tells_apart: 'm',
      examples: members.slice(0, 3),
      members,
    })
    const ans = (json: unknown): CallOutput => ({ kind: 'text', text: '', json })

    const s1 = noLooks()
    await looksStaged(
      on,
      [BRAND_SCAN_CALL.looksGroup],
      {},
      async () => {},
      s1,
      new Map([
        [
          BRAND_SCAN_CALL.looksGroup,
          ans({ styles: ['A', 'B', 'A', 'b', 'C', 'D', 'E', 'F'].map((n) => look(n)), outliers: [] }),
        ],
      ]),
    )
    expect(s1.grouped.map((g) => g.name)).toEqual(['A', 'B', 'C', 'D', 'E'])

    const s2 = noLooks()
    const pic = await on.files.save(await pngOf(16, 16, [90, 90, 90, 255]), 'image/png')
    s2.designs = [1, 2, 3, 4, 5, 6].map((n) => ({
      lead: {
        pastAdId: `ad${n}`,
        source: 'meta',
        daysRunning: 10,
        fullRead: FullRead.parse(readOf(n, `H${n}`)),
        pictureKey: pic,
        notes: 'n',
        slides: [],
      } satisfies LookPastAd,
      repeats: [],
      varies: [],
    }))
    const answers = new Map<number, CallOutput>([
      [BRAND_SCAN_CALL.looksGroup, ans({ styles: [look('A', [1, 3, 5]), look('B', [2, 4, 6])], outliers: [] })],
      [
        LOOKS_ASSIGN_CALL_INDEXES[0] ?? -1,
        ans({ items: [1, 2, 3, 4, 5, 6].map((n) => ({ n, style: n % 2 === 1 ? 'A' : 'B', fit: 3 })) }),
      ],
      [LOOK_CARD_CALL_INDEXES[0] ?? -1, ans(madeUpCard([1, 2, 3, 9]))],
    ])
    await looksStaged(on, [BRAND_SCAN_CALL.looksGroup], {}, async () => {}, s2, answers)
    await looksStaged(on, LOOKS_ASSIGN_CALL_INDEXES, {}, async () => {}, s2, answers)
    await looksStaged(on, LOOK_CARD_CALL_INDEXES, {}, async () => {}, s2, answers)
    expect(s2.built).toBe(true)
    expect(s2.kit).toHaveLength(1)
    expect(s2.kit[0]?.stored).toMatchObject({ name: 'A', designs: 3, leads: ['ad1', 'ad3', 'ad5'] })
    expect(
      await db
        .select()
        .from(pastAds)
        .where(and(eq(pastAds.brandId, 'none'), isNotNull(pastAds.lookId))),
    ).toEqual([])
  })
})
