// The kit rebuild run end to end by the feature runner, against Postgres and a seller answering as a recorded scan of
// Rocketlane did: it works the looks out again from the past ads left in, fetching nothing and keeping the brand core;
// and the planner's view of the looks, which leaves a removed past ad out at once, before any rebuild.
import { and, eq, inArray, isNotNull, or, sql } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'

import { brandKits, pastAds } from '@dazbee/db'

import { db, memoryFiles } from '../test-ai.ts'
import { NO_LOOKS } from './kit-rebuild.ts'
import { plannerLooks } from './planner-looks.ts'
import { besideKit, familiesAnswer, rebuild, runOf, scan } from './test-brand-scan.ts'
import { flowWorkspace } from './test-features.ts'

/** The calls a rebuild makes: only those that work the looks out. */
const LOOK_CALLS = new Set(['design-families', 'looks-group', 'looks-assign', 'look-card'])

/** Removes the past ad `lead` and every repeat it leads, as the kit page's remove does. */
async function remove(lead: string) {
  await db
    .update(pastAds)
    .set({ removedAt: new Date() })
    .where(or(eq(pastAds.id, lead), eq(pastAds.leadId, lead)))
}

describe('the kit rebuild', () => {
  it('works the looks out again without the removed past ads, fetching nothing and keeping the core', async () => {
    const who = await flowWorkspace()
    const files = memoryFiles()
    await scan(who, 'rocketlane', {}, { files })
    const first = (await besideKit(who)).looks
    const [look] = first?.looks ?? []
    const gone = look?.leads[0]
    if (!first || !look || !gone) throw new Error('no looks')
    await remove(gone)
    await db
      .update(brandKits)
      .set({ looks: { ...first, stale: true } })
      .where(eq(brandKits.brandId, who.brand))

    const { ended, requests } = await rebuild(who, 'rocketlane', {}, { files })
    expect(ended.state).toBe('done')
    expect(requests.map((request) => request.call.function).filter((fn) => !LOOK_CALLS.has(fn))).toEqual([])
    expect(requests.some((request) => request.call.function === 'look-card')).toBe(true)

    const after = (await besideKit(who)).looks
    expect(after?.core).toEqual(first.core)
    expect(after?.stale).toBe(false)
    expect(after?.looks.length).toBeGreaterThan(0)
    const removed = await db
      .select({ id: pastAds.id })
      .from(pastAds)
      .where(and(eq(pastAds.brandId, who.brand), isNotNull(pastAds.removedAt)))
    const removedIds = removed.map((row) => row.id)
    expect(removedIds).toContain(gone)
    for (const each of after?.looks ?? []) {
      expect(each.leads.filter((id) => removedIds.includes(id))).toEqual([])
      expect(each.layouts.flatMap((layout) => layout.pastAds).filter((id) => removedIds.includes(id))).toEqual([])
    }
    const inALook = await db
      .select({ id: pastAds.id })
      .from(pastAds)
      .where(and(inArray(pastAds.id, removedIds), isNotNull(pastAds.lookId)))
    expect(inALook).toEqual([])
  })

  it('keeps a switched-off look off when a new look holds most of its past ads, and otherwise says it is back on', async () => {
    const who = await flowWorkspace()
    const files = memoryFiles()
    await scan(who, 'rocketlane', {}, { files })
    const first = (await besideKit(who)).looks
    const [off] = first?.looks ?? []
    if (!first || !off) throw new Error('no looks')
    const lookOf = async (id: string) =>
      (await db.select({ id: pastAds.id }).from(pastAds).where(eq(pastAds.lookId, id))).map((row) => row.id)
    const versions = await lookOf(off.id)
    await db
      .update(brandKits)
      .set({ looks: { ...first, off: [off.id] } })
      .where(eq(brandKits.brandId, who.brand))
    expect((await rebuild(who, 'rocketlane', {}, { files })).ended.state).toBe('done')
    const after = (await besideKit(who)).looks
    // The made-up grouping may split the old look's designs: the new look holding most of them stays off.
    const held = await Promise.all(
      (after?.looks ?? []).map(async (look) => ({
        id: look.id,
        most: (await lookOf(look.id)).filter((id) => versions.includes(id)).length > versions.length / 2,
      })),
    )
    const stays = held.filter((look) => look.most).map((look) => look.id)
    expect(after?.off).toEqual(stays)
    expect(after?.off).not.toContain(off.id)
    expect(after?.backOn).toEqual(stays.length > 0 ? [] : [off.name])
  })

  it('leaves the looks out of date when a past ad is removed while it runs', async () => {
    const who = await flowWorkspace()
    const files = memoryFiles()
    await scan(who, 'rocketlane', {}, { files })
    const gone = (await besideKit(who)).looks?.looks[0]?.leads[0]
    if (!gone) throw new Error('no looks')
    let removed = false
    const onCall = async (fn: string) => {
      if (fn !== 'look-card' || removed) return
      removed = true
      // As the kit page's remove does, while the cards are written.
      await remove(gone)
      await db
        .update(brandKits)
        .set({
          looks: sql`${brandKits.looks} || jsonb_build_object('stale', true, 'adsChangedAt', ${new Date().toISOString()}::text)`,
        })
        .where(eq(brandKits.brandId, who.brand))
    }
    expect((await rebuild(who, 'rocketlane', {}, { files, onCall })).ended.state).toBe('done')
    expect(removed).toBe(true)
    expect((await besideKit(who)).looks?.stale).toBe(true)
  })

  it('keeps the kit’s repeats and looks when it finds no looks', async () => {
    const who = await flowWorkspace()
    const files = memoryFiles()
    await scan(who, 'rocketlane', {}, { files })
    const leadsOf = async () =>
      Object.fromEntries(
        (
          await db
            .select({ id: pastAds.id, leadId: pastAds.leadId })
            .from(pastAds)
            .where(eq(pastAds.brandId, who.brand))
        ).map((row) => [row.id, row.leadId]),
      )
    const before = { leads: await leadsOf(), looks: (await besideKit(who)).looks?.looks }
    // The families call makes the first five past ads one design, and the group call fails.
    const { ended } = await rebuild(
      who,
      'rocketlane',
      { 'design-families': familiesAnswer([[1, 2, 3, 4, 5]]), 'looks-group': 'fail' },
      { files },
    )
    expect(ended.state).toBe('done')
    expect(await leadsOf()).toEqual(before.leads)
    expect((await besideKit(who)).looks?.looks).toEqual(before.looks)
  })

  it('fails without a call for a brand whose kit has no looks', async () => {
    const who = await flowWorkspace()
    const { ended, requests } = await rebuild(who, 'rocketlane')
    expect(ended).toMatchObject({ state: 'failed', error: NO_LOOKS })
    expect(requests).toEqual([])
  })
})

