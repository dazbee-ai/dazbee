// The brand scan's goals run, on a developer's machine against the local database and storage while a local worker
// runs with the sellers' keys: adds each test brand to a workspace of our own, saves one brand scan job for each
// (past the day's limits, which only people's starts keep), waits for the worker to end them, and prints each
// brand's measures and the totals against the spec's goals as JSON. Its scans are real and paid.
// With --measure it saves no scans and measures the test brands the last run added instead; with --only it scans and
// measures only the test brand of that name.
//   node apps/worker/src/scripts/brand-scan-goals.ts [--workspace dev-workspace] [--member dev-user] [--measure] [--only name]
import { setTimeout as sleep } from 'node:timers/promises'
import { parseArgs } from 'node:util'

import { inArray, sql } from 'drizzle-orm'
import { PgBoss } from 'pg-boss'

import { saveJob } from '@dazbee/ai'
import { aiJobs, brands, newId, openDatabase } from '@dazbee/db'

/** How long the script waits for the worker to end every scan. */
const WAIT_MS = 20 * 60_000

/** The test brands: the spike's six, two shops not on Shopify, a service brand that runs no ads, and a site not in English. */
const BRANDS: readonly { name: string; website: string; sellsOnline: boolean }[] = [
  { name: 'The Whole Truth', website: 'https://thewholetruthfoods.com', sellsOnline: true },
  { name: 'Sleepy Owl', website: 'https://sleepyowl.co', sellsOnline: true },
  { name: 'Minimalist', website: 'https://beminimalist.co', sellsOnline: true },
  { name: 'Bombay Shaving Company', website: 'https://bombayshavingcompany.com', sellsOnline: true },
  { name: 'Rocketlane', website: 'https://rocketlane.com', sellsOnline: false },
  { name: 'Optus', website: 'https://www.optus.com.au', sellsOnline: false },
  { name: 'Lenskart', website: 'https://www.lenskart.com', sellsOnline: true },
  { name: 'Nykaa', website: 'https://www.nykaa.com', sellsOnline: true },
  { name: 'Zerodha', website: 'https://zerodha.com', sellsOnline: false },
  { name: 'Decathlon France', website: 'https://www.decathlon.fr', sellsOnline: true },
]

const { values } = parseArgs({
  options: {
    workspace: { type: 'string', default: 'dev-workspace' },
    member: { type: 'string', default: 'dev-user' },
    measure: { type: 'boolean', default: false },
    only: { type: 'string' },
  },
})
const tests = BRANDS.filter((test) => !values.only || test.name === values.only)
if (tests.length === 0) throw new Error(`no test brand is named ${values.only}`)
const databaseUrl = process.env.DATABASE_URL ?? 'postgres://dazbee:dazbee-local@127.0.0.1:55432/dazbee'
const { db, close } = openDatabase(databaseUrl)
const boss = new PgBoss({ connectionString: databaseUrl, max: 2, supervise: false, schedule: false })
await boss.start()

/** The first row of a raw query, typed as `T`. */
async function first<T>(query: ReturnType<typeof sql>): Promise<T | undefined> {
  const { rows } = await db.execute(query)
  return rows[0] as T | undefined
}

const runs: { brand: string; name: string; sellsOnline: boolean; job: string }[] = []
for (const test of values.measure ? [] : tests) {
  const brand = newId()
  await db
    .insert(brands)
    .values({ id: brand, workspaceId: values.workspace, name: `${test.name} (goals)`, website: test.website })
  const saved = await db.transaction((tx) =>
    saveJob(tx, boss, {
      workspace: values.workspace,
      member: values.member,
      queue: 'ai-flow',
      kind: 'brand-scan',
      input: { brandId: brand, name: test.name, website: test.website },
    }),
  )
  if (!saved.ok) throw new Error(`${test.name}: the scan was refused: ${saved.refusal}`)
  runs.push({ brand, name: test.name, sellsOnline: test.sellsOnline, job: saved.job })
  console.error(`saved ${test.name}`)
}

