// What the kit page reads of the brand's scans, and the brand's website, past ads and account corrections, against
// Postgres from Docker Compose (`docker compose up -d --wait postgres`).
import { eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'

import { brands, feedRows, feeds, newId, pastAds } from '@dazbee/db'
import { AccountCorrected, BrandScanView } from '@dazbee/schema'

import { addTeam, aiApp, scanApp, type Team } from '../ai/test-ai-api.ts'
import { db, requestOf } from '../test-api.ts'

/** Asks the app as `as` under the team's brand. */
const ask = (team: Team, as: string, method: string, path: string, body?: unknown) =>
  requestOf(aiApp, as, method, `/workspaces/${team.workspace}/brands/${team.brand}${path}`, body)

/** What the kit page reads of the team's brand. */
async function view(team: Team, as = team.editor) {
  return BrandScanView.parse((await ask(team, as, 'GET', '/kit/scanned')).json)
}

describe('what the scans learned', () => {
  it('reads as nothing scanned before a scan, to a Reviewer too', async () => {
    const team = await addTeam({ allowance: 0n })
    const nothing = { website: null, unmatchedFonts: [], accounts: null, pastAds: [], productsFeed: null }
    expect(await view(team)).toEqual(nothing)
    expect(await view(team, team.reviewer)).toEqual(nothing)
  })
})

describe("the brand's website", () => {
  it('saves the website given as an https link, refusing one that is no website and a Reviewer', async () => {
    const team = await addTeam({ allowance: 0n })
    expect(await ask(team, team.editor, 'PUT', '/website', { website: ' harbour.example ' })).toEqual({
      status: 200,
      json: { website: 'https://harbour.example/' },
    })
    expect((await view(team)).website).toBe('https://harbour.example/')
    for (const website of ['not a website', 'localhost', 'ftp://harbour.example', ''])
      expect([website, (await ask(team, team.editor, 'PUT', '/website', { website })).status]).toEqual([website, 400])
    expect((await ask(team, team.reviewer, 'PUT', '/website', { website: 'other.example' })).status).toBe(403)
    const [kept] = await db.select({ website: brands.website }).from(brands).where(eq(brands.id, team.brand))
    expect(kept?.website).toBe('https://harbour.example/')
  })
})

describe('past ads', () => {
  it('removes a past ad from the page and puts it back, refusing a Reviewer', async () => {
    const team = await addTeam({ allowance: 0n })
    const id = newId()
    await db.insert(pastAds).values({
      id,
      workspaceId: team.workspace,
      brandId: team.brand,
      assetId: team.picture,
      source: 'meta',
      sourceId: 'ad-1',
      link: 'https://harbour.example/beans',
      startedAt: new Date('2026-09-01T00:00:00Z'),
    })
    expect((await view(team)).pastAds).toEqual([
      {
        id,
        assetId: team.picture,
        source: 'meta',
        link: 'https://harbour.example/beans',
        startedAt: '2026-09-01T00:00:00.000Z',
      },
    ])
    expect((await ask(team, team.reviewer, 'PATCH', `/kit/past-ads/${id}`, { removed: true })).status).toBe(403)
    expect((await ask(team, team.editor, 'PATCH', `/kit/past-ads/${id}`, { removed: true })).status).toBe(204)
    expect((await view(team)).pastAds).toEqual([])
    const [row] = await db.select({ removedAt: pastAds.removedAt }).from(pastAds).where(eq(pastAds.id, id))
    expect(row?.removedAt).toBeInstanceOf(Date)
    expect((await ask(team, team.editor, 'PATCH', `/kit/past-ads/${id}`, { removed: false })).status).toBe(204)
    expect((await view(team)).pastAds).toHaveLength(1)
    expect((await ask(team, team.editor, 'PATCH', `/kit/past-ads/${newId()}`, { removed: true })).status).toBe(404)
  })
})

describe('account corrections', () => {
  /** Asks the app with scans on as `as` under the team's brand. */
  const scanAsk = (team: Team, as: string, method: string, path: string, body?: unknown) =>
    requestOf(scanApp, as, method, `/workspaces/${team.workspace}/brands/${team.brand}${path}`, body)

  it('stores a correction and starts a Refresh, and past the day’s limit stores it and says when', async () => {
    const team = await addTeam({ allowance: 0n })
    await scanAsk(team, team.editor, 'PUT', '/website', { website: 'harbour.example' })
    const first = await scanAsk(team, team.editor, 'PUT', '/kit/accounts/instagram', { link: 'instagram.com/harbour' })
    expect(first.status).toBe(200)
    const corrected = AccountCorrected.parse(first.json)
    expect(corrected.accounts.corrected).toEqual({ instagram: { link: 'https://instagram.com/harbour' } })
    expect(corrected.scan?.state).toBe('waiting')
    expect(corrected.refused).toBeNull()

    const second = AccountCorrected.parse(
      (await scanAsk(team, team.editor, 'PUT', '/kit/accounts/facebook', { link: null })).json,
    )
    expect(second.accounts.corrected).toEqual({ instagram: { link: 'https://instagram.com/harbour' }, facebook: null })
    expect(second.scan).toBeNull()
    expect(second.refused).toMatchObject({ refusal: 'brand-limit', nextAt: expect.any(String) })
    expect((await view(team)).accounts?.corrected).toEqual(second.accounts.corrected)
  })

  it('refuses a Reviewer, an account it doesn’t read and a link that is no link', async () => {
    const team = await addTeam({ allowance: 0n })
    const link = { link: 'instagram.com/harbour' }
    expect((await scanAsk(team, team.reviewer, 'PUT', '/kit/accounts/instagram', link)).status).toBe(403)
    expect((await scanAsk(team, team.editor, 'PUT', '/kit/accounts/tiktok', link)).status).toBe(404)
    expect((await scanAsk(team, team.editor, 'PUT', '/kit/accounts/instagram', { link: 'not a link' })).status).toBe(
      400,
    )
    expect((await view(team)).accounts).toBeNull()
  })
})

describe('the Products feed', () => {
  it('names the feed a scan made and how many products it holds, leaving out feeds people made', async () => {
    const team = await addTeam({ allowance: 0n })
    const made = newId()
    const scanned = newId()
    await db.insert(feeds).values([
      { id: made, workspaceId: team.workspace, brandId: team.brand, name: 'Prices', variables: [] },
      {
        id: scanned,
        workspaceId: team.workspace,
        brandId: team.brand,
        name: 'Products',
        variables: [],
        fromScan: true,
      },
    ])
    await db.insert(feedRows).values([
      { id: newId(), feedId: made, position: 0, values: {} },
      { id: newId(), feedId: scanned, position: 0, values: {} },
      { id: newId(), feedId: scanned, position: 1, values: {} },
    ])
    expect((await view(team)).productsFeed).toEqual({ id: scanned, products: 2 })
  })
})
