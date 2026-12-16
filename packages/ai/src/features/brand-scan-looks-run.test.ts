// A brand scan's looks, run end to end by the feature runner against Postgres as the scan's other tests run it: how
// the designs are grouped into looks and sorted into one each, each look's card call and design sheet, and what a
// retry or a failed call leaves.
import { eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'

import { aiJobs } from '@dazbee/db'

import type { SellerOutput } from '../sellers/seller.ts'
import { db, memoryFiles } from '../test-ai.ts'
import { familiesAnswer, pastAdsOf, scan, sent } from './test-brand-scan.ts'
import { flowWorkspace } from './test-features.ts'

describe('the brand scan’s looks', () => {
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

  it('keeps the designs a retried scan went on with when its families call failed the first time', async () => {
    const who = await flowWorkspace()
    const crash = new AbortController()
    const first = await scan(
      who,
      'sleepyowl',
      { 'design-families': 'fail' },
      { signal: crash.signal, onCall: async (fn) => void (fn === 'brand-profile' && crash.abort('taken-back')) },
    ).catch((error: unknown) => error)
    expect(first).toBe('taken-back')
    const [job] = await db.select({ id: aiJobs.id }).from(aiJobs).where(eq(aiJobs.workspaceId, who.workspace))
    if (!job) throw new Error('no job')

    // The families call would answer now, but the looks were grouped from every past ad as a design of its own.
    const families = familiesAnswer([
      [1, 2, 3],
      [4, 5],
    ])
    const again = await scan(who, 'sleepyowl', { 'design-families': families }, { job: job.id })
    expect(again.ended.state).toBe('done')
    expect(again.requests.map((request) => request.call.function)).not.toContain('design-families')
    const ads = await pastAdsOf(who)
    expect(ads.filter((ad) => ad.leadId !== null)).toEqual([])
    expect(new Set(ads.map((ad) => ad.lookId)).size).toBe(2)
    expect(ads.every((ad) => ad.lookId !== null)).toBe(true)
  })

  it('leaves the looks an earlier scan gave the past ads when the group call fails', async () => {
    const who = await flowWorkspace()
    await scan(who, 'sleepyowl')
    const before = new Map((await pastAdsOf(who)).map((ad) => [ad.id, [ad.lookId, ad.fit]]))
    expect([...before.values()].every(([lookId]) => lookId !== null)).toBe(true)

    const again = await scan(who, 'sleepyowl', { 'looks-group': 'fail' })
    expect(again.ended.state).toBe('done')
    expect(new Map((await pastAdsOf(who)).map((ad) => [ad.id, [ad.lookId, ad.fit]]))).toEqual(before)
  })

  it('writes each look’s card from all its designs, the first twelve in full with their notes, and stores its sheet', async () => {
    const who = await flowWorkspace()
    const files = memoryFiles()
    const { ended, requests } = await scan(who, 'sleepyowl', {}, { files })
    expect(ended.state).toBe('done')
    const ads = await pastAdsOf(who)
    const cards = requests.filter((request) => request.call.function === 'look-card')
    expect(cards).toHaveLength(new Set(ads.map((ad) => ad.lookId)).size)
    for (const card of cards) {
      if (card.input.kind !== 'text') throw new Error('a card call is text')
      const labels = card.input.labels ?? []
      const views = card.input.views ?? []
      const leads = labels.flatMap((label, i) => {
        const n = Number(/^Item (\d+) \(/.exec(label)?.[1] ?? 0)
        return n > 0
          ? [{ n, label, view: views[i], picture: card.input.kind === 'text' ? card.input.pictures[i] : '' }]
          : []
      })
      // Every design of the look once, by its lead's picture, in order.
      expect(leads.map((lead) => lead.n)).toEqual(leads.map((_, i) => i + 1))
      const inLook = ads.filter(
        (ad) => ad.leadId === null && ad.pictureKey && leads.some((lead) => lead.picture === ad.pictureKey),
      )
      expect(inLook).toHaveLength(leads.length)
      for (const lead of leads) {
        const full = lead.n <= 12
        expect(lead.view).toEqual(full ? { side: 1024, detail: 'high' } : { side: 384, detail: 'low' })
        expect(lead.label.includes('Notes read from it: ')).toBe(full)
        // The notes read are written as the full read call answered them, its keys in their order, not the database's.
        if (full) expect(lead.label).toContain('Notes read from it: {"picture_kind": ')
      }
    }
    // One sheet a look, stored as a JPEG apart from the job's temporary files.
    const sheets = [...files.saved].filter(
      ([key, bytes]) => !key.includes('/temporary/') && bytes[0] === 0xff && bytes[1] === 0xd8,
    )
    expect(sheets).toHaveLength(cards.length)
  })

  it('leaves the looks an earlier scan gave the past ads when every card call fails', async () => {
    const who = await flowWorkspace()
    await scan(who, 'sleepyowl')
    const before = new Map((await pastAdsOf(who)).map((ad) => [ad.id, [ad.lookId, ad.fit]]))
    const again = await scan(who, 'sleepyowl', { 'look-card': 'fail' })
    expect(again.ended.state).toBe('done')
    expect(new Map((await pastAdsOf(who)).map((ad) => [ad.id, [ad.lookId, ad.fit]]))).toEqual(before)
  })

  it('keeps the looks its first attempt sorted the designs into when a retried scan replays the cards', async () => {
    const who = await flowWorkspace()
    const families = familiesAnswer([
      [1, 2, 3],
      [4, 5],
    ])
    const crash = new AbortController()
    const first = await scan(
      who,
      'sleepyowl',
      { 'design-families': families, 'looks-assign#113': 'fail' },
      { signal: crash.signal, onCall: async (fn) => void (fn === 'brand-profile' && crash.abort('taken-back')) },
    ).catch((error: unknown) => error)
    expect(first).toBe('taken-back')
    const [job] = await db.select({ id: aiJobs.id }).from(aiJobs).where(eq(aiJobs.workspaceId, who.workspace))
    if (!job) throw new Error('no job')

    // Sorted again, every design would go in the first look; the cards replayed were written of the first sorting.
    const allInA = (): SellerOutput => ({
      kind: 'text',
      text: '',
      json: { items: Array.from({ length: 12 }, (_, i) => ({ n: i + 1, style: 'Look A', fit: 3 })) },
    })
    const again = await scan(who, 'sleepyowl', { 'design-families': families, 'looks-assign': allInA }, { job: job.id })
    expect(again.ended.state).toBe('done')
    const made = again.requests.map((request) => request.call.function)
    expect(made).not.toContain('looks-assign')
    expect(made).not.toContain('look-card')
    // The designs the failed assign call was to sort are in no look, as in the first attempt.
    const ads = await pastAdsOf(who)
    expect(ads.some((ad) => ad.lookId === null)).toBe(true)
    expect(new Set(ads.flatMap((ad) => ad.lookId ?? [])).size).toBe(2)
  })
})
