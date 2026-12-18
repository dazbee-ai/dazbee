// Brand kit CRUD, optimistic concurrency, token/logo/workspace validation, kit looks & past-ad removal,
// and Google Font link parsing against Postgres from Docker Compose.
import { readFileSync } from 'node:fs'

import { eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'

import { brandKits, newId, pastAds } from '@dazbee/db'
import { BrandKit, type BrandLooks, brandVariables, KitLooksView } from '@dazbee/schema'

import { addTeam, aiApp, type Team } from '../ai/test-ai-api.ts'
import { brand, call, db, requestOf, run, sibling, uploadImage } from '../test-api.ts'
import { png } from '../test-files.ts'
import { googleFontsOf } from './google-font-links.ts'

const LOOKS = (
  JSON.parse(
    readFileSync(
      new URL('../../../../packages/schema/src/fixtures/brand-looks-wholetruth.json', import.meta.url),
      'utf8',
    ),
  ) as { kit: BrandLooks }
).kit

describe('brand kits (#53)', { timeout: 30_000 }, () => {
  const kit = {
    colors: [
      { token: 'primary', name: 'Harbour red', value: '#E0262BFF' },
      { token: 'ink', name: 'Ink', value: '#14213DFF' },
    ],
    fonts: [{ token: 'heading', name: 'Heading', family: 'Playfair Display' }],
    logoAssetId: null,
    voice: 'Warm, short, no jargon.',
    textStyles: [
      {
        token: 'headline',
        name: 'Headline',
        font: { token: 'heading' },
        fontWeight: 700,
        fontStyle: 'normal',
        lineHeight: 1.1,
        letterSpacing: { unit: 'percent', value: -1 },
        textCase: 'upper',
      },
    ],
  }
  const { textStyles, ...before } = kit

  it('saves kits, exposes brandVariables, preserves legacy textStyles with token collision/race guards, and validates logo/tokens/workspace', async () => {
    expect((await call('a', 'GET', `/brands/${sibling.id}/kit`)).json).toEqual({
      colors: [],
      fonts: [],
      logoAssetId: null,
      voice: '',
      textStyles: [],
      updatedAt: null,
    })

    const saved = await call('a', 'PUT', `/brands/${brand.id}/kit`, kit)
    expect(saved).toEqual({ status: 200, json: { ...kit, updatedAt: expect.any(String) } })
    const changed = { ...kit, colors: [{ ...kit.colors[0], value: '#1F9D55FF' }] }
    await call('a', 'PUT', `/brands/${brand.id}/kit`, changed)
    expect(brandVariables(BrandKit.parse((await call('a', 'GET', `/brands/${brand.id}/kit`)).json))).toEqual({
      'brand:primary': '#1F9D55FF',
      'brand:heading': 'Playfair Display',
      'brand:headline': {
        fontFamily: 'Playfair Display',
        fontWeight: 700,
        fontStyle: 'normal',
        lineHeight: 1.1,
        letterSpacing: { unit: 'percent', value: -1 },
        textCase: 'upper',
      },
    })

    // Legacy tab omitting textStyles preserves existing ones and refuses colliding token names.
    await call('a', 'PUT', `/brands/${brand.id}/kit`, kit)
    expect((await call('a', 'PUT', `/brands/${brand.id}/kit`, { ...before, voice: 'Bold.' })).json).toEqual({
      ...kit,
      voice: 'Bold.',
      updatedAt: expect.any(String),
    })
    const red = { token: 'headline', name: 'Headline', value: '#E0262BFF' }
    expect(await call('a', 'PUT', `/brands/${brand.id}/kit`, { ...before, colors: [red] })).toEqual({
      status: 400,
      json: { error: 'the token "headline" names two things' },
    })

    // Concurrent legacy + modern saves never store duplicate tokens.
    for (let round = 0; round < 3; round++) {
      await call('a', 'PUT', `/brands/${sibling.id}/kit`, { ...kit, textStyles: [] })
      await Promise.all([
        call('a', 'PUT', `/brands/${sibling.id}/kit`, { ...before, colors: [red] }),
        call('a', 'PUT', `/brands/${sibling.id}/kit`, kit),
      ])
      expect(BrandKit.safeParse((await call('a', 'GET', `/brands/${sibling.id}/kit`)).json).success).toBe(true)
    }

    // Logo belongs to brand only; duplicate/invalid tokens & colors -> 400; foreign workspace -> 404.
    const { asset: logo } = await uploadImage('a', brand.id, png(12, 12, `${run}-logo`))
    expect((await call('a', 'PUT', `/brands/${brand.id}/kit`, { ...kit, logoAssetId: logo.id })).json).toMatchObject({
      logoAssetId: logo.id,
    })
    expect((await call('a', 'PUT', `/brands/${sibling.id}/kit`, { ...kit, logoAssetId: logo.id })).json).toEqual({
      error: 'The logo is not an asset of this brand',
    })
    for (const bad of [
      { ...kit, fonts: [{ token: 'primary', name: 'Body', family: 'Inter' }] },
      { ...kit, colors: [{ token: 'Primary', name: 'P', value: '#000000FF' }] },
      { ...kit, colors: [{ token: 'p', name: 'P', value: 'red' }] },
      { ...kit, textStyles: [{ ...textStyles[0], token: 'body' }] },
    ])
      expect((await call('a', 'PUT', `/brands/${brand.id}/kit`, bad)).status).toBe(400)
    expect((await call('b', 'GET', `/brands/${brand.id}/kit`)).status).toBe(404)
    expect((await call('b', 'PUT', `/brands/${brand.id}/kit`, kit)).status).toBe(404)
  })

  it('enforces optimistic concurrency with basedOn and strictly increasing updatedAt timestamps', async () => {
    await call('a', 'PUT', `/brands/${brand.id}/kit`, kit)
    const { updatedAt } = (await call('a', 'GET', `/brands/${brand.id}/kit`)).json as { updatedAt: string }

    const first = await call('a', 'PUT', `/brands/${brand.id}/kit`, { ...kit, voice: 'First.', basedOn: updatedAt })
    expect(first.status).toBe(200)
    expect(await call('a', 'PUT', `/brands/${brand.id}/kit`, { ...kit, voice: 'Second.', basedOn: updatedAt })).toEqual(
      {
        status: 409,
        json: { error: 'This kit changed since you opened it' },
      },
    )
    expect((await call('a', 'PUT', `/brands/${brand.id}/kit`, { ...kit, voice: 'Empty.', basedOn: null })).status).toBe(
      409,
    )
    expect((await call('a', 'GET', `/brands/${brand.id}/kit`)).json).toMatchObject({ voice: 'First.' })

    // Missing basedOn (legacy tab) still saves; consecutive saves advance updatedAt monotonically.
    expect((await call('a', 'PUT', `/brands/${brand.id}/kit`, { ...kit, voice: 'Legacy.' })).status).toBe(200)
    let last = (await call('a', 'PUT', `/brands/${brand.id}/kit`, kit)).json as { updatedAt: string }
    for (let i = 0; i < 3; i++) {
      const next = (await call('a', 'PUT', `/brands/${brand.id}/kit`, { ...kit, basedOn: last.updatedAt })).json as {
        updatedAt: string
      }
      expect(Date.parse(next.updatedAt)).toBeGreaterThan(Date.parse(last.updatedAt))
      last = next
    }
  })
})

describe('kit looks and Google Font link parsing', () => {
  const ask = (team: Team, as: string, method: string, path: string, body?: unknown) =>
    requestOf(aiApp, as, method, `/workspaces/${team.workspace}/brands/${team.brand}${path}`, body)
  const looksView = async (team: Team) => KitLooksView.parse((await ask(team, team.editor, 'GET', '/kit/looks')).json)

  it('reads looks without sheetKey, toggles looks off/on, cascades past-ad removal marking looks stale, and enforces Reviewer 403', async () => {
    const team = await addTeam({ allowance: 0n })
    expect(await looksView(team)).toEqual({ looks: null, designs: [], rebuild: { going: false, nextAt: null } })

    const looks = {
      ...LOOKS,
      looks: LOOKS.looks.map((look) => ({ ...look, sheetKey: `workspaces/${team.workspace}/sheet` })),
    }
    await db.insert(brandKits).values({ brandId: team.brand, workspaceId: team.workspace, looks })

    const addPastAd = async (fields: Partial<typeof pastAds.$inferInsert> = {}) => {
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
    const lead = await addPastAd({ daysRunning: 90, lookId: LOOKS.looks[0]?.id ?? null })
    const repeat = await addPastAd({ leadId: lead })
    const post = await addPastAd({ source: 'instagram' })
    await addPastAd({ fullRead: null })

    const read = await looksView(team)
    expect(read.looks?.core).toEqual(LOOKS.core)
    expect(read.looks?.looks.some((look) => 'sheetKey' in look)).toBe(false)
    expect(read.designs.map(({ id, repeats, lookId, removed }) => ({ id, repeats, lookId, removed }))).toEqual([
      { id: lead, repeats: 1, lookId: LOOKS.looks[0]?.id, removed: false },
      { id: post, repeats: 0, lookId: null, removed: false },
    ])

    // Toggle look off/on (idempotent, not stale), Reviewer 403, missing 404, invalid 400.
    const [first, second] = LOOKS.looks
    if (!first || !second) throw new Error('no looks')
    expect((await ask(team, team.reviewer, 'PUT', `/kit/looks/${first.id}`, { off: true })).status).toBe(403)
    expect((await ask(team, team.editor, 'PUT', `/kit/looks/${first.id}`, { off: true })).status).toBe(204)
    expect((await ask(team, team.editor, 'PUT', `/kit/looks/${second.id}`, { off: true })).status).toBe(204)
    expect((await looksView(team)).looks).toMatchObject({ off: [first.id, second.id], stale: false })
    expect((await ask(team, team.editor, 'PUT', `/kit/looks/${first.id}`, { off: false })).status).toBe(204)
    expect((await looksView(team)).looks?.off).toEqual([second.id])
    expect((await ask(team, team.editor, 'PUT', '/kit/looks/no-such-look', { off: true })).status).toBe(404)
    expect((await ask(team, team.editor, 'PUT', `/kit/looks/${first.id}`, { off: 'yes' })).status).toBe(400)

    // Unknown past-ad 404 leaves looks clean; removing lead cascades to repeat & marks stale; restore clears removedAt.
    expect((await ask(team, team.editor, 'PATCH', `/kit/past-ads/${newId()}`, { removed: true })).status).toBe(404)
    expect((await looksView(team)).looks?.stale).toBe(false)
    expect((await ask(team, team.editor, 'PATCH', `/kit/past-ads/${lead}`, { removed: true })).status).toBe(204)
    const removedRows = await db
      .select({ id: pastAds.id, at: pastAds.removedAt })
      .from(pastAds)
      .where(eq(pastAds.brandId, team.brand))
    expect(removedRows.find((r) => r.id === lead)?.at).toBeInstanceOf(Date)
    expect(removedRows.find((r) => r.id === repeat)?.at).toBeInstanceOf(Date)
    expect(removedRows.find((r) => r.id === post)?.at).toBeNull()
    expect((await looksView(team)).looks).toMatchObject({ stale: true, adsChangedAt: expect.any(String) })
    expect((await ask(team, team.editor, 'PATCH', `/kit/past-ads/${lead}`, { removed: false })).status).toBe(204)
    expect((await looksView(team)).designs.find((d) => d.id === lead)?.removed).toBe(false)
  })

  it('parses CSS2 and legacy Google Fonts links and ignores non-Google hosts', () => {
    expect(
      googleFontsOf('https://fonts.googleapis.com/css2?family=Inter:ital,wght@0,400;0,700;1,400&family=Lora'),
    ).toEqual([
      { family: 'Inter', weights: [400, 700] },
      { family: 'Lora', weights: [] },
    ])
    expect(googleFontsOf('https://fonts.googleapis.com/css2?family=Roboto+Flex:wght@100..1000')).toEqual([
      { family: 'Roboto Flex', weights: [100, 1000] },
    ])
    expect(googleFontsOf('https://fonts.googleapis.com/css?family=Open+Sans:400,700italic|Oswald')).toEqual([
      { family: 'Open Sans', weights: [400, 700] },
      { family: 'Oswald', weights: [] },
    ])
    expect(googleFontsOf('https://fonts.example.com/css2?family=Inter')).toEqual([])
  })
})