for (const test of values.measure ? tests : []) {
  const last = await first<{ brand: string; job: string }>(sql`
    select b.id as brand, j.id as job from brands b join ai_jobs j on j.kind = 'brand-scan' and j.input ->> 'brandId' = b.id
    where b.workspace_id = ${values.workspace} and b.name = ${`${test.name} (goals)`} order by j.created_at desc limit 1`)
  if (last) runs.push({ ...last, name: test.name, sellsOnline: test.sellsOnline })
}

const ids = runs.map((run) => run.job)
const until = Date.now() + WAIT_MS
for (;;) {
  const jobs = await db.select({ state: aiJobs.state }).from(aiJobs).where(inArray(aiJobs.id, ids))
  const open = jobs.filter((job) => !['done', 'failed', 'cancelled'].includes(job.state)).length
  if (open === 0) break
  if (Date.now() > until) throw new Error(`${open} scans still running after ${WAIT_MS / 60_000} min`)
  console.error(`${open} scans running`)
  await sleep(15_000)
}

const rows = []
for (const run of runs) {
  const job = await first<{
    status: string
    seconds: string | null
  }>(sql`
    select state as status, extract(epoch from (ended_at - created_at)) as seconds from ai_jobs where id = ${run.job}`)
  const cost = await first<{
    cost: string
  }>(sql`
    select coalesce(sum(real_cost), 0) as cost from ai_calls where job_id = ${run.job}`)
  const kit = await first<{
    logo: boolean
    colours: number
    core: boolean
    looks: number
    accounts: unknown
  }>(sql`
    select logo_asset_id is not null as logo, jsonb_array_length(coalesce(colors, '[]'::jsonb)) as colours,
      looks -> 'core' is not null and jsonb_typeof(looks -> 'core') = 'object' as core,
      jsonb_array_length(coalesce(looks -> 'looks', '[]'::jsonb)) as looks, to_jsonb(brand_kits) -> 'accounts' as accounts
    from brand_kits where brand_id = ${run.brand}`)
  const products = await first<{ rows: string }>(sql`
    select count(r.*) as rows from feeds f join feed_rows r on r.feed_id = f.id
    where f.brand_id = ${run.brand} and f.name = 'Products'`)
  const pastAds = await first<{ ads: string }>(sql`
    select count(*) as ads from past_ads where brand_id = ${run.brand}`)
  rows.push({
    brand: run.name,
    status: job?.status,
    seconds: job?.seconds === null || job?.seconds === undefined ? null : Math.round(Number(job.seconds)),
    rupees: Number(cost?.cost ?? 0) / 1e6,
    core: kit?.core ?? false,
    looks: kit?.looks ?? 0,
    logo: kit?.logo ?? false,
    colours: kit?.colours ?? 0,
    accounts: kit?.accounts ?? null,
    pastAds: pastAds?.ads,
    sellsOnline: run.sellsOnline,
    productRows: Number(products?.rows ?? 0),
  })
}

const sellers = rows.filter((row) => row.sellsOnline)
const goals = {
  core: `${rows.filter((row) => row.core && row.looks > 0).length} of ${rows.length} with a brand core and looks`,
  logoAndColours: `${rows.filter((row) => row.logo && row.colours >= 2).length} of ${rows.length} (goal ≥ 8)`,
  products: `${sellers.filter((row) => row.productRows >= 5).length} of ${sellers.length} that sell online (goal ≥ 70%)`,
  quick: `${rows.filter((row) => row.seconds !== null && row.seconds <= 600).length} of ${rows.length} within 10 min`,
  cheap: `max ₹${Math.max(...rows.map((row) => row.rupees)).toFixed(2)}, mean ₹${(rows.reduce((sum, row) => sum + row.rupees, 0) / rows.length).toFixed(2)} (goal ≤ ₹90)`,
  rightPages: 'read the accounts column by hand: every Facebook page must be the brand’s own',
}
console.log(JSON.stringify({ goals, rows }, null, 2))
await boss.stop({ graceful: false })
await close()
