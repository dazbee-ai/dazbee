// The kit rebuild: the brand style read again from the brand's past ads, the removed ones left out, and written into
// its profile, run with the flow seller against Postgres.
import { and, eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'

import { brandKits } from '@dazbee/db'
import { BrandProfileAnswer, scannedProfile } from '@dazbee/schema'

import { db, memoryFiles, newSeller } from '../test-ai.ts'
import { NO_PAST_ADS } from './kit-rebuild.ts'
import { flowDeps, flowSeller, flowWorkspace, PROFILE, runFlow, saveFlow, storePastAd, STYLE } from './test-features.ts'

describe('a kit rebuild', () => {
  it('reads the past ads left in, and writes the style into the profile, keeping its fields', async () => {
    const who = await flowWorkspace()
    const files = memoryFiles()
    const profile = scannedProfile(BrandProfileAnswer.parse(PROFILE), null, new Date())
    await db.insert(brandKits).values({ brandId: who.brand, workspaceId: who.workspace, profile })
    const kept = await storePastAd(who, files, { source: 'meta' })
    const first = await storePastAd(who, files)
    await storePastAd(who, files, { removed: true })
    const seller = await flowSeller(newSeller('kit-rebuild'))
    const job = await saveFlow(who, { kind: 'kit-rebuild', input: { brandId: who.brand } })

    expect((await runFlow(job, flowDeps(seller, files))).state).toBe('done')
    const [sent] = seller.requests
    expect(sent?.input.kind === 'text' && sent.input.pictures.length).toBe(2)
    const [row] = await db
      .select({ profile: brandKits.profile })
      .from(brandKits)
      .where(and(eq(brandKits.brandId, who.brand), eq(brandKits.workspaceId, who.workspace)))
    expect(row?.profile?.style?.answer).toEqual(STYLE)
    expect(row?.profile?.style?.pastAds).toEqual([first, kept])
    expect(row?.profile?.oneLine).toEqual(profile.oneLine)
  })

  it('fails with no call when the brand has no past ads to read', async () => {
    const who = await flowWorkspace()
    const seller = await flowSeller(newSeller('kit-rebuild-none'))
    const job = await saveFlow(who, { kind: 'kit-rebuild', input: { brandId: who.brand } })
    expect(await runFlow(job, flowDeps(seller))).toMatchObject({ state: 'failed', error: NO_PAST_ADS })
    expect(seller.requests).toEqual([])
  })
})
