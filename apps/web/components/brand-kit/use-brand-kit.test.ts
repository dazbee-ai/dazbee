// Brand kit autosave, 409 optimistic concurrency conflict recovery, unreadability safety, strict-mode dedup, and diff detection.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { EMPTY_BRAND_KIT, type StoredBrandKit } from '@dazbee/schema'

import { changedParts } from './kit-changes.ts'
import {
  changeKit,
  dismissKitTrouble,
  kitTrouble,
  loadFirstKit,
  loadKit,
  SAVE_DELAY_MS,
  saveWaitingKit,
  shownKit,
} from './use-brand-kit.ts'

interface Route {
  kit: StoredBrandKit | { broken: true }
  puts: Record<string, unknown>[]
  shut: Promise<void> | null
  reads: 'ok' | 'down'
  read: number
}

const stored = (voice: string, updatedAt: string | null): StoredBrandKit => ({
  ...EMPTY_BRAND_KIT,
  voice,
  updatedAt,
})
const later = (updatedAt: string | null) =>
  new Date(Date.parse(updatedAt ?? '2026-11-21T09:00:00.000Z') + 1000).toISOString()

let route: Route
let brand = 0
let brandId: string

const savedElsewhere = (voice: string) => {
  route.kit = stored(voice, later((route.kit as StoredBrandKit).updatedAt))
}
const changeVoice = (voice: string) => {
  const kit = shownKit(brandId)
  if (!kit) throw new Error('no kit')
  changeKit('w', brandId, { ...kit, voice })
}
function shut() {
  let open: (() => void) | undefined
  route.shut = new Promise<void>((r) => {
    open = r
  })
  return () => {
    route.shut = null
    open?.()
  }
}

beforeEach(() => {
  vi.useFakeTimers()
  brandId = `brand-${++brand}`
  route = { kit: stored('First.', '2026-11-21T10:00:00.000Z'), puts: [], shut: null, reads: 'ok', read: 0 }
  vi.stubGlobal('fetch', async (_url: string, init?: RequestInit) => {
    if (init?.method !== 'PUT') {
      route.read++
      if (route.reads === 'down') throw new TypeError('Failed to fetch')
      return Response.json(route.kit)
    }
    const body = JSON.parse(String(init.body)) as Record<string, unknown>
    route.puts.push(body)
    await route.shut
    const kit = route.kit as StoredBrandKit
    const { basedOn, ...sent } = body
    if (basedOn !== undefined && basedOn !== kit.updatedAt)
      return Response.json({ error: 'This kit changed since you opened it' }, { status: 409 })
    route.kit = { ...(sent as StoredBrandKit), updatedAt: later(kit.updatedAt) }
    return Response.json(route.kit)
  })
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('use-brand-kit optimistic concurrency & data safety', () => {
  it('chains queued saves with updated basedOn timestamps and supports immediate flush via saveWaitingKit', async () => {
    await loadKit('w', brandId)
    changeVoice('Second.')
    const open = shut()
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    changeVoice('Third.')
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    expect(route.puts).toHaveLength(1)
    open()
    await vi.runAllTimersAsync()
    expect(route.puts.map((p) => [p.voice, p.basedOn])).toEqual([
      ['Second.', '2026-11-21T10:00:00.000Z'],
      ['Third.', '2026-11-21T10:00:01.000Z'],
    ])
    changeVoice('Flushed.')
    saveWaitingKit(brandId)
    await vi.advanceTimersByTimeAsync(0)
    expect(route.puts.at(-1)?.voice).toBe('Flushed.')
  })

  it('reloads newer kit on 409, drops queued saves behind a refused save, and marks unreadable if refetch fails', async () => {
    await loadKit('w', brandId)
    savedElsewhere('From other tab.')
    const open = shut()
    changeVoice('Mine.')
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    changeVoice('Mine, more.')
    saveWaitingKit(brandId)
    open()
    await vi.runAllTimersAsync()
    expect([route.puts.length, shownKit(brandId)?.voice, kitTrouble(brandId)]).toEqual([
      1,
      'From other tab.',
      { kind: 'changed', unsaved: ['voice'] },
    ])
    dismissKitTrouble(brandId)
    expect(kitTrouble(brandId)).toBeNull()

    // Unreadable when 409 refetch fails offline
    savedElsewhere('Third tab.')
    route.reads = 'down'
    changeVoice('Lost.')
    await vi.runAllTimersAsync()
    expect([shownKit(brandId), kitTrouble(brandId)]).toEqual([null, { kind: 'unreadable', unsaved: ['voice'] }])
  })

  it('never treats corrupt/offline kits as empty, preserves pending local edits over refetches, and deduplicates strict-mode loadFirstKit', async () => {
    route.kit = { broken: true }
    await loadKit('w', brandId)
    expect([shownKit(brandId), kitTrouble(brandId)]).toEqual([null, { kind: 'unreadable', unsaved: [] }])

    brandId = `brand-${++brand}`
    route.read = 0
    route.kit = stored('First.', '2026-11-21T10:00:00.000Z')
    await Promise.all([loadFirstKit('w', brandId), loadFirstKit('w', brandId)])
    expect(route.read).toBe(1)

    changeVoice('Pending.')
    await loadKit('w', brandId)
    expect(shownKit(brandId)?.voice).toBe('Pending.')
    await vi.runAllTimersAsync()
    expect((route.kit as StoredBrandKit).voice).toBe('Pending.')
  })

  it('reports changed kit parts in form order while ignoring reordered keys or omitted undefined fields', () => {
    const style = {
      token: 'headline',
      name: 'Headline',
      font: { family: 'Lora' },
      fontWeight: 700,
      fontStyle: 'normal' as const,
      letterSpacing: { unit: 'percent' as const, value: 0 },
    }
    const reordered = {
      letterSpacing: { value: 0, unit: 'percent' as const },
      fontStyle: 'normal' as const,
      fontWeight: 700,
      font: { family: 'Lora' },
      name: 'Headline',
      token: 'headline',
      lineHeight: undefined,
    }
    expect(
      changedParts({ ...EMPTY_BRAND_KIT, textStyles: [style] }, { ...EMPTY_BRAND_KIT, textStyles: [reordered] }),
    ).toEqual([])
    expect(
      changedParts(EMPTY_BRAND_KIT, {
        ...EMPTY_BRAND_KIT,
        voice: 'Bold.',
        logoAssetId: 'a1',
        colors: [{ token: 'primary', name: 'Ink', value: '#14213DFF' }],
      }),
    ).toEqual(['colors', 'logo', 'voice'])
  })
})
