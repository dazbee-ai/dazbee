// Brand scan & kit rebuild routes, scan view (website, past ads, account corrections, Products feed),
// and readSitePage HTML extraction & hostile-input bounded-time safety.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { and, eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'

import { aiSettingsOf } from '@dazbee/ai'
import { aiCalls, aiJobs, aiLedger, brandKits, brands, feedRows, feeds, newId, pastAds } from '@dazbee/db'
import { AccountCorrected, type BrandLooks, BrandScanStatus, BrandScanView } from '@dazbee/schema'

import { issueTokens, makeAccess } from '../agents/agent-accesses.ts'
import { addTeam, aiApp, endJob, jobRow, makeCall, scanApp, scanSettings, type Team } from '../ai/test-ai-api.ts'
import { THUMBNAIL_SIZE } from '../assets/thumbnails.ts'
import { addPerson, authorization, db, requestOf, storage } from '../test-api.ts'
import { png } from '../test-files.ts'
import { startBrandScan } from './brand-scan.ts'
import { readSitePage } from './site-page.ts'

const HARBOUR = readFileSync(join(import.meta.dirname, 'test-websites', 'harbour.html'), 'utf8')
const LOOKS = (
  JSON.parse(
    readFileSync(
      new URL('../../../../packages/schema/src/fixtures/brand-looks-wholetruth.json', import.meta.url),
      'utf8',
    ),
  ) as { kit: BrandLooks }
).kit

function nextIndiaMidnight() {
  const offset = 330 * 60_000
  const india = new Date(Date.now() + offset)
  return new Date(Date.UTC(india.getUTCFullYear(), india.getUTCMonth(), india.getUTCDate() + 1) - offset).toISOString()
}

const scanAsk = (team: Team, as: string, method: string, path: string, body?: unknown) =>
  requestOf(scanApp, as, method, `/workspaces/${team.workspace}${path}`, body)
const scanPath = (team: Team, brandId = team.brand) => `/brands/${brandId}/scan`

async function addBrand(team: Team, website: string | null = 'harbour.example') {
  const id = `brand-${newId()}`
  await db.insert(brands).values({ id, workspaceId: team.workspace, name: 'Another', website })
  return id
}