describe('the planner’s looks', () => {
  it('leaves a switched-off look out, and a removed past ad out of its look at once, its sheet drawn again', async () => {
    const who = await flowWorkspace()
    const files = memoryFiles()
    await scan(who, 'rocketlane', {}, { files })
    const kit = (await besideKit(who)).looks
    const [first, second] = kit?.looks ?? []
    const gone = first?.layouts[0]?.pastAds[0]
    if (!kit || !first || !second || !gone) throw new Error('no looks')
    const on = { ...runOf(who), files }

    const before = await plannerLooks(on, who.brand)
    expect(before?.looks.map((look) => [look.id, look.sheet])).toEqual(
      kit.looks.map((look) => [look.id, look.sheetKey]),
    )

    await remove(gone)
    await db
      .update(brandKits)
      .set({ looks: { ...kit, off: [second.id] } })
      .where(eq(brandKits.brandId, who.brand))
    const after = await plannerLooks(on, who.brand)
    expect(after?.core).toEqual(kit.core)
    expect(after?.looks.map((look) => look.id)).toEqual(
      kit.looks.filter((look) => look.id !== second.id).map((l) => l.id),
    )
    const shown = after?.looks.find((look) => look.id === first.id)
    expect(shown?.layouts.flatMap((layout) => layout.pastAds)).not.toContain(gone)
    expect(shown?.leads).not.toContain(gone)
    expect(shown?.sheet).not.toBe(first.sheetKey)
    expect(files.saved.has(shown?.sheet ?? '')).toBe(true)
    // The kit itself is left as it was, until a rebuild.
    expect((await besideKit(who)).looks?.looks).toEqual(kit.looks)
  })
})
