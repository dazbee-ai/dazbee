// Every migration applies cleanly and keeps the rows written under the ones before it. Each case
// makes its own throwaway database on the Postgres `DATABASE_URL` names (compose locally and in CI).
import type pg from 'pg'
import { describe, expect, it } from 'vitest'

import { MIGRATIONS } from './index.ts'
import { applyMigrations, firstMigrations, freshDatabase, journal, withClient } from './test-migrations.ts'

/**
 * The rows every case writes under one migration and reads back after the next: one of each kind
 * of record a person keeps, each found again by its first column.
 */
const ROWS = {
  users: { id: 'user-kept', workos_user_id: 'workos-kept', email: 'ann@example.com', name: 'Ann' },
  workspaces: { id: 'workspace-kept', name: 'Harbour' },
  memberships: { workspace_id: 'workspace-kept', user_id: 'user-kept', role: 'owner' },
  brands: { id: 'brand-kept', workspace_id: 'workspace-kept', name: 'Harbour Coffee' },
  projects: { id: 'project-kept', workspace_id: 'workspace-kept', brand_id: 'brand-kept', name: 'Spring launch' },
  boards: {
    id: 'board-kept',
    workspace_id: 'workspace-kept',
    brand_id: 'brand-kept',
    project_id: 'project-kept',
    name: 'Mood',
    content: { pages: {}, sections: {}, pictures: {}, notes: {}, connectors: {}, comments: {} },
  },
  designs: {
    id: 'design-kept',
    workspace_id: 'workspace-kept',
    brand_id: 'brand-kept',
    project_id: 'project-kept',
    name: 'Spring sale',
    schema_version: 1,
  },
  assets: {
    id: 'asset-kept',
    workspace_id: 'workspace-kept',
    brand_id: 'brand-kept',
    sha256: 'a'.repeat(64),
    content_type: 'image/png',
    byte_size: 1024,
    width: 100,
    height: 100,
    name: 'Hero.png',
  },
  design_saves: {
    design_id: 'design-kept',
    sync_id: 'sync-kept',
    entry: '3',
    seq: '2',
    last_entry: '3',
    state: Buffer.from('{"meta":{"name":"Spring sale"}}'),
    placed: { p1: { seq: 1, author: 1 } },
    tabs: {},
    next_tab_id: 1,
    versioned_seq: '0',
  },
} as const

/** Writes `ROWS`, naming only their columns, so a table that has since gained columns takes them too. */
async function writeRows(client: pg.Client): Promise<void> {
  for (const [table, row] of Object.entries(ROWS)) {
    const columns = Object.keys(row).map((c) => `"${c}"`)
    const values = columns.map((_, i) => `$${i + 1}`)
    await client.query(
      `insert into "${table}" (${columns.join(', ')}) values (${values.join(', ')})`,
      Object.values(row),
    )
  }
}

/** The columns `ROWS` names, read back from each table's rows with the same first column. */
async function readRows(client: pg.Client): Promise<Record<string, unknown[]>> {
  const read: Record<string, unknown[]> = {}
  for (const [table, row] of Object.entries(ROWS)) {
    const [key = '', ...rest] = Object.keys(row)
    const columns = [key, ...rest].map((c) => `"${c}"`)
    // bigint columns come back as strings, so they compare with the strings written.
    const result = await client.query(`select ${columns.join(', ')} from "${table}" where "${key}" = $1`, [
      Object.values(row)[0],
    ])
    read[table] = result.rows
  }
  return read
}

const expectedRows = () => Object.fromEntries(Object.entries(ROWS).map(([table, row]) => [table, [row]]))