describe('brand scans & rebuilds', () => {
  it('runs a free scan stage-by-stage, strips progress storage keys while serving scaled thumbnails, and distinguishes site vs cancelled failures', async () => {
    const team = await addTeam({ allowance: 0n })
    expect((await scanAsk(team, team.editor, 'GET', scanPath(team))).json).toEqual({
      state: 'none',
      job: null,
      stages: [],
      failure: null,
      createdAt: null,
      endedAt: null,
      nextAt: null,
      progress: null,
    })

    const started = await scanAsk(team, team.editor, 'POST', scanPath(team), { website: ' harbour.example ' })
    expect(started.status).toBe(201)
    const status = BrandScanStatus.parse(started.json)
    expect(status).toMatchObject({ state: 'waiting', failure: null, nextAt: nextIndiaMidnight() })
    const job = await jobRow(status.job ?? '')
    expect(job).toMatchObject({
      kind: 'brand-scan',
      input: { brandId: team.brand, name: 'Harbour Coffee', website: 'https://harbour.example/' },
    })
    expect(await db.select().from(aiLedger).where(eq(aiLedger.jobId, job.id))).toEqual([])
    const [saved] = await db.select({ website: brands.website }).from(brands).where(eq(brands.id, team.brand))
    expect(saved?.website).toBe('https://harbour.example/')

    // Progress pictures are stripped from JSON and served as scaled thumbnails with workspace/brand isolation.
    const key = `workspaces/${team.workspace}/temporary/${job.id}/one`
    await storage.put(key, png(800, 1000, 'scan picture'), 'image/png')
    const elsewhere = `workspaces/${newId()}/temporary/${job.id}/two`
    const tile = { source: 'meta', setAside: false, pastAdId: null, lead: null, look: null } as const
    const progress = {
      step: 'screening',
      colours: ['#E0262B'],
      logo: null,
      looks: [],
      tiles: [
        { ...tile, key: 'meta:1', picture: 0 },
        { ...tile, key: 'meta:2', picture: 1 },
      ],
    }
    await db
      .update(aiJobs)
      .set({ progress: { ...progress, pictures: [key, elsewhere] } })
      .where(eq(aiJobs.id, job.id))
    const withProgress = await scanAsk(team, team.reviewer, 'GET', scanPath(team))
    expect(withProgress.json).toMatchObject({ progress })
    expect(withProgress.json as { progress: object }).not.toHaveProperty('progress.pictures')

    const picture = await scanApp.request(`/workspaces/${team.workspace}${scanPath(team)}/${job.id}/pictures/0`, {
      headers: authorization(team.reviewer),
    })
    expect(picture.status).toBe(200)
    const bytes = new Uint8Array(await picture.arrayBuffer())
    const view = new DataView(bytes.buffer)
    expect(Math.max(view.getUint32(16), view.getUint32(20))).toBe(THUMBNAIL_SIZE)
    for (const path of [
      `${job.id}/pictures/1`,
      `${job.id}/pictures/2`,
      `${job.id}/pictures/first`,
      `${newId()}/pictures/0`,
    ])
      expect((await scanAsk(team, team.reviewer, 'GET', `${scanPath(team)}/${path}`)).status).toBe(404)
    const otherBrand = await addBrand(team)
    expect(
      (await scanAsk(team, team.reviewer, 'GET', `${scanPath(team, otherBrand)}/${job.id}/pictures/0`)).status,
    ).toBe(404)

    // Stage progression: skipped empty stages mark done once a later stage runs; failed scan is uncounted for retry.
    await makeCall(job.id, 0, { fn: 'site-scrape', output: { kind: 'text', text: '', json: {} } })
    await makeCall(job.id, 2, { fn: 'ad-library', output: 'running' })
    await db
      .update(aiCalls)
      .set({ state: 'done' })
      .where(and(eq(aiCalls.jobId, job.id), eq(aiCalls.callIndex, 2)))
    await makeCall(job.id, 140, { fn: 'brand-core', output: 'running' })
    expect((await scanAsk(team, team.reviewer, 'GET', scanPath(team))).json).toMatchObject({
      state: 'running',
      stages: [
        { stage: 'site', state: 'done' },
        { stage: 'ads', state: 'done' },
        { stage: 'reads', state: 'done' },
        { stage: 'looks', state: 'done' },
        { stage: 'core', state: 'running' },
      ],
    })
    await endJob(job.id, 'failed')
    expect((await scanAsk(team, team.editor, 'GET', scanPath(team))).json).toMatchObject({
      state: 'failed',
      failure: 'other',
      nextAt: null,
    })

    // Failed site-scrape reports failure: 'site'; cancelled job reports failure: 'other'.
    const retry = BrandScanStatus.parse((await scanAsk(team, team.editor, 'POST', scanPath(team))).json).job ?? ''
    await makeCall(retry, 0, { fn: 'site-scrape', output: 'failed' })
    await endJob(retry, 'failed')
    expect((await scanAsk(team, team.editor, 'GET', scanPath(team))).json).toMatchObject({
      state: 'failed',
      failure: 'site',
    })
    const third = BrandScanStatus.parse((await scanAsk(team, team.editor, 'POST', scanPath(team))).json).job ?? ''
    await db.update(aiJobs).set({ state: 'cancelled', endedAt: new Date() }).where(eq(aiJobs.id, third))
    expect((await scanAsk(team, team.editor, 'GET', scanPath(team))).json).toMatchObject({
      state: 'failed',
      failure: 'other',
    })
  })

  it('enforces scan auth (Reviewer 403, agent allowed), validation, off-mode, auto-scan, daily/workspace limits, and spending-stop refusal', async () => {
    // Missing/bad website & Reviewer 403 write nothing.
    const team = await addTeam()
    expect(await scanAsk(team, team.editor, 'POST', scanPath(team))).toEqual({
      status: 400,
      json: { error: 'Give the brand’s website, such as example.com', refusal: 'no-website', nextAt: null },
    })
    for (const website of [
      'not a website',
      'localhost',
      'ftp://harbour.example',
      `harbour.example/${'a'.repeat(2030)}`,
    ])
      expect((await scanAsk(team, team.editor, 'POST', scanPath(team), { website })).status).toBe(400)
    expect((await scanAsk(team, team.reviewer, 'POST', scanPath(team), { website: 'harbour.example' })).status).toBe(
      403,
    )
    expect(await db.select().from(aiJobs).where(eq(aiJobs.workspaceId, team.workspace))).toEqual([])

    // Off-mode (aiApp without scan keys) answers off / 503 and writes nothing.
    const offPath = `/workspaces/${team.workspace}${scanPath(team)}`
    expect((await requestOf(aiApp, team.editor, 'GET', offPath)).json).toMatchObject({ state: 'off', job: null })
    expect(await requestOf(aiApp, team.editor, 'POST', offPath, { website: 'harbour.example' })).toEqual({
      status: 503,
      json: { error: 'Website scans are off here', refusal: 'off', nextAt: null },
    })

    // Spending-stop refusal (rolled-back tx) writes nothing.
    const editor = await addPerson([[team.workspace, 'editor']])
    const starter = { workspace: team.workspace, brand: { id: team.brand, name: 'Harbour Coffee' }, member: editor.id }
    const stopped = await db
      .transaction(async (tx) => {
        const { spendingStop } = await aiSettingsOf(tx)
        await tx.insert(aiCalls).values({
          id: newId(),
          jobId: 'spent',
          workspaceId: 'spent',
          callIndex: 0,
          try: 1,
          attempt: 1,
          feature: 'calls',
          function: 'reading',
          preset: 'luna',
          kind: 'text',
          model: 'test',
          seller: 'test',
          state: 'done',
          realCost: spendingStop,
        })
        const result = await startBrandScan({ db, ...scanSettings, on: true }, starter, 'harbour.example', tx)
        throw Object.assign(new Error('roll back'), { result })
      })
      .catch((error: { result?: unknown }) => error.result)
    expect(stopped).toEqual({ ok: false, refusal: 'stopped', nextAt: null })
    expect(
      (await db.select({ website: brands.website }).from(brands).where(eq(brands.id, team.brand)))[0]?.website,
    ).toBeNull()

    // Agent write session can start and read a scan; brand limit (1/day) and workspace limit (3/day) enforced.
    const owner = await addPerson([[team.workspace, 'owner']])
    const accessId = await makeAccess(db, {
      userId: owner.id,
      workspaceId: team.workspace,
      brandIds: null,
      writes: true,
      clientId: null,
      clientName: 'Claude Code',
    })
    const { accessToken } = await issueTokens(db, accessId, new Date())
    const agentAsk = async (method: string, body?: unknown) => {
      const response = await scanApp.request(`/workspaces/${team.workspace}${scanPath(team)}`, {
        method,
        headers: { 'content-type': 'application/json', authorization: `Bearer ${accessToken}` },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      })
      return { status: response.status, json: (await response.json()) as unknown }
    }
    expect(await agentAsk('POST', { website: 'harbour.example' })).toMatchObject({
      status: 201,
      json: { state: 'waiting' },
    })
    expect(await agentAsk('GET')).toMatchObject({ status: 200, json: { state: 'waiting' } })

    expect(await scanAsk(team, team.editor, 'POST', scanPath(team))).toEqual({
      status: 429,
      json: {
        error: 'This brand was scanned today; scan it again tomorrow',
        refusal: 'brand-limit',
        nextAt: nextIndiaMidnight(),
      },
    })

    // Creating a brand with a website auto-scans (counts as brand #2); brand without website does not; 4th brand hits workspace limit.
    const autoBrand = (
      (await scanAsk(team, team.editor, 'POST', '/brands', { name: 'Sleepy', website: 'https://sleepy.example' }))
        .json as { id: string }
    ).id
    const plainBrand = ((await scanAsk(team, team.editor, 'POST', '/brands', { name: 'Plain' })).json as { id: string })
      .id
    expect((await scanAsk(team, team.editor, 'GET', scanPath(team, autoBrand))).json).toMatchObject({
      state: 'waiting',
    })
    expect((await scanAsk(team, team.editor, 'GET', scanPath(team, plainBrand))).json).toMatchObject({ state: 'none' })

    const thirdBrand = await addBrand(team)
    const fourthBrand = await addBrand(team)
    expect((await scanAsk(team, team.editor, 'POST', scanPath(team, thirdBrand))).status).toBe(201)
    expect(await scanAsk(team, team.editor, 'POST', scanPath(team, fourthBrand))).toEqual({
      status: 429,
      json: {
        error: 'This workspace scanned as many brands as it may today; scan again tomorrow',
        refusal: 'workspace-limit',
        nextAt: nextIndiaMidnight(),
      },
    })
  })

  it('runs free kit rebuilds with prerequisites, 1/day brand limit, Reviewer 403, and bidirectional scan/rebuild busy exclusion', async () => {
    const team = await addTeam({ allowance: 0n })
    const rebuild = `/brands/${team.brand}/kit/rebuild`
    expect(await scanAsk(team, team.editor, 'POST', rebuild)).toMatchObject({
      status: 404,
      json: { refusal: 'no-looks' },
    })

    await db.insert(brandKits).values({ brandId: team.brand, workspaceId: team.workspace, looks: LOOKS })
    const addAd = (sourceId: string) =>
      db.insert(pastAds).values({
        id: newId(),
        workspaceId: team.workspace,
        brandId: team.brand,
        assetId: team.picture,
        pictureKey: `workspaces/${team.workspace}/originals/${sourceId}`,
        source: 'instagram',
        sourceId,
        fullRead: { texts: [] } as never,
      })
    await addAd('post-1')
    expect(await scanAsk(team, team.editor, 'POST', rebuild)).toMatchObject({
      status: 409,
      json: { refusal: 'no-past-ads' },
    })

    await addAd('post-2')
    expect((await scanAsk(team, team.reviewer, 'POST', rebuild)).status).toBe(403)
    const started = await scanAsk(team, team.editor, 'POST', rebuild)
    expect(started.status).toBe(201)
    const job = await jobRow((started.json as { job: string }).job)
    expect(job).toMatchObject({ kind: 'kit-rebuild', input: { brandId: team.brand } })
    expect(await db.select().from(aiLedger).where(eq(aiLedger.jobId, job.id))).toEqual([])
    expect(await scanAsk(team, team.editor, 'GET', `/brands/${team.brand}/kit/looks`)).toMatchObject({
      status: 200,
      json: { rebuild: { going: true, nextAt: nextIndiaMidnight() } },
    })
    expect(await scanAsk(team, team.editor, 'POST', rebuild)).toMatchObject({
      status: 429,
      json: { refusal: 'brand-limit', nextAt: nextIndiaMidnight() },
    })
    // Scan refused while rebuild is active.
    const busy = {
      status: 409,
      json: {
        error: 'This brand’s kit is being scanned or rebuilt; try again when that ends',
        refusal: 'busy',
        nextAt: null,
      },
    }
    expect(await scanAsk(team, team.editor, 'POST', scanPath(team), { website: 'harbour.example' })).toEqual(busy)

    // Rebuild refused while scan is active.
    const scanned = await addTeam({ allowance: 0n })
    expect(
      (await scanAsk(scanned, scanned.editor, 'POST', scanPath(scanned), { website: 'harbour.example' })).status,
    ).toBe(201)
    await db
      .insert(brandKits)
      .values({ brandId: scanned.brand, workspaceId: scanned.workspace, looks: LOOKS })
      .onConflictDoUpdate({ target: brandKits.brandId, set: { looks: LOOKS } })
    for (const sourceId of ['p1', 'p2'])
      await db.insert(pastAds).values({
        id: newId(),
        workspaceId: scanned.workspace,
        brandId: scanned.brand,
        assetId: scanned.picture,
        pictureKey: `workspaces/${scanned.workspace}/originals/${sourceId}`,
        source: 'instagram',
        sourceId,
        fullRead: { texts: [] } as never,
      })
    expect(await scanAsk(scanned, scanned.editor, 'POST', `/brands/${scanned.brand}/kit/rebuild`)).toEqual(busy)
  })

  it('serves /kit/scanned (website, past ads, account corrections + Refresh limit, scanned Products feed) with Reviewer guards', async () => {
    const team = await addTeam({ allowance: 0n })
    const ask = (as: string, method: string, path: string, body?: unknown) =>
      requestOf(scanApp, as, method, `/workspaces/${team.workspace}/brands/${team.brand}${path}`, body)
    const view = async (as = team.editor) => BrandScanView.parse((await ask(as, 'GET', '/kit/scanned')).json)

    expect(await view(team.reviewer)).toEqual({
      website: null,
      unmatchedFonts: [],
      accounts: null,
      pastAds: [],
      productsFeed: null,
    })

    // Website save & validation.
    expect(await ask(team.editor, 'PUT', '/website', { website: ' harbour.example ' })).toEqual({
      status: 200,
      json: { website: 'https://harbour.example/' },
    })
    for (const website of ['not a website', 'localhost', 'ftp://harbour.example', ''])
      expect((await ask(team.editor, 'PUT', '/website', { website })).status).toBe(400)
    expect((await ask(team.reviewer, 'PUT', '/website', { website: 'other.example' })).status).toBe(403)

    // Past ads remove/restore & scanned Products feed count (ignoring user-created feeds).
    const adId = newId()
    await db.insert(pastAds).values({
      id: adId,
      workspaceId: team.workspace,
      brandId: team.brand,
      assetId: team.picture,
      source: 'meta',
      sourceId: 'ad-1',
      link: 'https://harbour.example/beans',
      startedAt: new Date('2026-09-01T00:00:00Z'),
    })
    const manualFeed = newId()
    const scannedFeed = newId()
    await db.insert(feeds).values([
      { id: manualFeed, workspaceId: team.workspace, brandId: team.brand, name: 'Prices', variables: [] },
      {
        id: scannedFeed,
        workspaceId: team.workspace,
        brandId: team.brand,
        name: 'Products',
        variables: [],
        fromScan: true,
      },
    ])
    await db.insert(feedRows).values([
      { id: newId(), feedId: manualFeed, position: 0, values: {} },
      { id: newId(), feedId: scannedFeed, position: 0, values: {} },
      { id: newId(), feedId: scannedFeed, position: 1, values: {} },
    ])
    expect(await view()).toMatchObject({
      website: 'https://harbour.example/',
      pastAds: [{ id: adId, source: 'meta' }],
      productsFeed: { id: scannedFeed, products: 2 },
    })
    expect((await ask(team.reviewer, 'PATCH', `/kit/past-ads/${adId}`, { removed: true })).status).toBe(403)
    expect((await ask(team.editor, 'PATCH', `/kit/past-ads/${adId}`, { removed: true })).status).toBe(204)
    expect((await view()).pastAds).toEqual([])
    expect((await ask(team.editor, 'PATCH', `/kit/past-ads/${adId}`, { removed: false })).status).toBe(204)
    expect((await view()).pastAds).toHaveLength(1)

    // Account corrections: validation, Reviewer 403, first starts Refresh, second hits brand-limit while saving.
    expect((await ask(team.reviewer, 'PUT', '/kit/accounts/instagram', { link: 'instagram.com/harbour' })).status).toBe(
      403,
    )
    expect((await ask(team.editor, 'PUT', '/kit/accounts/tiktok', { link: 'instagram.com/harbour' })).status).toBe(404)
    expect((await ask(team.editor, 'PUT', '/kit/accounts/instagram', { link: 'not a link' })).status).toBe(400)
    const first = AccountCorrected.parse(
      (await ask(team.editor, 'PUT', '/kit/accounts/instagram', { link: 'instagram.com/harbour' })).json,
    )
    expect(first).toMatchObject({
      accounts: { corrected: { instagram: { link: 'https://instagram.com/harbour' } } },
      scan: { state: 'waiting' },
      refused: null,
    })
    const second = AccountCorrected.parse(
      (await ask(team.editor, 'PUT', '/kit/accounts/facebook', { link: null })).json,
    )
    expect(second.scan).toBeNull()
    expect(second.refused).toMatchObject({ refusal: 'brand-limit', nextAt: expect.any(String) })
    expect((await view()).accounts?.corrected).toEqual({
      instagram: { link: 'https://instagram.com/harbour' },
      facebook: null,
    })
  })
})

