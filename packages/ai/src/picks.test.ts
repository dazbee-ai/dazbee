// The presets a mode uses, with picks counted in, adding a pick, and an AI function's picks. Each case adds its
// picks in a transaction it rolls back, so no other test file ever reads them.
import { asc, eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'

import { aiPicks, type Tx } from '@dazbee/db'

import { addPick, NO_MODE, pickModes, PickRefused, picksOf, presetsFor, presetsInUse } from './picks.ts'
import { db } from './test-ai.ts'

/** Thrown to roll a case's transaction back. */
class RolledBack extends Error {}

/** Runs `use` in a transaction that is rolled back; what it gave. */
async function rolledBack<T>(use: (tx: Tx) => Promise<T>): Promise<T> {
  let result: T | undefined
  await db
    .transaction(async (tx) => {
      result = await use(tx)
      throw new RolledBack()
    })
    .catch((error: unknown) => {
      if (!(error instanceof RolledBack)) throw error
    })
  return result as T
}

/** Writes a pick's row, whatever its preset, as a build whose code had that preset added it. */
const pick = (tx: Tx, fn: string, mode: string, preset: string) =>
  tx.insert(aiPicks).values({ function: fn, mode, preset, setBy: 'admin' })

/** Every row of the round plan's picks, oldest first. */
const rows = (tx: Tx) => tx.select().from(aiPicks).where(eq(aiPicks.function, 'round-plan')).orderBy(asc(aiPicks.id))

describe('presetsFor', () => {
  it('gives every AI function its default preset when there are no picks', async () => {
    const presets = await rolledBack((tx) => presetsFor(tx))
    expect(presets['round-plan']).toBe('light-luna')
    expect(presets).toMatchObject({ draft: 'gpt-image-medium', resize: 'seedream', 'layer-split': 'ming' })
  })

  it('gives an AI function its newest pick under no mode', async () => {
    const read = await rolledBack(async (tx) => {
      await pick(tx, 'round-plan', NO_MODE, 'full-terra')
      const picked = await presetsFor(tx)
      await pick(tx, 'round-plan', NO_MODE, 'light-luna')
      return { picked, back: await presetsFor(tx) }
    })
    expect(read.picked['round-plan']).toBe('full-terra')
    expect(read.back['round-plan']).toBe('light-luna')
  })

  it('runs the code’s own choice when the newest pick names a preset the code doesn’t have', async () => {
    const read = await rolledBack(async (tx) => {
      await pick(tx, 'round-plan', NO_MODE, 'full-terra')
      await pick(tx, 'round-plan', NO_MODE, 'gone-preset')
      return presetsFor(tx)
    })
    expect(read['round-plan']).toBe('light-luna')
  })

  it('ignores legacy picks kept under old mode names', async () => {
    const read = await rolledBack(async (tx) => {
      await pick(tx, 'draft', 'fast', 'gone-preset')
      await pick(tx, 'draft', NO_MODE, 'gpt-image-medium')
      return presetsFor(tx)
    })
    expect(read.draft).toBe('gpt-image-medium')
  })
})

describe('presetsInUse', () => {
  it('gives every AI function its default under no mode', async () => {
    const read = await rolledBack((tx) => presetsInUse(tx))
    const code = { source: 'code', lacking: null, pickedAt: null }
    expect(read['round-plan']).toEqual([{ mode: NO_MODE, preset: 'light-luna', ...code }])
    expect(read.draft).toEqual([{ mode: NO_MODE, preset: 'gpt-image-medium', ...code }])
  })

  it('says a pick chose the preset, and when', async () => {
    const read = await rolledBack(async (tx) => {
      await addPick(tx, { function: 'round-plan', mode: NO_MODE, preset: 'full-terra', by: 'admin' })
      return { inUse: await presetsInUse(tx), kept: await rows(tx) }
    })
    expect(read.inUse['round-plan']).toEqual([
      { mode: NO_MODE, preset: 'full-terra', source: 'pick', lacking: null, pickedAt: read.kept[0]?.setAt },
    ])
  })

  it('names the newest pick’s preset when the code has none by that name, and gives the code’s choice', async () => {
    const read = await rolledBack(async (tx) => {
      await addPick(tx, { function: 'round-plan', mode: NO_MODE, preset: 'full-terra', by: 'admin' })
      await pick(tx, 'round-plan', NO_MODE, 'gone-preset')
      return (await presetsInUse(tx))['round-plan']
    })
    expect(read[0]).toMatchObject({ mode: NO_MODE, preset: 'light-luna', source: 'code', lacking: 'gone-preset' })
    expect(read[0]?.pickedAt).toBeInstanceOf(Date)
  })
})

describe('pickModes', () => {
  it('picks every AI function under no mode', () => {
    expect(pickModes('round-plan')).toEqual([NO_MODE])
    expect(pickModes('draft')).toEqual([NO_MODE])
  })
})

describe('addPick', () => {
  it('adds a row and changes none, so picking an earlier preset again is a third row', async () => {
    const read = await rolledBack(async (tx) => {
      const current = async () => (await presetsFor(tx))['round-plan']
      const used = [await current()]
      await addPick(tx, { function: 'round-plan', mode: NO_MODE, preset: 'full-terra', by: 'ada' })
      const first = await rows(tx)
      used.push(await current())
      await addPick(tx, { function: 'round-plan', mode: NO_MODE, preset: 'light-luna', by: 'bo' })
      used.push(await current())
      await addPick(tx, { function: 'round-plan', mode: NO_MODE, preset: 'full-terra', by: 'ada' })
      used.push(await current())
      return { used, first, all: await rows(tx) }
    })
    expect(read.used).toEqual(['light-luna', 'full-terra', 'light-luna', 'full-terra'])
    expect(read.all.map((row) => [row.mode, row.preset, row.setBy])).toEqual([
      [NO_MODE, 'full-terra', 'ada'],
      [NO_MODE, 'light-luna', 'bo'],
      [NO_MODE, 'full-terra', 'ada'],
    ])
    // The first row is as it was added, and each pick is later than the one before it.
    expect(read.all[0]).toEqual(read.first[0])
    const times = read.all.map((row) => row.setAt.getTime())
    expect(times).toEqual([...new Set(times)].sort((a, b) => a - b))
  })

  it('keeps a pick for a function under no mode', async () => {
    const read = await rolledBack(async (tx) => {
      await addPick(tx, { function: 'draft', mode: NO_MODE, preset: 'gpt-image-medium', by: 'admin' })
      return (await presetsInUse(tx)).draft
    })
    expect(read).toMatchObject([{ mode: NO_MODE, preset: 'gpt-image-medium', source: 'pick' }])
  })

  it('refuses a preset or an AI function the code doesn’t have, and any named mode, writing nothing', async () => {
    const read = await rolledBack(async (tx) => {
      const before = await tx.select().from(aiPicks)
      const refused: unknown[] = []
      for (const [fn, mode, preset] of [
        ['round-plan', NO_MODE, 'gone-preset'],
        ['round-plan', 'precise', 'light-luna'],
        ['round-plan', 'careful', 'light-luna'],
        ['draft', 'fast', 'gpt-image-medium'],
        ['no-function', NO_MODE, 'light-luna'],
      ] as const) {
        refused.push(await addPick(tx, { function: fn, mode, preset, by: 'admin' }).catch((error: unknown) => error))
      }
      return { refused, before, kept: await tx.select().from(aiPicks) }
    })
    for (const error of read.refused) expect(error).toBeInstanceOf(PickRefused)
    expect(read.refused.map((error) => (error as Error).message)).toEqual([
      'round-plan has no preset gone-preset',
      'No mode changes round-plan',
      'No mode changes round-plan',
      'No mode changes draft',
      'There is no AI function no-function',
    ])
    expect(read.kept).toEqual(read.before)
  })

  it('tells its check when the newest pick for the function was made, and writes nothing when the check refuses', async () => {
    const read = await rolledBack(async (tx) => {
      const told: (Date | null)[] = []
      const pickRound = (preset: string, check?: (pickedAt: Date | null) => void) =>
        addPick(tx, { function: 'round-plan', mode: NO_MODE, preset, by: 'admin' }, check)
      await pickRound('full-terra', (pickedAt) => told.push(pickedAt))
      await pickRound('light-luna', (pickedAt) => told.push(pickedAt))
      const refused = await pickRound('full-terra', () => {
        throw new Error('changed meanwhile')
      }).catch((error: Error) => error.message)
      return { told, refused, kept: await rows(tx) }
    })
    expect(read.told).toEqual([null, read.kept[0]?.setAt])
    expect(read.refused).toBe('changed meanwhile')
    expect(read.kept.map((row) => row.preset)).toEqual(['full-terra', 'light-luna'])
  })
})

describe('picksOf', () => {
  it('gives an AI function’s picks, the newest first, with who made each and when', async () => {
    const read = await rolledBack(async (tx) => {
      await addPick(tx, { function: 'round-plan', mode: NO_MODE, preset: 'full-terra', by: 'ada' })
      await addPick(tx, { function: 'round-plan', mode: NO_MODE, preset: 'light-luna', by: 'bo' })
      await addPick(tx, { function: 'draft', mode: NO_MODE, preset: 'gpt-image-medium', by: 'ada' })
      await addPick(tx, { function: 'round-plan', mode: NO_MODE, preset: 'full-terra', by: 'bo' })
      return { all: await picksOf(tx, 'round-plan', 10), newest: await picksOf(tx, 'round-plan', 2) }
    })
    expect(read.all.map(({ mode, preset, setBy }) => ({ mode, preset, setBy }))).toEqual([
      { mode: NO_MODE, preset: 'full-terra', setBy: 'bo' },
      { mode: NO_MODE, preset: 'light-luna', setBy: 'bo' },
      { mode: NO_MODE, preset: 'full-terra', setBy: 'ada' },
    ])
    for (const kept of read.all) expect(kept.setAt).toBeInstanceOf(Date)
    expect(read.newest).toEqual(read.all.slice(0, 2))
  })
})
