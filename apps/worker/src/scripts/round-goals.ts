// The round's goals run, on a developer's machine against the local API, database and storage while a local worker
// runs with the sellers' keys: for each brief, on the latest "<name> (goals)" brand the brand scan's goals run added,
// makes a Board, starts a round on it through the API, waits for the worker to end it, and prints each round's
// measures as JSON: its state, the seconds from its start to its first draft call and to its end, what it cost, the
// two planners' answers and where each draft is stored. Its drafts are real and paid.
//   node apps/worker/src/scripts/round-goals.ts --briefs <file> [--api http://localhost:8826] [--workspace dev-workspace]
// The briefs file is a JSON list of { brand, words, width, height, product?, brandId? }, where `product` is a part of the
// link of the brand's Products feed row whose photo the round shows, and `brandId` names another goals brand of that name
// than the latest.
import { readFile } from 'node:fs/promises'
import { setTimeout as sleep } from 'node:timers/promises'
import { parseArgs } from 'node:util'

import { sql } from 'drizzle-orm'

import { newId, openDatabase } from '@dazbee/db'

/** How long the script waits for the worker to end one round. */
const WAIT_MS = 20 * 60_000

/** The call indexes of a round's four drafts, then of the two planners' answers. */
const DRAFT_CALLS = [1, 2, 3, 4]
const PLANNER_CALLS = { strictIdea: 6, strictPictures: [7, 8, 13], freeIdea: 9, freePictures: [10, 11, 14, 15] }

interface Brief {
  brand: string
  words: string
  width: number
  height: number
  product?: string
  brandId?: string
}

const { values } = parseArgs({
  options: {
    briefs: { type: 'string' },
    api: { type: 'string', default: 'http://localhost:8826' },
    workspace: { type: 'string', default: 'dev-workspace' },
  },
})
if (!values.briefs) throw new Error('--briefs <file> is required')
const briefs = JSON.parse(await readFile(values.briefs, 'utf8')) as Brief[]
const databaseUrl = process.env.DATABASE_URL ?? 'postgres://dazbee:dazbee-local@127.0.0.1:55432/dazbee'
const { db, close } = openDatabase(databaseUrl)
const workspacePath = `${values.api}/workspaces/${values.workspace}`

/** The first row of a raw query, typed as `T`. */
async function first<T>(query: ReturnType<typeof sql>): Promise<T | undefined> {
  const { rows } = await db.execute(query)
  return rows[0] as T | undefined
}

/** The JSON answer of a request to the local API, thrown on an error answer. */
async function api(path: string, body: unknown): Promise<Record<string, unknown>> {
  const response = await fetch(`${workspacePath}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
  const answer = (await response.json().catch(() => ({}))) as Record<string, unknown>
  if (!response.ok) throw new Error(`${path}: ${response.status} ${JSON.stringify(answer)}`)
  return answer
}

const rounds = []
for (const brief of briefs) {
  const brand = await first<{ id: string }>(sql`
    select id from brands where workspace_id = ${values.workspace} and name = ${`${brief.brand} (goals)`}
      and (${brief.brandId ?? null}::text is null or id = ${brief.brandId ?? null})
    order by created_at desc limit 1`)
  if (!brand) throw new Error(`no goals brand ${brief.brand}: run brand-scan-goals.ts first`)
  const product = brief.product
    ? await first<{ feedId: string; rowId: string }>(sql`
        select f.id as "feedId", r.id as "rowId" from feeds f join feed_rows r on r.feed_id = f.id
        where f.brand_id = ${brand.id} and f.name = 'Products' and r.values ->> 'link' like ${`%${brief.product}%`}
        order by r.position limit 1`)
    : undefined
  if (brief.product && !product) throw new Error(`${brief.brand}: no product row links to ${brief.product}`)
  const board = await api(`/brands/${brand.id}/boards`, { name: `Goals: ${brief.width}x${brief.height}` })
  const started = await api(`/brands/${brand.id}/boards/${String(board.id)}/ai/jobs`, {
    kind: 'round',
    sectionId: newId(),
    takeIds: [newId(), newId(), newId(), newId()],
    words: brief.words,
    pictures: [],
    size: { width: brief.width, height: brief.height },
    ...(product ? { product } : {}),
  })
  const job = String(started.job)
  console.error(`started ${brief.brand} ${brief.width}x${brief.height}: ${job}`)

  const until = Date.now() + WAIT_MS
  let ended: { state: string; outputs: Record<string, unknown> } | undefined
  for (;;) {
    ended = await first<{ state: string; outputs: Record<string, unknown> }>(sql`
      select state, call_outputs as outputs from ai_jobs where id = ${job}`)
    if (ended && !['waiting', 'running'].includes(ended.state)) break
    if (Date.now() > until) throw new Error(`${brief.brand}: the round still runs after ${WAIT_MS / 60_000} min`)
    await sleep(10_000)
  }
  const times = await first<{ planning: string | null; seconds: string | null; cost: string }>(sql`
    select
      extract(epoch from ((select min(started_at) from ai_calls where job_id = j.id and function = 'draft') - j.created_at))
        as planning,
      extract(epoch from (j.ended_at - j.created_at)) as seconds,
      (select coalesce(sum(real_cost), 0) from ai_calls where job_id = j.id) as cost
    from ai_jobs j where j.id = ${job}`)
  const outputs = ended?.outputs ?? {}
  const answer = (index: number) => (outputs[String(index)] as { json?: unknown } | undefined)?.json ?? null
  rounds.push({
    brand: brief.brand,
    size: `${brief.width}x${brief.height}`,
    job,
    state: ended?.state,
    planningSeconds: times?.planning === null ? null : Math.round(Number(times?.planning)),
    seconds: times?.seconds === null ? null : Math.round(Number(times?.seconds)),
    rupees: Number(times?.cost ?? 0) / 1e6,
    planners: {
      strictIdea: answer(PLANNER_CALLS.strictIdea),
      strictPictures: PLANNER_CALLS.strictPictures.map(answer),
      freeIdea: answer(PLANNER_CALLS.freeIdea),
      freePictures: PLANNER_CALLS.freePictures.map(answer),
    },
    drafts: DRAFT_CALLS.map(
      (index) => (outputs[String(index)] as { pictures?: { key: string }[] } | undefined)?.pictures?.[0]?.key ?? null,
    ),
  })
}
console.log(JSON.stringify(rounds, null, 2))
await close()
