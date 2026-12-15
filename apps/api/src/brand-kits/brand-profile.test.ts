// The brand profile routes and the brand's website, against Postgres from Docker Compose
// (`docker compose up -d --wait postgres`).
import { and, eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'

import { brandKits, brands } from '@dazbee/db'
import { type BrandProfile, type BrandProfileAnswer, BrandProfileView, scannedProfile } from '@dazbee/schema'

import { addTeam, aiApp, type Team } from '../ai/test-ai-api.ts'
import { db, requestOf } from '../test-api.ts'

/** A profile call's answer, as a scan of Harbour Coffee gives it; `audience` changes what it says of its buyers. */
const answer = (audience = 'Office workers who want better coffee'): BrandProfileAnswer => ({
  one_line: 'Small-batch coffee roasted by the harbour',
  audience,
  pains: ['Bitter office coffee'],
  positioning: 'Fresh, local and fair',
  product_lines: [{ name: 'Whole beans', kind: 'physical' }],
  offers_seen: ['10% off the first bag'],
  voice: 'Warm and plain',
  look: 'Daylight photos of cups on wood',
  ad_kinds: [{ name: 'Cup on wood', look: 'One cup, low angle', when: 'Launches' }],
  dos: ['Show the steam'],
  donts: ['No stock people'],
  loudness: 'Quiet: a headline and a logo',
  devices: ['A hand-drawn wave'],
  finish_words: ['warm daylight'],
})

/** Asks the app as `as` under the team's brand. */
const ask = (team: Team, as: string, method: string, path: string, body?: unknown) =>
  requestOf(aiApp, as, method, `/workspaces/${team.workspace}/brands/${team.brand}${path}`, body)

/** Writes the profile a scan's answer makes on the team's kit row, keeping each edit, as a scan's last step does. */
async function scan(team: Team, scanned: BrandProfileAnswer) {
  const mine = and(eq(brandKits.brandId, team.brand), eq(brandKits.workspaceId, team.workspace))
  const [row] = await db.select({ profile: brandKits.profile }).from(brandKits).where(mine)
  const profile = scannedProfile(scanned, row?.profile ?? null, new Date())
  await db
    .insert(brandKits)
    .values({ brandId: team.brand, workspaceId: team.workspace, updatedAt: new Date(0), profile })
    .onConflictDoUpdate({ target: brandKits.brandId, set: { profile } })
}

/** What the kit page reads of the team's brand. */
async function view(team: Team, as = team.editor) {
  return BrandProfileView.parse((await ask(team, as, 'GET', '/kit/profile')).json)
}

describe('the brand profile', () => {
  it('reads as nothing scanned before a scan, and takes no edit then', async () => {
    const team = await addTeam({ allowance: 0n })
    expect(await view(team)).toEqual({ website: null, profile: null, unmatchedFonts: [] })
    expect(await ask(team, team.editor, 'PUT', '/kit/profile/audience', { value: 'Anyone' })).toEqual({
      status: 404,
      json: { error: 'This brand has no profile yet; scan its website first' },
    })
  })

  it('stores an edit and its reset, leaving the kit’s last save as it was', async () => {
    const team = await addTeam({ allowance: 0n })
    await scan(team, answer())
    const saved = await ask(team, team.editor, 'PUT', '/kit', {
      colors: [],
      fonts: [],
      logoAssetId: null,
      voice: '',
      basedOn: null,
    })
    const savedAt = (saved.json as { updatedAt: string }).updatedAt
    const edited = await ask(team, team.editor, 'PUT', '/kit/profile/audience', { value: 'Night-shift nurses' })
    expect(edited.status).toBe(200)
    expect((edited.json as BrandProfile).audience).toEqual({
      scanned: 'Office workers who want better coffee',
      edited: 'Night-shift nurses',
    })
    const pains = await ask(team, team.editor, 'PUT', '/kit/profile/pains', { value: ['Cold cups', 'Long queues'] })
    expect((pains.json as BrandProfile).pains.edited).toEqual(['Cold cups', 'Long queues'])
    expect((await view(team)).profile?.audience.edited).toBe('Night-shift nurses')
    const kit = await ask(team, team.editor, 'GET', '/kit')
    expect((kit.json as { updatedAt: string }).updatedAt).toBe(savedAt)

    const reset = await ask(team, team.editor, 'DELETE', '/kit/profile/audience')
    expect((reset.json as BrandProfile).audience).toEqual({ scanned: 'Office workers who want better coffee' })
    // An edit that says what the scan found is no edit.
    const same = await ask(team, team.editor, 'PUT', '/kit/profile/oneLine', {
      value: 'Small-batch coffee roasted by the harbour',
    })
    expect((same.json as BrandProfile).oneLine).toEqual({ scanned: 'Small-batch coffee roasted by the harbour' })
  })

  it('refuses a value the field doesn’t take, and a field it doesn’t have', async () => {
    const team = await addTeam({ allowance: 0n })
    await scan(team, answer())
    for (const [field, value] of [
      ['audience', ['a list']],
      ['pains', 'not a list'],
      ['oneLine', 'x'.repeat(301)],
      ['productLines', [{ name: 'Beans', kind: 'food' }]],
    ] as const)
      expect([field, (await ask(team, team.editor, 'PUT', `/kit/profile/${field}`, { value })).status]).toEqual([
        field,
        400,
      ])
    expect((await ask(team, team.editor, 'PUT', '/kit/profile/scannedAt', { value: 'now' })).status).toBe(404)
    expect((await ask(team, team.editor, 'PUT', '/kit/profile/audience', {})).status).toBe(400)
  })

  it('keeps each edited field when a Refresh writes the profile again, and rewrites the others', async () => {
    const team = await addTeam({ allowance: 0n })
    await scan(team, answer())
    await ask(team, team.editor, 'PUT', '/kit/profile/audience', { value: 'Night-shift nurses' })
    await scan(team, { ...answer('Students'), one_line: 'Coffee roasted by the harbour since 2019' })
    const { profile } = await view(team)
    expect(profile?.audience).toEqual({ scanned: 'Students', edited: 'Night-shift nurses' })
    expect(profile?.oneLine).toEqual({ scanned: 'Coffee roasted by the harbour since 2019' })
    // Reset gives the latest scanned text.
    const reset = await ask(team, team.editor, 'DELETE', '/kit/profile/audience')
    expect((reset.json as BrandProfile).audience).toEqual({ scanned: 'Students' })
  })

  it('lets a Reviewer read it and not change it', async () => {
    const team = await addTeam({ allowance: 0n })
    await scan(team, answer())
    await ask(team, team.editor, 'PUT', '/kit/profile/audience', { value: 'Night-shift nurses' })
    expect((await view(team, team.reviewer)).profile?.audience.edited).toBe('Night-shift nurses')
    expect((await ask(team, team.reviewer, 'PUT', '/kit/profile/audience', { value: 'Anyone' })).status).toBe(403)
    expect((await ask(team, team.reviewer, 'DELETE', '/kit/profile/audience')).status).toBe(403)
    expect((await view(team)).profile?.audience.edited).toBe('Night-shift nurses')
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
