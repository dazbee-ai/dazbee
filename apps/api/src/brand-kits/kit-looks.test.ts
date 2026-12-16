// The brand's looks as the kit page reads and changes them, against Postgres from Docker Compose
// (`docker compose up -d --wait postgres`): the looks and designs read, a look switched off and on, and a design
// removed and put back with its other versions, which marks the looks out of date.
import { readFileSync } from 'node:fs'

import { eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'

import { brandKits, newId, pastAds } from '@dazbee/db'
import { type BrandLooks, KitLooksView } from '@dazbee/schema'

import { addTeam, aiApp, type Team } from '../ai/test-ai-api.ts'
import { db, requestOf } from '../test-api.ts'

/** The looks the brand kit lab built for a real brand, in the shape a kit stores them. */
const LOOKS = (
  JSON.parse(
    readFileSync(
      new URL('../../../../packages/schema/src/fixtures/brand-looks-wholetruth.json', import.meta.url),
      'utf8',
    ),
  ) as { kit: BrandLooks }
).kit

/** Asks the app as `as` under the team's brand. */
const ask = (team: Team, as: string, method: string, path: string, body?: unknown) =>
  requestOf(aiApp, as, method, `/workspaces/${team.workspace}/brands/${team.brand}${path}`, body)

/** What the kit page reads of the team's looks. */
async function view(team: Team) {
  return KitLooksView.parse((await ask(team, team.editor, 'GET', '/kit/looks')).json)
}

/** Writes the lab's looks on the team's kit, with each look's sheet stored at a key of its own. */
async function withLooks(team: Team) {
  const looks = {
    ...LOOKS,
    looks: LOOKS.looks.map((look) => ({ ...look, sheetKey: `workspaces/${team.workspace}/sheet` })),
  }
  await db.insert(brandKits).values({ brandId: team.brand, workspaceId: team.workspace, looks })
}

/** A past ad of the team's brand read in full, leading the design `leadId` when given. */
async function pastAd(team: Team, fields: Partial<typeof pastAds.$inferInsert> = {}) {
  const id = newId()
  await db.insert(pastAds).values({
    id,
    workspaceId: team.workspace,
    brandId: team.brand,
    assetId: team.picture,
    source: 'meta',
    sourceId: `ad-${id}`,
    fullRead: { texts: [] } as never,
    ...fields,
  })
  return id
}

describe('the looks', () => {
  it('reads as none before a scan, then the looks without their sheets and each design with its versions', async () => {
    const team = await addTeam({ allowance: 0n })
    expect(await view(team)).toEqual({ looks: null, designs: [], rebuild: { going: false, nextAt: null } })
    await withLooks(team)
    const lead = await pastAd(team, { daysRunning: 90, lookId: LOOKS.looks[0]?.id ?? null })
    await pastAd(team, { leadId: lead })
    await pastAd(team, { leadId: lead })
    const post = await pastAd(team, { source: 'instagram' })
    await pastAd(team, { fullRead: null })
    const read = await view(team)
    expect(read.looks?.core).toEqual(LOOKS.core)
    expect(read.looks?.looks.map((look) => look.id)).toEqual(LOOKS.looks.map((look) => look.id))
    expect(read.looks?.looks.some((look) => 'sheetKey' in look)).toBe(false)
    expect(read.designs.map(({ id, repeats, lookId, removed }) => ({ id, repeats, lookId, removed }))).toEqual([
      { id: lead, repeats: 2, lookId: LOOKS.looks[0]?.id, removed: false },
      { id: post, repeats: 0, lookId: null, removed: false },
    ])
  })

  it('switches a look off and on at once, leaving the looks up to date, and refuses a Reviewer and a look it lacks', async () => {
    const team = await addTeam({ allowance: 0n })
    await withLooks(team)
    const [first, second] = LOOKS.looks
    if (!first || !second) throw new Error('no looks')
    expect((await ask(team, team.reviewer, 'PUT', `/kit/looks/${first.id}`, { off: true })).status).toBe(403)
    expect((await ask(team, team.editor, 'PUT', `/kit/looks/${first.id}`, { off: true })).status).toBe(204)
    expect((await ask(team, team.editor, 'PUT', `/kit/looks/${second.id}`, { off: true })).status).toBe(204)
    expect((await ask(team, team.editor, 'PUT', `/kit/looks/${second.id}`, { off: true })).status).toBe(204)
    expect((await view(team)).looks).toMatchObject({ off: [first.id, second.id], stale: false })
    expect((await ask(team, team.editor, 'PUT', `/kit/looks/${first.id}`, { off: false })).status).toBe(204)
    expect((await view(team)).looks?.off).toEqual([second.id])
    expect((await ask(team, team.editor, 'PUT', '/kit/looks/no-such-look', { off: true })).status).toBe(404)
    expect((await ask(team, team.editor, 'PUT', `/kit/looks/${first.id}`, { off: 'yes' })).status).toBe(400)
  })

  it('removes a design with its other versions and puts them back, marking the looks out of date', async () => {
    const team = await addTeam({ allowance: 0n })
    await withLooks(team)
    const lead = await pastAd(team)
    const repeat = await pastAd(team, { leadId: lead })
    const other = await pastAd(team)
    const removedOf = async () =>
      Object.fromEntries(
        (
          await db
            .select({ id: pastAds.id, at: pastAds.removedAt })
            .from(pastAds)
            .where(eq(pastAds.brandId, team.brand))
        ).map((row) => [row.id, row.at !== null]),
      )
    expect((await ask(team, team.editor, 'PATCH', `/kit/past-ads/${lead}`, { removed: true })).status).toBe(204)
    expect(await removedOf()).toEqual({ [lead]: true, [repeat]: true, [other]: false })
    expect((await view(team)).looks?.stale).toBe(true)
    expect((await view(team)).looks?.adsChangedAt).toEqual(expect.any(String))
    expect((await view(team)).designs.find((design) => design.id === lead)?.removed).toBe(true)
    expect((await ask(team, team.editor, 'PATCH', `/kit/past-ads/${lead}`, { removed: false })).status).toBe(204)
    expect(await removedOf()).toEqual({ [lead]: false, [repeat]: false, [other]: false })
  })

  it('leaves the looks up to date when the ad to remove is not the brand’s', async () => {
    const team = await addTeam({ allowance: 0n })
    await withLooks(team)
    expect((await ask(team, team.editor, 'PATCH', `/kit/past-ads/${newId()}`, { removed: true })).status).toBe(404)
    expect((await view(team)).looks?.stale).toBe(false)
  })
})
