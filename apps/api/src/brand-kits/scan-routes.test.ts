// The brand scan and rebuild routes, against Postgres from Docker Compose (`docker compose up -d --wait postgres`).
import { readFileSync } from 'node:fs'

import { and, eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'

import { aiSettingsOf } from '@dazbee/ai'
import { aiCalls, aiJobs, aiLedger, brandKits, brands, newId, pastAds } from '@dazbee/db'
import { type BrandLooks, BrandScanStatus } from '@dazbee/schema'

import { issueTokens, makeAccess } from '../agents/agent-accesses.ts'
import { addTeam, aiApp, endJob, jobRow, makeCall, scanApp, scanSettings, type Team } from '../ai/test-ai-api.ts'
import { THUMBNAIL_SIZE } from '../assets/thumbnails.ts'
import { addPerson, authorization, db, requestOf, storage } from '../test-api.ts'
import { png } from '../test-files.ts'
import { startBrandScan } from './brand-scan.ts'

/** The looks the brand kit lab built for a real brand, in the shape a kit stores them, for a rebuild to start from. */
const LOOKS = (
  JSON.parse(
    readFileSync(
      new URL('../../../../packages/schema/src/fixtures/brand-looks-wholetruth.json', import.meta.url),
      'utf8',
    ),
  ) as { kit: BrandLooks }
).kit

describe('brand scans', () => {
  /** Asks the app with scans on as `as` under the team's workspace. */
  const scanAsk = (team: Team, as: string, method: string, path: string, body?: unknown) =>
    requestOf(scanApp, as, method, `/workspaces/${team.workspace}${path}`, body)
  const scanPath = (team: Team, brandId = team.brand) => `/brands/${brandId}/scan`

  /** The next midnight in India, as an ISO time: when a scan refused for today's limits may start. */
  function nextIndiaMidnight() {
    const offset = 330 * 60_000
    const india = new Date(Date.now() + offset)
    return new Date(
      Date.UTC(india.getUTCFullYear(), india.getUTCMonth(), india.getUTCDate() + 1) - offset,
    ).toISOString()
  }

  /** Another brand of the team, with `website`. */
  async function addBrand(team: Team, website: string | null = 'harbour.example') {
    const id = `brand-${newId()}`
    await db.insert(brands).values({ id, workspaceId: team.workspace, name: 'Another', website })
    return id
  }

  it('saves the website given, starts a free scan and reads it stage by stage', async () => {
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
    expect(status).toMatchObject({
      state: 'waiting',
      stages: [
        { stage: 'site', state: 'waiting' },
        { stage: 'ads', state: 'waiting' },
        { stage: 'reads', state: 'waiting' },
        { stage: 'looks', state: 'waiting' },
        { stage: 'core', state: 'waiting' },
      ],
      failure: null,
      nextAt: nextIndiaMidnight(),
    })
    const job = await jobRow(status.job ?? '')
    expect(job).toMatchObject({
      kind: 'brand-scan',
      input: { brandId: team.brand, name: 'Harbour Coffee', website: 'https://harbour.example/' },
    })
    expect(await db.select().from(aiLedger).where(eq(aiLedger.jobId, job.id))).toEqual([])
    const [saved] = await db.select({ website: brands.website }).from(brands).where(eq(brands.id, team.brand))
    expect(saved?.website).toBe('https://harbour.example/')

    await makeCall(job.id, 0, { fn: 'site-scrape', output: { kind: 'text', text: '', json: {} } })
    await makeCall(job.id, 2, { fn: 'ad-library', output: 'running' })
    expect((await scanAsk(team, team.reviewer, 'GET', scanPath(team))).json).toMatchObject({
      state: 'running',
      stages: [
        { stage: 'site', state: 'done' },
        { stage: 'ads', state: 'running' },
        { stage: 'reads', state: 'waiting' },
        { stage: 'looks', state: 'waiting' },
        { stage: 'core', state: 'waiting' },
      ],
    })
    // A stage that read nothing, such as a brand with no ads to read, is done once a later one starts.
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
      stages: [
        { stage: 'site', state: 'done' },
        { stage: 'ads', state: 'done' },
        { stage: 'reads', state: 'done' },
        { stage: 'looks', state: 'done' },
        { stage: 'core', state: 'failed' },
      ],
      failure: 'other',
      endedAt: expect.any(String),
      nextAt: null,
    })
    // A failed scan isn't counted, so the brand may be scanned again today, from the website it saved.
    expect((await scanAsk(team, team.editor, 'POST', scanPath(team))).status).toBe(201)
  })

  it('gives how far a scan has got without where its pictures are stored, and each picture scaled down by its place', async () => {
    const team = await addTeam({ allowance: 0n })
    const started = await scanAsk(team, team.editor, 'POST', scanPath(team), { website: 'harbour.example' })
    const job = BrandScanStatus.parse(started.json).job ?? ''
    const key = `workspaces/${team.workspace}/temporary/${job}/one`
    await storage.put(key, png(800, 1000, 'scan picture'), 'image/png')
    const elsewhere = `workspaces/${newId()}/temporary/${job}/two`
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
      .where(eq(aiJobs.id, job))
    expect((await scanAsk(team, team.reviewer, 'GET', scanPath(team))).json).toMatchObject({ progress })
    expect((await scanAsk(team, team.reviewer, 'GET', scanPath(team))).json as { progress: object }).not.toHaveProperty(
      'progress.pictures',
    )

    const picture = await scanApp.request(`/workspaces/${team.workspace}${scanPath(team)}/${job}/pictures/0`, {
      headers: authorization(team.reviewer),
    })
    expect(picture.status).toBe(200)
    expect(picture.headers.get('content-type')).toBe('image/png')
    // Scaled down to a thumbnail: no side longer than THUMBNAIL_SIZE.
    const bytes = new Uint8Array(await picture.arrayBuffer())
    const view = new DataView(bytes.buffer)
    expect(Math.max(view.getUint32(16), view.getUint32(20))).toBe(THUMBNAIL_SIZE)
    // A picture of another workspace, a place past the last, a place that is no number and another brand's scan.
    for (const path of [`${job}/pictures/1`, `${job}/pictures/2`, `${job}/pictures/first`, `${newId()}/pictures/0`])
      expect((await scanAsk(team, team.reviewer, 'GET', `${scanPath(team)}/${path}`)).status).toBe(404)
    const other = await addBrand(team)
    expect((await scanAsk(team, team.reviewer, 'GET', `${scanPath(team, other)}/${job}/pictures/0`)).status).toBe(404)
  })

  it("says the site couldn't be read when its site call failed, and not when the scan was cancelled", async () => {
    const team = await addTeam()
    const started = await scanAsk(team, team.editor, 'POST', scanPath(team), { website: 'https://harbour.example' })
    const job = BrandScanStatus.parse(started.json).job ?? ''
    await makeCall(job, 0, { fn: 'site-scrape', output: 'failed' })
    await endJob(job, 'failed')
    expect((await scanAsk(team, team.editor, 'GET', scanPath(team))).json).toMatchObject({
      state: 'failed',
      stages: [
        { stage: 'site', state: 'failed' },
        { stage: 'ads', state: 'failed' },
        { stage: 'reads', state: 'failed' },
        { stage: 'looks', state: 'failed' },
        { stage: 'core', state: 'failed' },
      ],
      failure: 'site',
    })
    const again = await scanAsk(team, team.editor, 'POST', scanPath(team))
    const cancelled = BrandScanStatus.parse(again.json).job ?? ''
    await db.update(aiJobs).set({ state: 'cancelled', endedAt: new Date() }).where(eq(aiJobs.id, cancelled))
    expect((await scanAsk(team, team.editor, 'GET', scanPath(team))).json).toMatchObject({
      state: 'failed',
      failure: 'other',
    })
  })

  it('refuses a brand with no website, a link that is no website, and a Reviewer', async () => {
    const team = await addTeam()
    const none = await scanAsk(team, team.editor, 'POST', scanPath(team))
    expect(none).toEqual({
      status: 400,
      json: { error: 'Give the brand’s website, such as example.com', refusal: 'no-website', nextAt: null },
    })
    const tooLong = `harbour.example/${'a'.repeat(2030)}`
    for (const website of ['not a website', 'localhost', 'ftp://harbour.example', tooLong])
      expect([website, (await scanAsk(team, team.editor, 'POST', scanPath(team), { website })).status]).toEqual([
        website,
        400,
      ])
    expect((await scanAsk(team, team.reviewer, 'POST', scanPath(team), { website: 'harbour.example' })).status).toBe(
      403,
    )
    expect(await db.select().from(aiJobs).where(eq(aiJobs.workspaceId, team.workspace))).toEqual([])
    const [kept] = await db.select({ website: brands.website }).from(brands).where(eq(brands.id, team.brand))
    expect(kept?.website).toBeNull()
  })

  it('starts a free rebuild of the looks once a day a brand, and refuses a Reviewer', async () => {
    const team = await addTeam({ allowance: 0n })
    const rebuild = `/brands/${team.brand}/kit/rebuild`
    expect(await scanAsk(team, team.editor, 'POST', rebuild)).toMatchObject({
      status: 404,
      json: { refusal: 'no-looks' },
    })
    await db.insert(brandKits).values({ brandId: team.brand, workspaceId: team.workspace, looks: LOOKS })
    const readPastAd = (sourceId: string) =>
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
    await readPastAd('post-1')
    expect(await scanAsk(team, team.editor, 'POST', rebuild)).toMatchObject({
      status: 409,
      json: { refusal: 'no-past-ads' },
    })
    await readPastAd('post-2')
    const looks = `/brands/${team.brand}/kit/looks`
    expect(await scanAsk(team, team.editor, 'GET', looks)).toMatchObject({
      status: 200,
      json: { rebuild: { going: false, nextAt: null } },
    })
    expect((await scanAsk(team, team.reviewer, 'POST', rebuild)).status).toBe(403)
    const started = await scanAsk(team, team.editor, 'POST', rebuild)
    expect(started.status).toBe(201)
    const job = await jobRow((started.json as { job: string }).job)
    expect(job).toMatchObject({ kind: 'kit-rebuild', input: { brandId: team.brand } })
    expect(await db.select().from(aiLedger).where(eq(aiLedger.jobId, job.id))).toEqual([])
    // Another tab sees the rebuild going, and a second one the same day is refused in a rebuild's own words.
    expect(await scanAsk(team, team.editor, 'GET', looks)).toMatchObject({
      status: 200,
      json: { rebuild: { going: true, nextAt: nextIndiaMidnight() } },
    })
    expect(await scanAsk(team, team.editor, 'POST', rebuild)).toMatchObject({
      status: 429,
      json: {
        error: 'This brand’s looks were rebuilt today; rebuild them again tomorrow',
        refusal: 'brand-limit',
        nextAt: nextIndiaMidnight(),
      },
    })
  })

  it('refuses a scan while the brand’s looks are rebuilt, and a rebuild while the brand is scanned', async () => {
    const withReadAds = async (team: Team) => {
      await db
        .insert(brandKits)
        .values({ brandId: team.brand, workspaceId: team.workspace, looks: LOOKS })
        .onConflictDoUpdate({ target: brandKits.brandId, set: { looks: LOOKS } })
      for (const sourceId of ['post-1', 'post-2'])
        await db.insert(pastAds).values({
          id: newId(),
          workspaceId: team.workspace,
          brandId: team.brand,
          assetId: team.picture,
          pictureKey: `workspaces/${team.workspace}/originals/${sourceId}`,
          source: 'instagram',
          sourceId,
          fullRead: { texts: [] } as never,
        })
    }
    const busy = {
      status: 409,
      json: {
        error: 'This brand’s kit is being scanned or rebuilt; try again when that ends',
        refusal: 'busy',
        nextAt: null,
      },
    }
    const rebuilt = await addTeam({ allowance: 0n })
    await withReadAds(rebuilt)
    expect((await scanAsk(rebuilt, rebuilt.editor, 'POST', `/brands/${rebuilt.brand}/kit/rebuild`)).status).toBe(201)
    expect(await scanAsk(rebuilt, rebuilt.editor, 'POST', scanPath(rebuilt), { website: 'harbour.example' })).toEqual(
      busy,
    )

    const scanned = await addTeam({ allowance: 0n })
    expect(
      (await scanAsk(scanned, scanned.editor, 'POST', scanPath(scanned), { website: 'harbour.example' })).status,
    ).toBe(201)
    await withReadAds(scanned)
    expect(await scanAsk(scanned, scanned.editor, 'POST', `/brands/${scanned.brand}/kit/rebuild`)).toEqual(busy)
  })

  it('scans a brand once a day and a workspace three brands a day, saying when the next may start', async () => {
    const team = await addTeam()
    expect((await scanAsk(team, team.editor, 'POST', scanPath(team), { website: 'harbour.example' })).status).toBe(201)
    expect(await scanAsk(team, team.editor, 'POST', scanPath(team))).toEqual({
      status: 429,
      json: {
        error: 'This brand was scanned today; scan it again tomorrow',
        refusal: 'brand-limit',
        nextAt: nextIndiaMidnight(),
      },
    })
    const more = [await addBrand(team), await addBrand(team), await addBrand(team)]
    for (const id of more.slice(0, 2))
      expect((await scanAsk(team, team.editor, 'POST', scanPath(team, id))).status).toBe(201)
    expect(await scanAsk(team, team.editor, 'POST', scanPath(team, more[2]))).toEqual({
      status: 429,
      json: {
        error: 'This workspace scanned as many brands as it may today; scan again tomorrow',
        refusal: 'workspace-limit',
        nextAt: nextIndiaMidnight(),
      },
    })
    expect((await scanAsk(team, team.editor, 'GET', scanPath(team, more[2]))).json).toMatchObject({
      state: 'none',
      nextAt: nextIndiaMidnight(),
    })
  })

  it('is off without the scrapers’ keys, and then saves nothing', async () => {
    const team = await addTeam()
    const path = `/workspaces/${team.workspace}${scanPath(team)}`
    expect((await requestOf(aiApp, team.editor, 'GET', path)).json).toMatchObject({ state: 'off', job: null })
    expect(await requestOf(aiApp, team.editor, 'POST', path, { website: 'harbour.example' })).toEqual({
      status: 503,
      json: { error: 'Website scans are off here', refusal: 'off', nextAt: null },
    })
    const made = await requestOf(aiApp, team.editor, 'POST', `/workspaces/${team.workspace}/brands`, {
      name: 'Off',
      website: 'https://off.example',
    })
    expect(made.status).toBe(201)
    expect(await db.select().from(aiJobs).where(eq(aiJobs.workspaceId, team.workspace))).toEqual([])
  })

  it('scans a brand made with a website, and not one made without', async () => {
    const team = await addTeam()
    const make = async (body: object) =>
      ((await scanAsk(team, team.editor, 'POST', '/brands', body)).json as { id: string }).id
    const scanned = await make({ name: 'Sleepy', website: 'https://sleepy.example' })
    const plain = await make({ name: 'Plain' })
    expect((await scanAsk(team, team.editor, 'GET', scanPath(team, scanned))).json).toMatchObject({ state: 'waiting' })
    expect((await scanAsk(team, team.editor, 'GET', scanPath(team, plain))).json).toMatchObject({ state: 'none' })
  })

  it('lets an agent session start a scan and read it', async () => {
    const team = await addTeam()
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
    const ask = async (method: string, body?: unknown) => {
      const response = await scanApp.request(`/workspaces/${team.workspace}${scanPath(team)}`, {
        method,
        headers: { 'content-type': 'application/json', authorization: `Bearer ${accessToken}` },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      })
      return { status: response.status, json: (await response.json()) as unknown }
    }
    expect(await ask('POST', { website: 'harbour.example' })).toMatchObject({ status: 201, json: { state: 'waiting' } })
    expect(await ask('GET')).toMatchObject({ status: 200, json: { state: 'waiting' } })
  })

  it('is refused while AI is stopped for the day, and writes nothing', async () => {
    const team = await addTeam()
    const editor = await addPerson([[team.workspace, 'editor']])
    const starter = { workspace: team.workspace, brand: { id: team.brand, name: 'Harbour Coffee' }, member: editor.id }
    const refused = await db
      .transaction(async (tx) => {
        const { spendingStop } = await aiSettingsOf(tx)
        // A call that cost the whole stop today, seen only inside this transaction, which is rolled back.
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
    expect(refused).toEqual({ ok: false, refusal: 'stopped', nextAt: null })
    const [kept] = await db.select({ website: brands.website }).from(brands).where(eq(brands.id, team.brand))
    expect(kept?.website).toBeNull()
  })
})
