// The brand scan's accounts, ads and past ads, run end to end by the feature runner against Postgres, with every
// ScrapeCreators call answered from the recorded scans of Sleepy Owl and Rocketlane, and each screen and full read
// made up from what it is sent: which page and accounts it reads, which ads and posts it collects, screens, keeps as
// past ads and reads in full, what a second scan leaves alone, and what a failing stage or a person's correction
// changes.
import { and, asc, eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'

import { aiJobs, assets, brandKits, newId, pastAds } from '@dazbee/db'
import { type BrandAccounts, FULL_READ_CALL_INDEXES, NO_ACCOUNTS, PAST_AD_TAG } from '@dazbee/schema'

import { collectedMetaAds, metaAdsOf } from '../functions/ad-library.ts'
import { ITEMS_A_READ } from '../functions/full-read.ts'
import { collectedPosts } from '../functions/posts.ts'
import { db, memoryFiles } from '../test-ai.ts'
import { writeLeads } from './past-ads.ts'
import { besideKit, type Brand, familiesAnswer, recordedOutput, runOf, scan, screenAnswer } from './test-brand-scan.ts'
import { type FlowWorkspace, flowWorkspace } from './test-features.ts'

/** The Sleepy Owl page the scan must find among the search's namesakes. */
const SLEEPY_OWL_PAGE = '631432006996993'

/** A new post's picture, which no test site serves, so the post is left out. */
const FRESH = 'https://cdn.example/fresh.jpg'

/** The recorded Sleepy Owl page ads, each as the ad library gave it. */
type LibraryAd = {
  ad_archive_id: string
  collation_id: string | null
  start_date: number
  snapshot: Record<string, unknown>
}

/** The requests a scan's seller was sent. */
type Requests = Awaited<ReturnType<typeof scan>>['requests']

describe('the brand scan’s ads', () => {
  it('reads the page the site links to, never a namesake, and keeps every ad and post it screens as kept', async () => {
    const who = await flowWorkspace()
    const files = memoryFiles()
    const { ended, requests } = await scan(who, 'sleepyowl', {}, { files })
    expect(ended.state).toBe('done')
    expect(scraped(requests)).toEqual([
      ['ad-library', 'ads', SLEEPY_OWL_PAGE],
      ['ad-library', 'search', 'Sleepy Owl'],
      ['posts', undefined, 'sleepyowlcoffee'],
    ])

    // Every live image ad once by its collation, the longest-running first, then every photo post.
    const library = collectedMetaAds(metaAdsOf(recordedOutput('sleepyowl', 'ad-library', 4)), () => false)
    const photos = collectedPosts(recordedOutput('sleepyowl', 'posts'), () => false)
    const meta = await pastAdsOf(who, 'meta')
    expect(meta.map((ad) => ad.sourceId).sort()).toEqual(library.map((ad) => ad.sourceId).sort())
    expect(meta.every((ad) => ad.link?.startsWith('https://www.facebook.com/ads/library'))).toBe(true)
    // Each ad keeps how long it had run, what it was where it ran, and its words.
    expect(meta.every((ad) => ad.daysRunning !== null && ad.daysRunning >= 0 && ad.adType !== null)).toBe(true)
    expect(meta.some((ad) => (ad.caption ?? '') !== '' || (ad.notes ?? '') !== '')).toBe(true)
    const posts = await pastAdsOf(who, 'instagram')
    expect(posts.map((ad) => ad.sourceId).sort()).toEqual(photos.map((ad) => ad.sourceId).sort())

    // Each kept item holds its screen and its full read, made from its own stored picture.
    const kept = [...meta, ...posts]
    expect(kept.every((ad) => ad.screen?.keep === true && ad.fullRead?.texts[0]?.words === ad.pictureKey)).toBe(true)
    const pictures = await db
      .select({ tags: assets.tags, name: assets.name })
      .from(assets)
      .innerJoin(pastAds, eq(pastAds.assetId, assets.id))
      .where(eq(pastAds.brandId, who.brand))
    expect(pictures).toHaveLength(kept.length)
    expect(pictures.every((picture) => picture.tags.includes(PAST_AD_TAG))).toBe(true)
    expect(new Set(pictures.map((picture) => picture.name))).toEqual(new Set(['Sleepy Owl ad', 'Sleepy Owl post']))

    // The screen is sent 24 items a call, the ads first, each first picture at 512 px in low detail.
    const screens = sent(requests, 'screen')
    const items = library.length + photos.length
    expect(screens.map((screen) => screen.labels?.length)).toEqual(
      Array.from({ length: Math.ceil(items / 24) }, (_, i) => Math.min(24, items - i * 24)),
    )
    expect(screens[0]?.labels?.[0]).toMatch(/^Item 1 \(meta\)\. Notes: paid Meta /)
    expect(screens.flatMap((screen) => screen.views ?? [])).toEqual(
      Array.from({ length: items }, () => ({ side: 512, detail: 'low' })),
    )
    // The full read is sent three items a call, up to three pictures each, at 1024 px in high detail.
    const reads = sent(requests, 'full-read')
    expect(reads).toHaveLength(Math.ceil(items / 3))
    for (const read of reads) {
      const firsts = (read.labels ?? []).filter((label) => /^Item \d+\. /.test(label))
      expect(firsts.length).toBeLessThanOrEqual(3)
      expect(read.pictures.length).toBeLessThanOrEqual(9)
      expect(read.views).toEqual(read.pictures.map(() => ({ side: 1024, detail: 'high' })))
    }
    // The pictures the calls only looked at are deleted.
    expect([...files.saved.keys()].filter((key) => key.startsWith('test/temporary/'))).toEqual([])

    expect((await besideKit(who)).accounts).toEqual({
      found: {
        instagram: { link: 'https://www.instagram.com/sleepyowlcoffee/', name: 'sleepyowlcoffee' },
        facebook: { link: 'https://www.facebook.com/sleepyowlcoffee', id: SLEEPY_OWL_PAGE, name: 'Sleepy Owl Coffee' },
        linkedin: null,
      },
      corrected: {},
    } satisfies BrandAccounts)
  })

  it('reads a B2B brand’s LinkedIn image ads, and the Instagram its Facebook page names', async () => {
    const who = await flowWorkspace()
    const { ended, requests } = await scan(who, 'rocketlane')
    expect(ended.state).toBe('done')
    expect(scraped(requests)).toEqual([
      ['ad-library', 'ads', '100773121957190'],
      ['ad-library', 'search', 'Rocketlane'],
      ['linkedin-ads', 'byName', 'rocketlane'],
      ['posts', undefined, 'rocketlanehq'],
    ])
    expect(await pastAdsOf(who, 'meta')).toEqual([])
    const linkedin = await pastAdsOf(who, 'linkedin')
    // Every single image ad, none of the document or message ads among the 24.
    const recorded = recordedOutput('rocketlane', 'linkedin-ads').json as { ads: { id: string; adType: string }[] }
    const images = recorded.ads.filter((ad) => ad.adType === 'Single Image Ad').map((ad) => ad.id)
    expect(linkedin.map((ad) => ad.sourceId).sort()).toEqual(images.sort())
    expect(linkedin.every((ad) => ad.fullRead !== null)).toBe(true)
    expect(sent(requests, 'screen')[0]?.labels?.[0]).toMatch(/^Item 1 \(linkedin\)\. Notes: paid LinkedIn ad/)
  })

  it('keeps no item the screen sets aside, remembers it, and screens and reads nothing again on a rescan', async () => {
    const who = await flowWorkspace()
    const first = await scan(who, 'sleepyowl', { screen: screenAnswer((label) => !label.includes('(instagram)')) })
    expect(first.ended.state).toBe('done')
    const photos = collectedPosts(recordedOutput('sleepyowl', 'posts'), () => false)
    expect(await pastAdsOf(who, 'instagram')).toEqual([])
    expect((await kitOf(who)).setAside.sort()).toEqual(photos.map((post) => `instagram:${post.sourceId}`).sort())
    const meta = await pastAdsOf(who, 'meta')
    expect(meta.length).toBeGreaterThan(0)

    const again = await scan(who, 'sleepyowl')
    expect(again.ended.state).toBe('done')
    expect(sent(again.requests, 'screen')).toEqual([])
    expect(sent(again.requests, 'full-read')).toEqual([])
    expect(await pastAdsOf(who, 'instagram')).toEqual([])
    expect((await pastAdsOf(who, 'meta')).map((ad) => ad.fullRead)).toEqual(meta.map((ad) => ad.fullRead))
    expect((await kitOf(who)).setAside).toHaveLength(photos.length)
  })

  it('keeps no past ad when the screen fails, and still writes the profile', async () => {
    const who = await flowWorkspace()
    const { ended } = await scan(who, 'sleepyowl', { screen: 'fail' })
    expect(ended.state).toBe('done')
    expect(await pastAdsOf(who)).toEqual([])
    expect((await besideKit(who)).profile).not.toBeNull()
  })

  it('collects every post again on a rescan, screening only the new one and keeping the posts it kept', async () => {
    const posts = withAccount('sleepyowlcoffee')
    const who = await flowWorkspace()
    await scan(who, 'sleepyowl', { posts })
    const before = await pastAdsOf(who, 'instagram')
    expect(before.length).toBeGreaterThan(0)

    // The rescan's list holds one new post, whose picture can't be fetched: only it is screened, and it is left out.
    const fresh = withAccount('sleepyowlcoffee', [{ code: 'fresh', display_uri: FRESH, media_type: 1, like_count: 1 }])
    const again = await scan(who, 'sleepyowl', { posts: fresh })
    expect(again.ended.state).toBe('done')
    expect(postsRequest(again.requests)).not.toHaveProperty('since')
    expect(sent(again.requests, 'screen').map((screen) => screen.labels?.length)).toEqual([1])
    const after = await pastAdsOf(who, 'instagram')
    expect(after.map((ad) => ad.id).sort()).toEqual(before.map((ad) => ad.id).sort())
  })

  it('drops a past ad the screen now sets aside, and the picture only it showed', async () => {
    const who = await flowWorkspace()
    await scan(who, 'sleepyowl')
    const [ad] = await pastAdsOf(who, 'meta')
    if (!ad) throw new Error('no past ads')
    await db.update(pastAds).set({ screen: null }).where(eq(pastAds.id, ad.id))

    const again = await scan(who, 'sleepyowl', { screen: screenAnswer(() => false) })
    expect(again.ended.state).toBe('done')
    expect(sent(again.requests, 'screen').map((screen) => screen.labels?.length)).toEqual([1])
    expect((await pastAdsOf(who, 'meta')).map((each) => each.id)).not.toContain(ad.id)
    const [asset] = await db.select().from(assets).where(eq(assets.id, ad.assetId))
    expect(asset?.deletedAt).not.toBeNull()
    expect((await kitOf(who)).setAside).toContain(`meta:${ad.sourceId}`)
  })

  it('reads every post of another account the person corrected to, from its first post', async () => {
    const who = await flowWorkspace()
    await scan(who, 'sleepyowl', { posts: withAccount('sleepyowlcoffee') })
    const instagram = { link: 'https://www.instagram.com/otheraccount/', name: 'otheraccount' }
    await db
      .update(brandKits)
      .set({ accounts: { ...NO_ACCOUNTS, corrected: { instagram } } })
      .where(eq(brandKits.brandId, who.brand))
    const again = await scan(who, 'sleepyowl', { posts: withAccount('otheraccount') })
    expect(again.ended.state).toBe('done')
    expect(postsRequest(again.requests)).toMatchObject({ target: 'otheraccount' })
    expect(postsRequest(again.requests)).not.toHaveProperty('since')
  })

  it('skips a video ad, however long it has run', async () => {
    const who = await flowWorkspace()
    const page = recordedOutput('sleepyowl', 'ad-library', 4)
    const results = libraryAds('sleepyowl')
    const oldest = [...results].sort((a, b) => a.start_date - b.start_date)[0]
    const video = results.map((ad) =>
      ad === oldest ? { ...ad, snapshot: { ...ad.snapshot, display_format: 'VIDEO', videos: [{}] } } : ad,
    )
    const { ended } = await scan(who, 'sleepyowl', {
      'ad-library#4': { ...page, json: { ...(page.json as object), results: video } },
    })
    expect(ended.state).toBe('done')
    const meta = await pastAdsOf(who, 'meta')
    expect(meta.length).toBeGreaterThan(0)
    expect(meta.map((ad) => ad.sourceId)).not.toContain(oldest?.ad_archive_id)
  })

  it('never adds back, screens or reads an ad the person removed or whose picture they deleted', async () => {
    const who = await flowWorkspace()
    await scan(who, 'sleepyowl')
    const [removed, deleted] = await pastAdsOf(who, 'meta')
    if (!removed || !deleted) throw new Error('no past ads')
    await db.update(pastAds).set({ removedAt: new Date(), fullRead: null }).where(eq(pastAds.id, removed.id))
    await db.update(pastAds).set({ fullRead: null }).where(eq(pastAds.id, deleted.id))
    await db.update(assets).set({ deletedAt: new Date() }).where(eq(assets.id, deleted.assetId))
    const count = (await pastAdsOf(who, 'meta')).length

    const again = await scan(who, 'sleepyowl')
    expect(again.ended.state).toBe('done')
    expect(sent(again.requests, 'screen')).toEqual([])
    expect(sent(again.requests, 'full-read')).toEqual([])
    const meta = await pastAdsOf(who, 'meta')
    expect(meta).toHaveLength(count)
    expect(meta.find((ad) => ad.id === removed.id)?.removedAt).not.toBeNull()
    const [asset] = await db.select().from(assets).where(eq(assets.id, deleted.assetId))
    expect(asset?.deletedAt).not.toBeNull()
  })

  it('reads a kept ad without its full read again from the picture stored, without fetching it', async () => {
    const who = await flowWorkspace()
    await scan(who, 'sleepyowl')
    const unread = (await pastAdsOf(who, 'meta')).find((ad) => ad.adType === 'IMAGE')
    if (!unread) throw new Error('no single image ad')
    await db.update(pastAds).set({ pictureKey: 'test/stored', fullRead: null }).where(eq(pastAds.id, unread.id))

    const again = await scan(who, 'sleepyowl')
    expect(again.ended.state).toBe('done')
    expect(sent(again.requests, 'screen')).toEqual([])
    expect(sent(again.requests, 'full-read').map((read) => read.pictures)).toEqual([['test/stored']])
    const [after] = (await pastAdsOf(who, 'meta')).filter((ad) => ad.id === unread.id)
    expect(after?.fullRead?.texts[0]?.words).toBe('test/stored')
  })

  it('writes the screens and reads a retried scan replays onto the items they were made for', async () => {
    const who = await flowWorkspace()
    const crash = new AbortController()
    const failed = FULL_READ_CALL_INDEXES[1] ?? 0
    const taken = scan(
      who,
      'sleepyowl',
      { [`full-read#${failed}`]: 'fail' },
      { signal: crash.signal, onCall: async (fn) => void (fn === 'brand-profile' && crash.abort('taken-back')) },
    )
    await expect(taken).rejects.toBe('taken-back')
    const [job] = await db.select({ id: aiJobs.id }).from(aiJobs).where(eq(aiJobs.workspaceId, who.workspace))
    if (!job) throw new Error('no job')

    const again = await scan(who, 'sleepyowl', {}, { job: job.id })
    expect(again.ended.state).toBe('done')
    expect(sent(again.requests, 'screen')).toEqual([])
    expect(again.requests.filter((request) => request.call.function === 'full-read').map((r) => r.call.index)).toEqual([
      failed,
    ])
    const kept = await pastAdsOf(who)
    expect(kept.length).toBeGreaterThan(3)
    expect(kept.every((ad) => ad.fullRead?.texts[0]?.words === ad.pictureKey)).toBe(true)
  })

  it('gives a retried scan’s calls the items its first attempt planned, whatever changed between them', async () => {
    const who = await flowWorkspace()
    const crash = new AbortController()
    const failed = FULL_READ_CALL_INDEXES[1] ?? 0
    const taken = scan(
      who,
      'sleepyowl',
      { posts: 'fail', [`full-read#${failed}`]: 'fail' },
      { signal: crash.signal, onCall: async (fn) => void (fn === 'brand-profile' && crash.abort('taken-back')) },
    )
    await expect(taken).rejects.toBe('taken-back')
    const [job] = await db.select({ id: aiJobs.id }).from(aiJobs).where(eq(aiJobs.workspaceId, who.workspace))
    if (!job) throw new Error('no job')
    // Between the attempts the person removes the first past ad, and the posts list that failed now answers.
    const [first] = await pastAdsOf(who, 'meta')
    if (!first) throw new Error('no past ads')
    await db.update(pastAds).set({ removedAt: new Date() }).where(eq(pastAds.id, first.id))

    const again = await scan(who, 'sleepyowl', {}, { job: job.id })
    expect(again.ended.state).toBe('done')
    expect(sent(again.requests, 'screen')).toEqual([])
    expect(again.requests.filter((request) => request.call.function === 'full-read').map((r) => r.call.index)).toEqual([
      failed,
    ])
    expect(await pastAdsOf(who, 'instagram')).toEqual([])
    const kept = await pastAdsOf(who)
    expect(kept.length).toBeGreaterThan(3)
    expect(kept.every((ad) => ad.fullRead?.texts[0]?.words === ad.pictureKey)).toBe(true)
  })

  it('folds a retried scan’s repeats onto the same past ads when fewer items are collected the second time', async () => {
    const who = await flowWorkspace()
    const crash = new AbortController()
    const failed = FULL_READ_CALL_INDEXES[1] ?? 0
    const families = familiesAnswer([
      [1, 2, 3],
      [4, 5],
    ])
    const first = await scan(
      who,
      'sleepyowl',
      { 'design-families': families, [`full-read#${failed}`]: 'fail' },
      { signal: crash.signal, onCall: async (fn) => void (fn === 'brand-profile' && crash.abort('taken-back')) },
    ).catch((error: unknown) => error)
    expect(first).toBe('taken-back')
    const [job] = await db.select({ id: aiJobs.id }).from(aiJobs).where(eq(aiJobs.workspaceId, who.workspace))
    if (!job) throw new Error('no job')
    const leads = new Map((await pastAdsOf(who)).map((ad) => [ad.id, ad.leadId]))
    expect([...leads.values()].filter((lead) => lead !== null)).toHaveLength(3)
    // Between the attempts the person says the brand has no Facebook page, so its page's ads aren't collected again.
    const accounts = { ...NO_ACCOUNTS, corrected: { facebook: null } }
    await db
      .insert(brandKits)
      .values({ brandId: who.brand, workspaceId: who.workspace, accounts })
      .onConflictDoUpdate({ target: brandKits.brandId, set: { accounts } })

    const again = await scan(who, 'sleepyowl', { 'design-families': families }, { job: job.id })
    expect(again.ended.state).toBe('done')
    expect(sent(again.requests, 'screen')).toEqual([])
    const reads = sent(again.requests, 'full-read')
    expect(reads).toHaveLength(1)
    expect(reads[0]?.labels?.length).toBe(ITEMS_A_READ)
    expect(new Map((await pastAdsOf(who)).map((ad) => [ad.id, ad.leadId]))).toEqual(leads)
  })

  it('leads each design by its first version the person hasn’t removed, and leaves no lead naming a lead', async () => {
    const who = await flowWorkspace()
    await scan(who, 'sleepyowl')
    const [a, b, c, d, e] = (await pastAdsOf(who)).map((ad) => ({ pastAdId: ad.id }))
    if (!a || !b || !c || !d || !e) throw new Error('too few past ads')
    const on = runOf(who)
    const leadOf = async (ad: { pastAdId: string }) =>
      (await db.select({ leadId: pastAds.leadId }).from(pastAds).where(eq(pastAds.id, ad.pastAdId)))[0]?.leadId

    await writeLeads(on, who.brand, [{ lead: a, repeats: [b, c] }])
    expect(await leadOf(b)).toBe(a.pastAdId)
    // A later scan makes `a` a repeat of `d`: `b` and `c`, which named `a`, stand alone rather than name a repeat.
    await writeLeads(on, who.brand, [{ lead: d, repeats: [a] }])
    expect([await leadOf(a), await leadOf(b), await leadOf(c), await leadOf(d)]).toEqual([d.pastAdId, null, null, null])

    // With `d` removed, its design is led by its first version left: `a`.
    await db.update(pastAds).set({ removedAt: new Date() }).where(eq(pastAds.id, d.pastAdId))
    await writeLeads(on, who.brand, [{ lead: d, repeats: [a, e] }])
    expect([await leadOf(a), await leadOf(d), await leadOf(e)]).toEqual([null, a.pastAdId, a.pastAdId])
  })

  it('draws the read past ads on numbered grids and folds each design’s repeats onto its heaviest version', async () => {
    const who = await flowWorkspace()
    const { ended, requests } = await scan(who, 'sleepyowl', {
      'design-families': familiesAnswer([
        [1, 2, 3],
        [4, 5],
      ]),
    })
    expect(ended.state).toBe('done')
    const [families] = requests.filter((request) => request.call.function === 'design-families')
    if (families?.input.kind !== 'text') throw new Error('no families call')
    // One line a past ad read, numbered in the order collected, each told by its days and headline (its picture's key).
    const lines = families.input.prompt.split('\n').filter((line) => /^\d+ \(/.test(line))
    const ads = await pastAdsOf(who)
    expect(lines).toHaveLength(ads.length)
    expect(families.input.pictures).toHaveLength(Math.ceil(ads.length / 20))
    expect(families.input.views?.every((view) => view.side === 2048 && view.detail === 'high')).toBe(true)

    const byLine = lines.map((line) => {
      const [, days, key] = /^\d+ \((?:ad, (\d+) days|post|ad)\): "(.*)"$/.exec(line) ?? []
      const ad = ads.find((each) => each.pictureKey === key)
      if (!ad) throw new Error(`no past ad for ${line}`)
      return { ad, days: Number(days ?? 0) }
    })
    for (const members of [byLine.slice(0, 3), byLine.slice(3, 5)]) {
      const lead = [...members].sort((a, b) => Math.min(b.days, 180) - Math.min(a.days, 180))[0]?.ad
      for (const { ad } of members) {
        const [after] = await db.select({ leadId: pastAds.leadId }).from(pastAds).where(eq(pastAds.id, ad.id))
        expect(after?.leadId).toBe(ad.id === lead?.id ? null : lead?.id)
      }
    }
    expect(ads.filter((ad) => ad.leadId !== null)).toHaveLength(3)

    // A rescan that finds no families leaves every past ad a design of its own.
    await scan(who, 'sleepyowl')
    expect((await pastAdsOf(who)).filter((ad) => ad.leadId !== null)).toEqual([])
  })

  it('groups the designs into looks, sorts each into one, and writes its look on every version of it', async () => {
    const who = await flowWorkspace()
    const { ended, requests } = await scan(who, 'sleepyowl', {
      'design-families': familiesAnswer([
        [1, 2, 3],
        [4, 5],
      ]),
    })
    expect(ended.state).toBe('done')
    const ads = await pastAdsOf(who)
    const leads = ads.filter((ad) => ad.leadId === null)
    const [group] = requests.filter((request) => request.call.function === 'looks-group')
    if (group?.input.kind !== 'text') throw new Error('no group call')
    // One picture a design, its lead's, small and in low detail.
    expect(group.input.labels).toHaveLength(leads.length)
    expect([...group.input.pictures].sort()).toEqual(leads.map((ad) => ad.pictureKey).sort())
    expect(group.input.views?.every((view) => view.side === 384 && view.detail === 'low')).toBe(true)
    const assigns = sent(requests, 'looks-assign')
    expect(assigns).toHaveLength(Math.ceil(leads.length / 12))
    expect(assigns.flatMap((assign) => assign.labels?.filter((label) => label.endsWith('to sort')) ?? [])).toHaveLength(
      leads.length,
    )

    // Both made-up looks hold three or more designs, so every past ad is in one, a repeat in its lead's.
    expect(new Set(ads.map((ad) => ad.lookId)).size).toBe(2)
    for (const ad of ads) {
      const lead = ads.find((each) => each.id === (ad.leadId ?? ad.id))
      expect(ad).toMatchObject({ lookId: lead?.lookId, fit: 3 })
      expect(ad.lookId).not.toBeNull()
    }
  })

  it('fetches again an ad kept before its picture was stored, deleting the picture it showed before', async () => {
    const who = await flowWorkspace()
    await scan(who, 'sleepyowl')
    const [old] = await pastAdsOf(who, 'meta')
    if (!old) throw new Error('no past ad')
    const [picture] = await db.select().from(assets).where(eq(assets.id, old.assetId))
    if (!picture) throw new Error('no picture')
    const before = newId()
    await db.insert(assets).values({ ...picture, id: before, sha256: 'a picture the ad showed before' })
    // A past ad an earlier scan kept before pictures were stored or screened.
    await db
      .update(pastAds)
      .set({ assetId: before, pictureKey: null, screen: null, fullRead: null })
      .where(eq(pastAds.id, old.id))

    const again = await scan(who, 'sleepyowl')
    expect(again.ended.state).toBe('done')
    expect(sent(again.requests, 'screen').map((screen) => screen.labels?.length)).toEqual([1])
    const [after] = (await pastAdsOf(who, 'meta')).filter((ad) => ad.id === old.id)
    expect(after).toMatchObject({ assetId: picture.id })
    expect(after?.fullRead).not.toBeNull()
    const [shown] = await db.select().from(assets).where(eq(assets.id, before))
    expect(shown?.deletedAt).not.toBeNull()
  })

  it('writes the profile from the site alone when ScrapeCreators fails', async () => {
    const who = await flowWorkspace()
    const { ended, requests } = await scan(who, 'sleepyowl', { 'ad-library': 'fail', posts: 'fail' })
    expect(ended.state).toBe('done')
    const prompt = profilePrompt(requests)
    expect(prompt).toContain('Ads running now: none read.')
    expect(prompt).toContain('Social posts: none read.')
    expect(await pastAdsOf(who)).toEqual([])
    expect((await besideKit(who)).profile).not.toBeNull()
  })

  it('reads the accounts the person corrected in place of those the site links to, keeping the corrections', async () => {
    const who = await flowWorkspace()
    const corrected: BrandAccounts['corrected'] = {
      facebook: { link: 'https://www.facebook.com/getsleepyowl', id: '100411665727651' },
      instagram: null,
    }
    await db
      .insert(brandKits)
      .values({ brandId: who.brand, workspaceId: who.workspace, accounts: { ...NO_ACCOUNTS, corrected } })
    const { ended, requests } = await scan(who, 'sleepyowl', {
      'ad-library#4': { kind: 'text', text: '', json: { results: [] } },
    })
    expect(ended.state).toBe('done')
    expect(scraped(requests)).toEqual([['ad-library', 'ads', '100411665727651']])
    const { accounts } = await besideKit(who)
    expect(accounts?.corrected).toEqual(corrected)
    expect(accounts?.found.instagram?.name).toBe('sleepyowlcoffee')
  })
})

/**
 * The scraping requests a scan's seller was sent, as their function, endpoint and target, sorted: the calls of a stage
 * are made at once, in no set order.
 */
function scraped(requests: Requests) {
  return requests
    .flatMap((request) =>
      request.input.kind === 'scrape' && !['site-scrape', 'shop'].includes(request.call.function)
        ? [[request.call.function, request.input.endpoint, request.input.target]]
        : [],
    )
    .sort((a, b) => a.join(' ').localeCompare(b.join(' ')))
}

/** The text calls of `fn` a scan's seller was sent, in the order of their places. */
function sent(requests: Requests, fn: 'screen' | 'full-read' | 'looks-assign') {
  return requests
    .filter((request) => request.call.function === fn)
    .sort((a, b) => a.call.index - b.call.index)
    .flatMap((request) => (request.input.kind === 'text' ? [request.input] : []))
}

/** Sleepy Owl's recorded posts as account `handle`'s, with `added` before them. */
function withAccount(handle: string, added: Record<string, unknown>[] = []) {
  const posts = recordedOutput('sleepyowl', 'posts')
  const json = posts.json as { items: Record<string, unknown>[] }
  const items: Record<string, unknown>[] = [...added, ...json.items].map((item) => ({
    ...item,
    user: { username: handle },
  }))
  return { ...posts, json: { ...json, items } }
}

/** The posts call a scan's seller was sent. */
function postsRequest(requests: Requests) {
  return requests.find((request) => request.call.function === 'posts')?.input
}

/** The words the profile call of a scan was given. */
function profilePrompt(requests: Requests): string {
  const profile = requests.find((request) => request.call.function === 'brand-profile')
  if (profile?.input.kind !== 'text') throw new Error('no profile call')
  return profile.input.prompt
}

/** The brand's past ads, from `source` or every place, the longest-running first. */
async function pastAdsOf(who: FlowWorkspace, source?: 'meta' | 'instagram' | 'linkedin') {
  return db
    .select()
    .from(pastAds)
    .where(and(eq(pastAds.brandId, who.brand), source ? eq(pastAds.source, source) : undefined))
    .orderBy(asc(pastAds.startedAt), asc(pastAds.sourceId))
}

/** The brand's kit row: what it remembers the screen set aside. */
async function kitOf(who: FlowWorkspace) {
  const [kit] = await db
    .select({ setAside: brandKits.setAside })
    .from(brandKits)
    .where(and(eq(brandKits.brandId, who.brand), eq(brandKits.workspaceId, who.workspace)))
  return { setAside: kit?.setAside ?? [] }
}

/** The recorded page ads of `brand`. */
function libraryAds(brand: Brand): LibraryAd[] {
  return (recordedOutput(brand, 'ad-library', 4).json as { results: LibraryAd[] }).results
}