describe('readSitePage', () => {
  it('extracts site metadata, logo (ignoring scripts/buttons), OG tags, Google Fonts cap, and resists hostile HTML in bounded time', () => {
    const page = readSitePage(HARBOUR, new URL('https://harbour.test/'))
    expect(page.title).toBe('Harbour & Pine Coffee · Small-batch roasters')
    expect(page.blocked).toBe(false)
    expect(page.stylesheets).toEqual(['https://harbour.test/assets/site.css?v=42'])
    expect(page.themeColor).toBe('#1f4d3a')
    expect(page.icons).toEqual([
      { url: 'https://harbour.test/favicon.ico', size: 48, type: null },
      { url: 'https://harbour.test/icon.svg', size: 0, type: 'image/svg+xml' },
      { url: 'https://harbour.test/apple-touch-icon.png', size: 180, type: null },
    ])
    expect(page.shareImage).toBe('https://harbour.test/share/summer-blend.jpg')
    expect(page.logo?.kind).toBe('svg')
    expect(page.logo?.kind === 'svg' && page.logo.markup).toMatch(
      /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 180 48"/,
    )
    expect(page.googleFonts).toEqual([
      { family: 'Fraunces', weights: [600, 800] },
      { family: 'Work Sans', weights: [400, 500, 700] },
    ])
    expect(page.classes.button).toEqual(new Set(['menu-toggle', 'btn', 'btn-primary', 'btn-secondary']))
    expect(page.styles).toContain('p.note { color: #6b6b6b }')

    // OG entities decoded once; scripts and button icons ignored for logo.
    const og = readSitePage(
      '<html><head><title>Plain</title><meta property="og:title" content="Long-table &amp; summer lunches"><meta property="og:site_name" content="A &amp;amp; B"></head></html>',
      new URL('https://tablestories.test/'),
    )
    expect([og.shareTitle, og.siteName]).toEqual(['Long-table & summer lunches', 'A &amp; B'])
    const bare = readSitePage('<title>Plain</title>', new URL('https://x.test/'))
    expect([bare.shareTitle, bare.siteName]).toEqual([null, null])
    expect(
      readSitePage(
        '<script>document.write("<header><svg class=logo><path d=M0/></svg></header>")</script><header><button><svg class="icon"><path d="M0 0h9"/></svg></button></header>',
        new URL('https://a.test/'),
      ).logo,
    ).toBeNull()

    // Google Fonts capped at 20 families and hostile ReDoS inputs stay linear/fast.
    const link = `<link rel="stylesheet" href="https://fonts.googleapis.com/css?${'family=A|B|C&'.repeat(150)}">`
    const hostiles = [
      link.repeat(10),
      '<'.repeat(100_000),
      `<a ${'b '.repeat(50_000)}`,
      `<a href="${'x'.repeat(100_000)}`,
      '<header><a class="logo" href="/"><svg>'.padEnd(100_000, '<svg>'),
      `<script>${'</'.repeat(50_000)}`,
      `<div class="${'c '.repeat(50_000)}">`,
      Array.from({ length: 5_000 }, (_, i) => `<i class="c${i}">`).join(''),
      `<!--${'-'.repeat(100_000)}`,
    ]
    const started = performance.now()
    const results = hostiles.map((html) => readSitePage(html, new URL('https://hostile.test/')))
    expect(performance.now() - started).toBeLessThan(2_000)
    expect(results[0]?.googleFonts).toHaveLength(20)
  })
})
