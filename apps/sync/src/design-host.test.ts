// The designs the sync server holds, on Postgres (D8, D11): single-load admission, fold on unload,
// byte-budget eviction / serverBusy, designDeleted, and connect held across an unload fold.
import { afterAll, describe, expect, it } from 'vitest'

import { loadDesignRows } from '@dazbee/db'
import { type Journal } from '@dazbee/doc/sync'
import { SYNC_CLOSE } from '@dazbee/schema'

import { type DesignsOptions, openDesigns } from './design-host.ts'
import { LIMITS } from './limits.ts'
import { pgJournal } from './pg-journal.ts'
import {
  BOB,
  changes,
  deleteDesign,
  editor,
  hello,
  rename,
  socket,
  storeSaved,
  typesOf,
  welcomeOf,
} from './test-saves.ts'
import { closeDatabase, db, until } from './test-sync.ts'

afterAll(() => closeDatabase())

const options = (more: Partial<DesignsOptions> = {}): DesignsOptions => ({
  db,
  limits: { idleMs: 0, idleDesigns: 50, loadedBytes: LIMITS.loadedBytes },
  ...more,
})

function counted() {
  const counts = { loads: 0 }
  const journal = (designId: string, turn: () => Promise<void>): Journal => {
    const pg = pgJournal(db, designId, turn)
    return {
      ...pg,
      load: () => {
        counts.loads++
        return pg.load()
      },
    }
  }
  return { counts, journal }
}

const folding = { count: 0 }

function heldFolds() {
  let held: { wait: Promise<void> } | undefined
  const journal = (designId: string, turn: () => Promise<void>): Journal => {
    const pg = pgJournal(db, designId, turn)
    return {
      ...pg,
      fold: async (saved, expected) => {
        folding.count++
        const now = held
        held = undefined
        if (now) await now.wait
        return pg.fold(saved, expected)
      },
    }
  }
  const holdFold = () => {
    folding.count = 0
    let release = () => {}
    held = { wait: new Promise<void>((resolve) => (release = resolve)) }
    return release
  }
  return { journal, holdFold }
}

const nameOf = async (designId: string, layer: string) =>
  ((await loadDesignRows(db, designId))?.saved.state.nodes[layer] as { name?: string } | undefined)?.name

describe('openDesigns', () => {
  it('stores what tabs changed, unloads the design with a fold once they leave, and opens it again the same', async () => {
    const id = await storeSaved()
    const designs1 = openDesigns(options())
    const a = socket()
    designs1.connect(id, a, hello(), editor())
    await designs1.settled()
    designs1.message(id, a, changes(1, 0, [rename('l0', 'Kept')]), 100)
    await designs1.settled()
    expect(typesOf(a)).toEqual(['welcome', 'accepted'])
    designs1.close(id, a)
    await until(() => designs1.host(id) === undefined)
    const rows = await loadDesignRows(db, id)
    expect(rows?.journal).toEqual([])
    expect(await nameOf(id, 'l0')).toBe('Kept')
    const designs2 = openDesigns(options())
    const b = socket()
    designs2.connect(id, b, hello(), editor(BOB))
    await designs2.settled()
    const { catchUp } = welcomeOf(b)
    expect('design' in catchUp && (catchUp.design.nodes.l0 as { name: string }).name).toBe('Kept')
  })

  it('loads a design once for tabs that connect together, and welcomes each', async () => {
    const id = await storeSaved()
    const { counts, journal } = counted()
    const held = openDesigns(options({ journal }))
    const a = socket()
    const b = socket()
    held.connect(id, a, hello(), editor())
    held.connect(id, b, hello(), editor(BOB))
    await held.settled()
    expect(counts.loads).toBe(1)
    expect([typesOf(a)[0], typesOf(b)[0]]).toEqual(['welcome', 'welcome'])
    expect(welcomeOf(a).tabId).not.toBe(welcomeOf(b).tabId)
  })

  it('unloads an idle design to admit another past the byte budget, and refuses one with serverBusy when none is idle', async () => {
    const x = await storeSaved()
    const y = await storeSaved()
    const sized = openDesigns(options())
    const probe = socket()
    sized.connect(x, probe, hello(), editor())
    await sized.settled()
    const one = sized.loadedBytes()
    sized.close(x, probe)
    await until(() => sized.host(x) === undefined)
    const lines: string[] = []
    const limits = { idleMs: 60_000, idleDesigns: 50, loadedBytes: Math.floor(one * 1.5) }
    const held = openDesigns(options({ limits, log: (line) => lines.push(line) }))
    const a = socket()
    held.connect(x, a, hello(), editor())
    await held.settled()
    const busy = socket()
    held.connect(y, busy, hello(), editor())
    await held.settled()
    expect(busy.closed?.code).toBe(SYNC_CLOSE.serverBusy)
    expect(lines.some((line) => line.includes(`design ${y}: serverBusy`))).toBe(true)
    held.message(x, a, changes(1, 0, [rename('l0', 'Folded')]), 100)
    held.close(x, a)
    await held.settled()
    expect(held.host(x)).toBeDefined()
    const b = socket()
    held.connect(y, b, hello(), editor())
    await held.settled()
    expect(typesOf(b)).toEqual(['welcome'])
    expect(held.host(x)).toBeUndefined()
    expect(await nameOf(x, 'l0')).toBe('Folded')
    expect((await loadDesignRows(db, x))?.journal).toEqual([])
  })

  it('closes every tab with designDeleted when the design is deleted while open, and every tab after', async () => {
    const id = await storeSaved()
    const lines: string[] = []
    const held = openDesigns(options({ log: (line) => lines.push(line) }))
    const a = socket()
    const b = socket()
    held.connect(id, a, hello(), editor())
    held.connect(id, b, hello(), editor(BOB))
    await held.settled()
    await deleteDesign(id)
    held.message(id, a, changes(1, 0, [rename('l0', 'Gone')]), 100)
    await held.settled()
    expect([a.closed?.code, b.closed?.code]).toEqual([SYNC_CLOSE.designDeleted, SYNC_CLOSE.designDeleted])
    expect(typesOf(a)).not.toContain('accepted')
    expect(held.host(id)).toBeUndefined()
    expect(lines).toContain(`design ${id}: the design was deleted`)
    const c = socket()
    held.connect(id, c, hello(), editor())
    await held.settled()
    expect(c.closed?.code).toBe(SYNC_CLOSE.designDeleted)
  })

  it('holds a connect that comes during an unload, then opens the design again from the fold', async () => {
    const id = await storeSaved()
    const { journal, holdFold } = heldFolds()
    const held = openDesigns(options({ journal }))
    const a = socket()
    held.connect(id, a, hello(), editor())
    await held.settled()
    held.message(id, a, changes(1, 0, [rename('l0', 'Folded')]), 100)
    await held.settled()
    const release = holdFold()
    held.close(id, a)
    await until(() => folding.count > 0)
    const b = socket()
    held.connect(id, b, hello(), editor(BOB))
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(b.frames).toEqual([])
    release()
    await held.settled()
    const { catchUp } = welcomeOf(b)
    expect('design' in catchUp && (catchUp.design.nodes.l0 as { name: string }).name).toBe('Folded')
  })
})
