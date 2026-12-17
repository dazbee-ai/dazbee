// The estimate an AI action shows on hover, against Postgres from Docker Compose.
import { describe, expect, it } from 'vitest'

import { AiEstimateQuery, type AiFunction } from '@dazbee/schema'

import { presetOf } from '../functions/ai-function.ts'
import { giveGrant } from '../ledger.ts'
import { presetNumbers } from '../measured.ts'
import { presetsFor } from '../picks.ts'
import { db, newWorkspace } from '../test-ai.ts'
import { actionHold, estimateAction } from './estimate.ts'

/** A workspace with a fresh gift grant of `amount`, at the usage rate of the day. */
async function workspaceWith(amount: bigint | null): Promise<string> {
  const workspace = newWorkspace()
  if (amount !== null) {
    await giveGrant(db, { workspace, amount, expiresAt: new Date(Date.now() + 86_400_000) })
  }
  return workspace
}

const roundQuery = AiEstimateQuery.parse({ action: 'round' })

describe('estimateAction', () => {
  it('gives a round on a fresh gift its hold over the grant, as a whole percent', async () => {
    const hold = await actionHold(db, await workspaceWith(null), roundQuery)
    const workspace = await workspaceWith(hold * 25n)
    expect(await estimateAction(db, workspace, roundQuery)).toEqual({ share: 4, seconds: 33 + 28 })
  })

  it('says under 1% for a hold below a hundredth of the allowance, and gives no share with none', async () => {
    const hold = await actionHold(db, await workspaceWith(null), roundQuery)
    expect((await estimateAction(db, await workspaceWith(hold * 1000n), roundQuery)).share).toBe('under-1')
    expect((await estimateAction(db, await workspaceWith(null), roundQuery)).share).toBeNull()
  })

  it('sums each job kind’s longest path, the calls side by side 4 at a time', async () => {
    const workspace = await workspaceWith(null)
    const seconds = async (query: unknown) =>
      (await estimateAction(db, workspace, AiEstimateQuery.parse(query))).seconds
    expect(await seconds({ action: 'round' })).toBe(33 + 28)
    expect(await seconds({ action: 'try-again' })).toBe(28)
    expect(await seconds({ action: 'refine' })).toBe(2 + 117)
    expect(
      await seconds({
        action: 'resize',
        sizes: [
          { width: 1080, height: 1920 },
          { width: 1200, height: 628 },
        ],
      }),
    ).toBe(117)
    const story = { width: 1080, height: 1920 }
    expect(await seconds({ action: 'resize', sizes: [story, story, story, story, story] })).toBe(2 * 117)
    expect(await seconds({ action: 'layering' })).toBe(48 + 46)
    expect(await seconds({ action: 'layering', sizes: [story, story, story] })).toBe(48 + 2 * 46)
    expect(await seconds({ action: 'layering', sizes: [story, story, story, story, story] })).toBe(2 * 48 + 3 * 46)
  })

  it('counts a kit rebuild’s calls 12 at a time: its 20 assign calls in two turns, its 5 card calls in one', async () => {
    const presets = await presetsFor(db)
    const slowest = async (fn: AiFunction) => {
      const name = presets[fn] ?? ''
      const preset = presetOf(fn, name)
      if (!preset) throw new Error(`no preset ${name} of ${fn}`)
      return (await presetNumbers(db, fn, name, preset)).seconds
    }
    const turns = [
      await slowest('design-families'),
      await slowest('looks-group'),
      2 * (await slowest('looks-assign')),
      await slowest('look-card'),
    ]
    const query = AiEstimateQuery.parse({ action: 'kit-rebuild' })
    expect((await estimateAction(db, await workspaceWith(null), query)).seconds).toBe(
      turns.reduce((sum, seconds) => sum + seconds, 0),
    )
  })

  it('holds more for more sizes', async () => {
    const workspace = await workspaceWith(null)
    const hold = (query: unknown) => actionHold(db, workspace, AiEstimateQuery.parse(query))
    const one = await hold({ action: 'resize', sizes: [{ width: 1080, height: 1920 }] })
    const two = await hold({
      action: 'resize',
      sizes: [
        { width: 1080, height: 1920 },
        { width: 1080, height: 1920 },
      ],
    })
    expect(two).toBeGreaterThan(one)
  })

  it('adds the reference read to a round with a reference ad: its cost to the hold, its seconds to the wait', async () => {
    const workspace = await workspaceWith(null)
    const withOne = AiEstimateQuery.parse({ action: 'round', reference: 'true' })
    // The reference read's first guess, with the hold's margin.
    expect((await actionHold(db, workspace, withOne)) - (await actionHold(db, workspace, roundQuery))).toBe(87_500n)
    expect((await estimateAction(db, workspace, withOne)).seconds).toBe(6 + 33 + 28)
  })
})