describe('the migrations', () => {
  // The migrator runs only migrations newer than the newest it has run, so one listed out of order would never run.
  it('are listed oldest first, each made after the one before', () => {
    const times = journal.entries.map((e) => e.when)
    expect(times).toEqual(times.toSorted((a, b) => a - b))
    expect(new Set(times).size).toBe(times.length)
  })

  it('apply to a fresh database, keeping core records and enforcing trigger and scope constraints', async () => {
    const url = await freshDatabase()
    expect(await applyMigrations(url, MIGRATIONS)).toBe(journal.entries.length)
    await withClient(url, writeRows)
    expect(await withClient(url, readRows)).toEqual(expectedRows())

    const version = {
      id: 'version-kept',
      design_id: 'design-kept',
      kind: 'beforeAgent',
      name: 'Claude (agent)',
      sync_id: 'sync-kept',
      seq: '2',
      schema_version: 1,
      state: Buffer.from('{"meta":{"name":"Spring sale"}}'),
    }
    await withClient(url, async (client) => {
      const columns = Object.keys(version)
      await client.query(
        `insert into design_versions (${columns.map((c) => `"${c}"`).join(', ')}) values (${columns.map((_, i) => `$${i + 1}`).join(', ')})`,
        Object.values(version),
      )
      const read = await client.query(
        `select ${columns.map((c) => `"${c}"`).join(', ')} from design_versions where id = $1`,
        [version.id],
      )
      expect(read.rows).toEqual([version])

      // ai_ledger trigger refuses updates and deletes.
      await client.query(`insert into ai_ledger (grant_id, job_id, kind, amount) values ('g1', 'j1', 'hold', -100)`)
      await expect(client.query(`update ai_ledger set amount = -200 where grant_id = 'g1'`)).rejects.toThrow(
        /only ever added/,
      )
      await expect(client.query(`delete from ai_ledger where grant_id = 'g1'`)).rejects.toThrow(/only ever added/)

      // assets_single_scope rejects setting two scopes at once.
      await expect(
        client.query(
          `insert into assets (id, workspace_id, brand_id, project_id, design_id, sha256, content_type, byte_size, width, height)
           values ('a-bad', 'workspace-kept', 'brand-kept', 'project-kept', 'design-kept', 'abc', 'image/png', 10, 10, 10)`,
        ),
      ).rejects.toThrow(/assets_single_scope/)

      // asset_folders_sibling_name enforces case-insensitive uniqueness per (brand, project, parent).
      await client.query(
        `insert into asset_folders (id, workspace_id, brand_id, name) values ('f1', 'workspace-kept', 'brand-kept', 'Photos')`,
      )
      await expect(
        client.query(
          `insert into asset_folders (id, workspace_id, brand_id, name) values ('f2', 'workspace-kept', 'brand-kept', 'photos')`,
        ),
      ).rejects.toThrow(/asset_folders_sibling_name/)

      // feeds + feed_rows store brand-scoped feed tables, enforce composite (brand_id, workspace_id) FK, and cascade row deletes.
      await client.query(
        `insert into feeds (id, workspace_id, brand_id, name, variables, created_by)
         values ('feed-kept', 'workspace-kept', 'brand-kept', 'Summer Drinks', '[{"id":"name","name":"Name","type":"text"}]'::jsonb, 'user-kept')`,
      )
      await client.query(
        `insert into feed_rows (id, feed_id, position, values)
         values ('row-kept', 'feed-kept', 0, '{"name":"Matcha Latte"}'::jsonb)`,
      )
      const feedRead = await client.query(
        `select f.id, f.name, f.created_by, r.id as row_id, r.values
         from feeds f join feed_rows r on r.feed_id = f.id where f.id = 'feed-kept'`,
      )
      expect(feedRead.rows).toEqual([
        {
          id: 'feed-kept',
          name: 'Summer Drinks',
          created_by: 'user-kept',
          row_id: 'row-kept',
          values: { name: 'Matcha Latte' },
        },
      ])
      await expect(
        client.query(
          `insert into feeds (id, workspace_id, brand_id, name, variables)
           values ('feed-bad', 'workspace-kept', 'brand-missing', 'Bad', '[]'::jsonb)`,
        ),
      ).rejects.toThrow(/feeds_brand_id_workspace_id_brands_id_workspace_id_fk|foreign key/i)
      await client.query(`delete from feeds where id = 'feed-kept'`)
      const cascaded = await client.query(`select id from feed_rows where feed_id = 'feed-kept'`)
      expect(cascaded.rows).toEqual([])

      // Initial migration seeds AI settings, currency rates, model sellers, and prices.
      const settings = (
        await client.query(
          `select id, usage_rate::int as usage_rate, job_limit, layer_split_512::int as s512, layer_split_1024::int as s1024 from ai_settings`,
        )
      ).rows
      const rates = (await client.query(`select currency, rate::int as rate from currency_rates order by currency`))
        .rows
      const sellerCount = Number((await client.query(`select count(*) from model_sellers`)).rows[0]?.count)
      const priceCount = Number((await client.query(`select count(*) from ai_prices`)).rows[0]?.count)
      const terraSellers = (
        await client.query(`select seller, position from model_sellers where model = 'gpt-6.1-terra' order by position`)
      ).rows
      const cacheWrites = (
        await client.query(
          `select model, unit, price_per_million::int as price from ai_prices where seller = 'openai' and unit like '%cache-write-input-token' order by model, unit`,
        )
      ).rows
      expect(settings).toEqual([{ id: 1, usage_rate: 1_000_000, job_limit: 3, s512: 3_500_000, s1024: 6_000_000 }])
      expect(rates).toEqual([
        { currency: 'INR', rate: 1_000_000 },
        { currency: 'USD', rate: 96_310_000 },
      ])
      expect(sellerCount).toBe(20)
      expect(priceCount).toBe(61)
      expect(terraSellers).toEqual([
        { seller: 'openai', position: 1 },
        { seller: 'zenmux', position: 2 },
        { seller: 'openrouter', position: 3 },
      ])
      expect(cacheWrites).toEqual([
        { model: 'gpt-6-luna', unit: 'cache-write-input-token', price: 125_000 },
        { model: 'gpt-6-luna', unit: 'fast-cache-write-input-token', price: 250_000 },
        { model: 'gpt-6.1-terra', unit: 'cache-write-input-token', price: 1_250_000 },
        { model: 'gpt-6.1-terra', unit: 'fast-cache-write-input-token', price: 2_500_000 },
        { model: 'gpt-6.2-sol', unit: 'cache-write-input-token', price: 2_500_000 },
        { model: 'gpt-6.2-sol', unit: 'fast-cache-write-input-token', price: 5_000_000 },
      ])
    })
  })

  it('0004_feed_created_by preserves existing feeds and feed_rows written under 0003_add_feeds', async () => {
    const addFeedsIdx = journal.entries.findIndex((e) => e.tag === '0003_add_feeds')
    const createdByIdx = journal.entries.findIndex((e) => e.tag === '0004_feed_created_by')
    expect(addFeedsIdx).toBeGreaterThan(0)
    expect(createdByIdx).toBe(addFeedsIdx + 1)

    const url = await freshDatabase()
    expect(await applyMigrations(url, await firstMigrations(addFeedsIdx + 1))).toBe(addFeedsIdx + 1)
    await withClient(url, async (client) => {
      await writeRows(client)
      await client.query(
        `insert into feeds (id, workspace_id, brand_id, name, variables)
         values ('feed-pre', 'workspace-kept', 'brand-kept', 'Pre-existing', '[{"id":"sku","name":"SKU","type":"text"}]'::jsonb)`,
      )
      await client.query(
        `insert into feed_rows (id, feed_id, position, values)
         values ('row-pre', 'feed-pre', 0, '{"sku":"VASE-01"}'::jsonb)`,
      )
    })

    expect(await applyMigrations(url, await firstMigrations(createdByIdx + 1))).toBe(createdByIdx + 1)
    await withClient(url, async (client) => {
      const res = await client.query(
        `select f.id, f.name, f.created_by, r.values from feeds f join feed_rows r on r.feed_id = f.id where f.id = 'feed-pre'`,
      )
      expect(res.rows).toEqual([{ id: 'feed-pre', name: 'Pre-existing', created_by: null, values: { sku: 'VASE-01' } }])
    })
  })

  it('0012_brand_looks keeps the brand kits and past ads written under 0011_board_chats', async () => {
    const beforeIdx = journal.entries.findIndex((e) => e.tag === '0011_board_chats')
    const looksIdx = journal.entries.findIndex((e) => e.tag === '0012_brand_looks')
    expect(looksIdx).toBe(beforeIdx + 1)

    const url = await freshDatabase()
    expect(await applyMigrations(url, await firstMigrations(beforeIdx + 1))).toBe(beforeIdx + 1)
    const profile = { oneLine: 'Harbour Coffee roasts beans in small batches.' }
    const read = { hook: 'question' }
    await withClient(url, async (client) => {
      await writeRows(client)
      await client.query(
        `insert into brand_kits (brand_id, workspace_id, voice, profile) values ('brand-kept', 'workspace-kept', 'Warm', $1)`,
        [profile],
      )
      await client.query(
        `insert into past_ads (id, workspace_id, brand_id, asset_id, source, source_id, read)
         values ('past-kept', 'workspace-kept', 'brand-kept', 'asset-kept', 'meta', 'ad-1', $1)`,
        [read],
      )
      await client.query(
        `insert into ai_jobs (id, workspace_id, member_id, kind, input) values ('job-kept', 'workspace-kept', 'member-kept', 'brand-scan', '{}')`,
      )
    })

    expect(await applyMigrations(url, await firstMigrations(looksIdx + 1))).toBe(looksIdx + 1)
    await withClient(url, async (client) => {
      const kits = await client.query(
        `select voice, profile, looks, set_aside from brand_kits where brand_id = 'brand-kept'`,
      )
      expect(kits.rows).toEqual([{ voice: 'Warm', profile, looks: null, set_aside: [] }])
      const jobs = await client.query(`select kind, plan from ai_jobs where id = 'job-kept'`)
      expect(jobs.rows).toEqual([{ kind: 'brand-scan', plan: null }])
      const ads = await client.query(
        `select read, screen, full_read, lead_id, look_id, fit, days_running, ad_type, caption, notes
         from past_ads where id = 'past-kept'`,
      )
      expect(ads.rows).toEqual([
        {
          read,
          screen: null,
          full_read: null,
          lead_id: null,
          look_id: null,
          fit: null,
          days_running: null,
          ad_type: null,
          caption: null,
          notes: null,
        },
      ])

      // A repeat names its lead; deleting the lead leaves the repeat, with no lead.
      await client.query(
        `insert into past_ads (id, workspace_id, brand_id, asset_id, source, source_id, lead_id)
         values ('past-repeat', 'workspace-kept', 'brand-kept', 'asset-kept', 'meta', 'ad-2', 'past-kept')`,
      )
      await client.query(`delete from past_ads where id = 'past-kept'`)
      const repeat = await client.query(`select lead_id from past_ads where id = 'past-repeat'`)
      expect(repeat.rows).toEqual([{ lead_id: null }])
    })
  })

  it('0014_wipe_old_kits removes every brand kit and past ad, and keeps a placed past-ad picture drawable', async () => {
    const beforeIdx = journal.entries.findIndex((e) => e.tag === '0013_scan_progress')
    const wipeIdx = journal.entries.findIndex((e) => e.tag === '0014_wipe_old_kits')
    expect(wipeIdx).toBe(beforeIdx + 1)

    const url = await freshDatabase()
    expect(await applyMigrations(url, await firstMigrations(beforeIdx + 1))).toBe(beforeIdx + 1)
    await withClient(url, async (client) => {
      await writeRows(client)
      await client.query(
        `insert into assets (id, workspace_id, brand_id, sha256, content_type, byte_size, width, height, name, tags)
         values ('asset-past', 'workspace-kept', 'brand-kept', $1, 'image/png', 10, 10, 10, 'Ad.png', '{past-ad}'),
                ('asset-logo', 'workspace-kept', 'brand-kept', $2, 'image/png', 10, 10, 10, 'Logo.png', '{}')`,
        ['b'.repeat(64), 'c'.repeat(64)],
      )
      await client.query(
        `insert into brand_kits (brand_id, workspace_id, voice, logo_asset_id, colors)
         values ('brand-kept', 'workspace-kept', 'Warm', 'asset-logo', '[{"token":"primary","name":"Primary","value":"#112233"}]')`,
      )
      await client.query(
        `insert into past_ads (id, workspace_id, brand_id, asset_id, source, source_id)
         values ('past-kept', 'workspace-kept', 'brand-kept', 'asset-past', 'meta', 'ad-1')`,
      )
    })

    expect(await applyMigrations(url, await firstMigrations(wipeIdx + 1))).toBe(wipeIdx + 1)
    await withClient(url, async (client) => {
      expect((await client.query(`select brand_id from brand_kits`)).rows).toEqual([])
      expect((await client.query(`select id from past_ads`)).rows).toEqual([])
      const assets = await client.query(
        `select id, deleted_at is not null as deleted from assets where id like 'asset-%' order by id`,
      )
      expect(assets.rows).toEqual([
        { id: 'asset-kept', deleted: false },
        { id: 'asset-logo', deleted: false },
        { id: 'asset-past', deleted: true },
      ])
    })
    expect(await withClient(url, readRows)).toEqual(expectedRows())
  })

  // From the second migration on: each runs over rows written under the ones before it.
  for (const [index, { tag }] of journal.entries.entries()) {
    if (index === 0) continue
    it(`${tag} keeps the rows written under the migrations before it`, async () => {
      const url = await freshDatabase()
      expect(await applyMigrations(url, await firstMigrations(index))).toBe(index)
      await withClient(url, writeRows)
      expect(await applyMigrations(url, await firstMigrations(index + 1))).toBe(index + 1)
      expect(await withClient(url, readRows)).toEqual(expectedRows())
    })
  }
})
