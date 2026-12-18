// Pilot AI cost, layer-split, daily check, and overview-figure aggregations.
import { describe, expect, it } from 'vitest'

import type { AiCostRow, DailyCheck } from '@dazbee/schema'

import { checkPanels, costsByDay, daysFrom, layerSplitByDay, OTHER, overviewFigures } from './ai-overview-data.ts'

const cost = (day: string, fn: string, seller: string, realCost: number, more: Partial<AiCostRow> = {}): AiCostRow => ({
  day,
  feature: 'refine',
  function: fn,
  preset: 'p',
  model: 'm',
  seller,
  calls: 1,
  done: 1,
  realCost,
  charged: 0,
  ...more,
})
const check = (
  seller: string,
  day: string,
  state: DailyCheck['state'],
  ourCost: number,
  sellerCost: number | null,
): DailyCheck => ({
  seller,
  day,
  currency: seller === 'openai' ? 'USD' : 'INR',
  ourCost,
  sellerCost,
  outsideCalls: null,
  state,
  source: null,
  checkedAt: '2026-11-20T00:00:00.000Z',
})

const DAYS = ['2026-11-19', '2026-11-20', '2026-11-21']

describe('ai-overview-data aggregations', () => {
  it('aggregates daily costs by seller/function, GPU layer-split real vs charged, and UTC month-crossing day ranges', () => {
    expect(daysFrom('2026-11-29', '2026-12-01')).toEqual(['2026-11-29', '2026-11-30', '2026-12-01'])

    const costs = [
      cost('2026-11-21', 'refine-edit', 'pixazo', 2),
      cost('2026-11-19', 'reading', 'openai', 0.5),
      cost('2026-11-19', 'refine-edit', 'openai', 1.25),
      cost('2026-11-20', 'test-function', 'test-seller', 4),
      cost('2026-10-01', 'reading', 'meta', 9),
      cost('2026-11-21', 'resize', 'zenmux', 0, { done: 0 }),
    ]
    expect(costsByDay(costs, DAYS, 'seller')).toEqual([
      { key: 'openai', slot: 0, values: [1.75, 0, 0] },
      { key: 'pixazo', slot: 4, values: [0, 0, 2] },
      { key: OTHER, slot: -1, values: [0, 4, 0] },
    ])

    const split = layerSplitByDay(
      [
        cost('2026-11-20', 'layer-split', 'modal', 1.2, { charged: 1.83 }),
        cost('2026-11-20', 'layer-split', 'modal', 0.4, { charged: 1.83 }),
      ],
      DAYS,
    )
    expect([split?.real.map((v) => Number(v.toFixed(6))), split?.charged]).toEqual([
      [0, 1.6, 0],
      [0, 3.66, 0],
    ])
    expect(layerSplitByDay([cost('2026-11-21', 'refine-edit', 'pixazo', 2)], DAYS)).toBeNull()
  })

  it('builds seller check panels with red-day indices and sums overview figures', () => {
    const checks = [check('meta', '2026-11-20', 'red', 0.93, 5), check('openai', '2026-11-19', 'ok', 1, 1.01)]
    expect(checkPanels(checks, DAYS)).toEqual([
      { seller: 'openai', currency: 'USD', ours: [1, null, null], theirs: [1.01, null, null], red: [] },
      { seller: 'meta', currency: 'INR', ours: [null, 0.93, null], theirs: [null, 5, null], red: [1] },
    ])
    expect(
      overviewFigures({
        today: [
          cost('2026-11-21', 'refine-edit', 'pixazo', 2, { calls: 3, done: 2 }),
          cost('2026-11-21', 'reading', 'openai', 1),
        ],
        checks,
        unknownCalls: [{ seller: 'pixazo', day: '2026-11-19', calls: 2 }],
      }),
    ).toEqual({ callsToday: 4, doneToday: 3, unknownCalls: 2, redDays: 1, checkedDays: 2 })
  })
})
