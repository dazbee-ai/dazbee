// The brand scan's accounts, ads and past ads, run end to end by the feature runner against Postgres, with every
// ScrapeCreators and OpenAI call answered from the recorded scans of Sleepy Owl and Rocketlane: which page and
// accounts it reads, which ads and posts it keeps as past ads and reads, what the profile is written from, what a
// second scan leaves alone, and what a failing stage or a person's correction changes.
import { and, asc, eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'

import { aiJobs, assets, brandKits, newId, pastAds } from '@dazbee/db'
import {
  AD_READ_CALL_INDEXES,
  AdReadAnswer,
  adReadOf,
  type BrandAccounts,
  NO_ACCOUNTS,
  PAST_AD_TAG,
} from '@dazbee/schema'

import { postCandidates, postsToPick } from '../functions/posts.ts'
import { db, memoryFiles } from '../test-ai.ts'
import { besideKit, type Brand, recordedOutput, scan } from './test-brand-scan.ts'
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

describe('the brand scan’s ads', () => {
  it('reads the page the site links to, never a namesake, and keeps its ads and posts as read past ads', async () => {
    const who = await flowWorkspace()
    const { ended, requests } = await scan(who, 'sleepyowl')
    expect(ended.state).toBe('done')
    expect(scraped(requests)).toEqual([
      ['ad-library', 'ads', SLEEPY_OWL_PAGE],
      ['ad-library', 'search', 'Sleepy Owl'],
      ['posts', undefined, 'sleepyowlcoffee'],
    ])

    const library = libraryAds('sleepyowl')
    const meta = await pastAdsOf(who, 'meta')
    expect(meta).toHaveLength(10)
    const kept = meta.map((ad) => library.find((each) => each.ad_archive_id === ad.sourceId))
    // Each ad once by its collation, the longest-running first, of the page's 23 ads in 20 collations.
    expect(new Set(kept.map((ad) => ad?.collation_id ?? ad?.ad_archive_id)).size).toBe(10)
    const starts = kept.map((ad) => ad?.start_date ?? 0).sort((a, b) => a - b)
    const collations = new Set<string>()
    const firstTen = library
      .filter((ad) => {
        const collation = ad.collation_id ?? ad.ad_archive_id
        if (collations.has(collation)) return false
        collations.add(collation)
        return true
      })
      .map((ad) => ad.start_date)
      .sort((a, b) => a - b)
      .slice(0, 10)
    expect(starts).toEqual(firstTen)
    expect(meta.every((ad) => ad.read !== null && ad.link?.startsWith('https://www.facebook.com/ads/library'))).toBe(
      true,
    )
    // Each ad keeps how long it had run, what it was where it ran, and its words.
    expect(meta.every((ad) => ad.daysRunning !== null && ad.daysRunning >= 0 && ad.adType !== null)).toBe(true)
    expect(meta.some((ad) => (ad.caption ?? '') !== '' || (ad.notes ?? '') !== '')).toBe(true)

    const posts = await pastAdsOf(who, 'instagram')
    expect(posts).toHaveLength(12)
    expect(posts.every((post) => post.read !== null)).toBe(true)
    const pictures = await db
      .select({ tags: assets.tags, name: assets.name })
      .from(assets)
      .innerJoin(pastAds, eq(pastAds.assetId, assets.id))
      .where(eq(pastAds.brandId, who.brand))
    expect(pictures).toHaveLength(22)
    expect(pictures.every((picture) => picture.tags.includes(PAST_AD_TAG))).toBe(true)
    expect(new Set(pictures.map((picture) => picture.name))).toEqual(new Set(['Sleepy Owl ad', 'Sleepy Owl post']))

    // The profile is written from the reads of the ads and posts, and the accounts.
    const prompt = profilePrompt(requests)
    expect(prompt).toContain('Ads running now on Meta (notes of 10, longest-running first)')
    expect(prompt).toContain('Instagram posts (notes of 12, those that sell with the product in the picture first)')
    expect(prompt).toContain(`"headline":${JSON.stringify(meta[0]?.read?.headline)}`)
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
    // 10 of the 15 single image ads, none of the document or message ads among the 24.
    expect(linkedin).toHaveLength(10)
    const recorded = recordedOutput('rocketlane', 'linkedin-ads').json as {
      ads: { id: string; adType: string }[]
    }
    const images = recorded.ads.filter((ad) => ad.adType === 'Single Image Ad').map((ad) => ad.id)
    expect(linkedin.map((ad) => ad.sourceId).sort()).toEqual(images.slice(0, 10).sort())
    expect(linkedin.every((ad) => ad.read !== null)).toBe(true)
    expect(await pastAdsOf(who, 'instagram')).toHaveLength(12)
    const prompt = profilePrompt(requests)
    expect(prompt).toContain('Ads running now on LinkedIn (notes of 10)')
    expect(prompt).not.toContain('Ads running now on Meta')
  })

  it('shows the pick each photo’s thumbnail, reads those it passes first, and deletes the thumbnails', async () => {
    const photos = postsToPick(postCandidates(recordedOutput('sleepyowl', 'posts')))
    const last = photos.length
    const json = { posts: [{ number: last, sells: true, shows: 'product', kind: 'own_ad' }] }
    const who = await flowWorkspace()
    const files = memoryFiles()
    const { ended, requests } = await scan(
      who,
      'sleepyowl',
      { 'post-pick': { kind: 'text', text: '', json } },
      { files },
    )
    expect(ended.state).toBe('done')
    const picks = requests.filter((request) => request.call.function === 'post-pick')
    expect(picks).toHaveLength(1)
    const pick = picks[0]?.input
    expect(pick?.kind === 'text' && [pick.pictures.length, pick.labels?.length]).toEqual([last, last])
    const firstRead = requests.find(
      (request) => request.call.function === 'ad-read' && request.call.index === AD_READ_CALL_INDEXES.instagram[0],
    )
    const passed = photos[last - 1]?.caption.slice(0, 40) ?? ''
    expect(firstRead?.input.kind === 'text' && firstRead.input.prompt.split('\n')[1]).toContain(passed)
    expect([...files.saved.keys()].filter((key) => key.startsWith('test/temporary/'))).toEqual([])
  })

  it('still keeps the most liked posts when the pick fails', async () => {
    const who = await flowWorkspace()
    expect((await scan(who, 'sleepyowl', { 'post-pick': 'fail' })).ended.state).toBe('done')
    expect(await pastAdsOf(who, 'instagram')).toHaveLength(12)
  })

  it('rescans only the posts since the last scan that picked, keeping the posts it kept', async () => {
    const posts = withAccount('sleepyowlcoffee')
    const who = await flowWorkspace()
    const first = await scan(who, 'sleepyowl', { posts })
    expect(scraped(first.requests).find(([fn]) => fn === 'posts')).toEqual(['posts', undefined, 'sleepyowlcoffee'])
    expect(postsRequest(first.requests)).not.toHaveProperty('since')
    const before = await pastAdsOf(who, 'instagram')
    expect(before).toHaveLength(12)

    // The rescan's list holds one new post; the posts kept before stay, read as they were.
    const fresh = withAccount('sleepyowlcoffee', [{ code: 'fresh', display_uri: FRESH, media_type: 8, like_count: 1 }])
    const again = await scan(who, 'sleepyowl', { posts: fresh })
    expect(again.ended.state).toBe('done')
    // The new post's picture can't be fetched: the pick sees a blank in its place, so every post keeps its number.
    const pick = again.requests.find((request) => request.call.function === 'post-pick')?.input
    const photos = postsToPick(postCandidates(fresh))
    expect(pick?.kind === 'text' && pick.pictures.length).toBe(photos.length)
    const [started] = await db.select({ at: aiJobs.createdAt }).from(aiJobs).where(eq(aiJobs.id, first.job))
    const since = Math.floor((started?.at.getTime() ?? 0) / 1000) - 24 * 60 * 60
    expect(postsRequest(again.requests)).toMatchObject({ since })
    const after = await pastAdsOf(who, 'instagram')
    expect(after.map((ad) => ad.id)).toEqual(expect.arrayContaining(before.map((ad) => ad.id)))
  })

  it('reads every post again for another account, and drops the posts it no longer keeps', async () => {
    const who = await flowWorkspace()
    await scan(who, 'sleepyowl', { posts: withAccount('sleepyowlcoffee') })
    const before = await pastAdsOf(who, 'instagram')
    const [dropped, deleted] = before
    if (!dropped || !deleted) throw new Error('no post kept')
    // The person deletes one post's picture from the library: its row stays, so it is never added back.
    await db.update(assets).set({ deletedAt: new Date() }).where(eq(assets.id, deleted.assetId))

    // The person corrects the brand's Instagram to another account, which the rescan reads from its first post.
    const instagram = { link: 'https://www.instagram.com/otheraccount/', name: 'otheraccount' }
    await db
      .update(brandKits)
      .set({ accounts: { ...NO_ACCOUNTS, corrected: { instagram } } })
      .where(eq(brandKits.brandId, who.brand))
    const others = withAccount('otheraccount')
    const items = others.json.items.filter((item) => item['code'] !== dropped.sourceId)
    const again = await scan(who, 'sleepyowl', { posts: { ...others, json: { items } } })
    expect(again.ended.state).toBe('done')
    expect(postsRequest(again.requests)).toMatchObject({ target: 'otheraccount' })
    expect(postsRequest(again.requests)).not.toHaveProperty('since')
    const after = await pastAdsOf(who, 'instagram')
    expect(after.map((ad) => ad.sourceId)).not.toContain(dropped.sourceId)
    expect(after.map((ad) => ad.id)).toContain(deleted.id)
    const [picture] = await db
      .select({ deletedAt: assets.deletedAt })
      .from(assets)
      .where(eq(assets.id, dropped.assetId))
    expect(picture?.deletedAt).not.toBeNull()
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
    expect(meta).toHaveLength(10)
    expect(meta.map((ad) => ad.sourceId)).not.toContain(oldest?.ad_archive_id)
  })

  it('reads no stored ad again, and never adds back or reads into the profile one the person removed', async () => {
    const who = await flowWorkspace()
    await scan(who, 'sleepyowl')
    const [removed] = await pastAdsOf(who, 'meta')
    if (!removed?.read) throw new Error('no past ad read')
    await db
      .update(pastAds)
      .set({ removedAt: new Date(), read: { ...removed.read, headline: 'Removed by the person' } })
      .where(eq(pastAds.id, removed.id))

    const again = await scan(who, 'sleepyowl')
    expect(again.ended.state).toBe('done')
    // Only the ad in the removed one's place is read: one picture in one call.
    const reads = again.requests.filter((request) => request.call.function === 'ad-read')
    expect(reads.map((request) => (request.input.kind === 'text' ? request.input.pictures.length : 0))).toEqual([1])
    const meta = await pastAdsOf(who, 'meta')
    expect(meta).toHaveLength(11)
    expect(meta.find((ad) => ad.id === removed.id)?.removedAt).not.toBeNull()
    const prompt = profilePrompt(again.requests)
    expect(prompt).toContain('Ads running now on Meta (notes of 10, longest-running first)')
    expect(prompt).not.toContain('Removed by the person')
  })

  it('never adds back an ad whose picture the person deleted from the library', async () => {
    const who = await flowWorkspace()
    await scan(who, 'sleepyowl')
    const [deleted] = await pastAdsOf(who, 'meta')
    if (!deleted) throw new Error('no past ad')
    await db.update(assets).set({ deletedAt: new Date() }).where(eq(assets.id, deleted.assetId))

    const again = await scan(who, 'sleepyowl')
    expect(again.ended.state).toBe('done')
    const reads = again.requests.filter((request) => request.call.function === 'ad-read')
    expect(reads.map((request) => (request.input.kind === 'text' ? request.input.pictures.length : 0))).toEqual([1])
    expect(await pastAdsOf(who, 'meta')).toHaveLength(11)
    const [asset] = await db.select().from(assets).where(eq(assets.id, deleted.assetId))
    expect(asset?.deletedAt).not.toBeNull()
  })

  it('reads an unread ad again from the picture stored, without fetching it', async () => {
    const who = await flowWorkspace()
    await scan(who, 'sleepyowl')
    const [unread] = await pastAdsOf(who, 'meta')
    if (!unread) throw new Error('no past ad')
    await db.update(pastAds).set({ pictureKey: 'test/stored', read: null }).where(eq(pastAds.id, unread.id))

    const again = await scan(who, 'sleepyowl')
    expect(again.ended.state).toBe('done')
    const reads = again.requests.filter((request) => request.call.function === 'ad-read')
    expect(reads.map((request) => (request.input.kind === 'text' ? request.input.pictures : []))).toEqual([
      ['test/stored'],
    ])
  })

  it('writes the reads a retried scan replays onto the ads they were made for', async () => {
    const who = await flowWorkspace()
    const crash = new AbortController()
    const taken = scan(
      who,
      'sleepyowl',
      { 'ad-read#7': 'fail' },
      { signal: crash.signal, onCall: async (fn) => void (fn === 'brand-profile' && crash.abort('taken-back')) },
    )
    await expect(taken).rejects.toBe('taken-back')
    const [job] = await db.select({ id: aiJobs.id }).from(aiJobs).where(eq(aiJobs.workspaceId, who.workspace))
    if (!job) throw new Error('no job')

    const again = await scan(who, 'sleepyowl', {}, { job: job.id })
    expect(again.ended.state).toBe('done')
    const reads = again.requests.filter((request) => request.call.function === 'ad-read')
    expect(reads.map((request) => request.call.index)).toEqual([7])
    const recorded = [6, 7].flatMap((index) =>
      AdReadAnswer.parse(recordedOutput('sleepyowl', 'ad-read', index).json).reads.map(
        (read) => adReadOf(read).headline,
      ),
    )
    const meta = await pastAdsOf(who, 'meta')
    expect(meta.map((ad) => ad.read?.headline).sort()).toEqual(recorded.sort())
  })

  it('reads an ad left unread again, deleting the picture it showed before when the picture changed', async () => {
    const who = await flowWorkspace()
    await scan(who, 'sleepyowl')
    const [unread] = await pastAdsOf(who, 'meta')
    if (!unread) throw new Error('no past ad')
    const [picture] = await db.select().from(assets).where(eq(assets.id, unread.assetId))
    if (!picture) throw new Error('no picture')
    const before = newId()
    await db.insert(assets).values({ ...picture, id: before, sha256: 'a picture the ad showed before' })
    // A past ad kept before its picture's original was stored is fetched again.
    await db.update(pastAds).set({ assetId: before, pictureKey: null, read: null }).where(eq(pastAds.id, unread.id))

    const again = await scan(who, 'sleepyowl')
    expect(again.ended.state).toBe('done')
    const [after] = (await pastAdsOf(who, 'meta')).filter((ad) => ad.id === unread.id)
    expect(after).toMatchObject({ assetId: picture.id })
    expect(after?.read).not.toBeNull()
    const [old] = await db.select().from(assets).where(eq(assets.id, before))
    expect(old?.deletedAt).not.toBeNull()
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
function scraped(requests: Awaited<ReturnType<typeof scan>>['requests']) {
  return requests
    .flatMap((request) =>
      request.input.kind === 'scrape' && !['site-scrape', 'shop'].includes(request.call.function)
        ? [[request.call.function, request.input.endpoint, request.input.target]]
        : [],
    )
    .sort((a, b) => a.join(' ').localeCompare(b.join(' ')))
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
function postsRequest(requests: Awaited<ReturnType<typeof scan>>['requests']) {
  return requests.find((request) => request.call.function === 'posts')?.input
}

/** The words the profile call of a scan was given. */
function profilePrompt(requests: Awaited<ReturnType<typeof scan>>['requests']): string {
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

/** The recorded page ads of `brand`. */
function libraryAds(brand: Brand): LibraryAd[] {
  return (recordedOutput(brand, 'ad-library', 4).json as { results: LibraryAd[] }).results
}
