// Verifies the initial migration seeds AI settings, currency rates, model sellers, and prices.
import { describe, expect, it } from 'vitest'

import { MIGRATIONS } from './index.ts'
import { applyMigrations, freshDatabase, withClient } from './test-migrations.ts'

describe('the seeded AI price list and settings', () => {
  it('seeds ai_settings, currency_rates, model_sellers, and ai_prices including fast tier and cache writes', async () => {
    const seeded = await freshDatabase()
    await applyMigrations(seeded, MIGRATIONS)
    const read = await withClient(seeded, async (client) => ({
      settings: (
        await client.query(
          `select id, usage_rate::int as usage_rate, job_limit, layer_split_512::int as s512, layer_split_1024::int as s1024 from ai_settings`,
        )
      ).rows,
      rates: (await client.query(`select currency, rate::int as rate from currency_rates order by currency`)).rows,
      sellerCount: Number((await client.query(`select count(*) from model_sellers`)).rows[0]?.count),
      priceCount: Number((await client.query(`select count(*) from ai_prices`)).rows[0]?.count),
      terraSellers: (
        await client.query(`select seller, position from model_sellers where model = 'gpt-6.1-terra' order by position`)
      ).rows,
      cacheWrites: (
        await client.query(
          `select model, unit, price_per_million::int as price from ai_prices where seller = 'openai' and unit like '%cache-write-input-token' order by model, unit`,
        )
      ).rows,
    }))

    expect(read.settings).toEqual([{ id: 1, usage_rate: 1_000_000, job_limit: 3, s512: 3_500_000, s1024: 6_000_000 }])
    expect(read.rates).toEqual([
      { currency: 'INR', rate: 1_000_000 },
      { currency: 'USD', rate: 96_310_000 },
    ])
    expect(read.sellerCount).toBe(18)
    expect(read.priceCount).toBe(59)
    expect(read.terraSellers).toEqual([
      { seller: 'openai', position: 1 },
      { seller: 'zenmux', position: 2 },
      { seller: 'openrouter', position: 3 },
    ])
    expect(read.cacheWrites).toEqual([
      { model: 'gpt-6-luna', unit: 'cache-write-input-token', price: 125_000 },
      { model: 'gpt-6-luna', unit: 'fast-cache-write-input-token', price: 250_000 },
      { model: 'gpt-6.1-terra', unit: 'cache-write-input-token', price: 1_250_000 },
      { model: 'gpt-6.1-terra', unit: 'fast-cache-write-input-token', price: 2_500_000 },
      { model: 'gpt-6.2-sol', unit: 'cache-write-input-token', price: 2_500_000 },
      { model: 'gpt-6.2-sol', unit: 'fast-cache-write-input-token', price: 5_000_000 },
    ])
  })
})
