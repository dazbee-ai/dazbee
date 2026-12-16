// Compares what the brand scan collects for its looks with what the brand kit lab collected, brand by brand and
// source by source: the items the app found that the lab didn't, and the reverse. It reads a local lab data folder,
// one folder a brand holding the lab's `collected.json` (and `meta_raw.json`, the ad library's answer the lab saved).
// With --offline it reads the lab's saved ad library answer through the app's reader, for free; otherwise it asks
// ScrapeCreators again for each brand's page ads, posts and LinkedIn ads, which costs a credit a page, with the key in
// SCRAPECREATORS_API_KEY. Prints a table a row a brand and source, and the credits used.
// With --screen it compares the screen instead: the app's screen calls, made through OpenAI with the key in
// OPENAI_API_KEY on the lab's collected items and pictures, against the lab's screen (`final/screen.json`) and a
// second run of it (`rerun517/screen.json`), and makes the app's full read of the first --reads items it keeps, to set
// beside the lab's (`final/reads.json`). Its answers are kept in each brand's `app517` folder and read from there on
// the next run, so a call is paid once; it stops before the spend passes --cap rupees.
// With --looks it works out each brand's looks through the app's rules from the lab's saved families, group and assign
// answers, and prints each look beside the lab's kit, for free.
// With --families it writes, in each brand's `app518` folder, the app's families call on the items the lab read
// (`final/reads.json`), in the lab's order: its grids as JPEGs and `request.json` with its instructions and words, to
// be sent from the lab. It makes no call.
//   node apps/worker/src/scripts/brand-looks-compare.ts <lab data folder> [slug ...] [--offline]
//   node apps/worker/src/scripts/brand-looks-compare.ts <lab data folder> [slug ...] --screen [--reads 3] [--cap 20]
//   node apps/worker/src/scripts/brand-looks-compare.ts <lab data folder> [slug ...] --families
//   node apps/worker/src/scripts/brand-looks-compare.ts <lab data folder> [slug ...] --looks
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { parseArgs } from 'node:util'

import {
  type CollectedItem,
  collectedLinkedinAds,
  collectedMetaAds,
  collectedPosts,
  DESIGNS_AN_ASSIGN,
  designsOf,
  drawGrids,
  familiesCall,
  familiesOf,
  fullReadCall,
  fullReadsOf,
  groupedOf,
  headlineOf,
  ITEMS_A_READ,
  ITEMS_A_SCREEN,
  keptLooks,
  linkedinAdsCall,
  metaAdsOf,
  openaiSeller,
  pageAdsCall,
  placedOf,
  postsCall,
  presetOf,
  promptOf,
  scrapecreatorsSeller,
  screenCall,
  screensOf,
} from '@dazbee/ai'
import { type CallInput, type CallOutput, type FullRead, MAX_SCREENED, type PastAdSource } from '@dazbee/schema'

/** One item of the lab's `collected.json`, as the comparison reads it. */
interface LabItem {
  id: string
  source: PastAdSource
  caption?: string
  title?: string
  cta?: string
  format?: string
  days_running?: number
  carousel?: number
  paid_partnership?: boolean
  coauthors?: string[]
  files: string[]
}

/** What the lab's `collected.json` holds that the comparison reads. */
interface LabCollected {
  brand: { slug: string; name?: string; ig?: string | null; linkedin?: string | null }
  page_id: string | null
  items: LabItem[]
}

/** What a screen answered of one item, as the lab and the app keep it. */
interface Screened {
  keep: boolean
  kind: string
}

/** One row of the table: a brand's source, how many items each side found, and the ids only one side found. */
interface Row {
  brand: string
  source: string
  app: number
  lab: number
  onlyApp: string[]
  onlyLab: string[]
}

/** What a million gpt-6-luna tokens cost, in US dollars, as OpenAI lists them, and the rupees to a dollar assumed. */
const LUNA_PRICE = { input: 0.1, cached: 0.01, output: 0.5 }
const RUPEES_A_DOLLAR = 88

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    offline: { type: 'boolean', default: false },
    screen: { type: 'boolean', default: false },
    families: { type: 'boolean', default: false },
    looks: { type: 'boolean', default: false },
    reads: { type: 'string', default: '3' },
    cap: { type: 'string', default: '20' },
  },
})
const [folder, ...only] = positionals
if (!folder) throw new Error('usage: brand-looks-compare.ts <lab data folder> [slug ...] [--offline | --screen]')

if (values.families) {
  await writeFamilies(folder, only)
  process.exit(0)
}

if (values.looks) {
  await compareLooks(folder, only)
  process.exit(0)
}

if (values.screen) {
  await compareScreens(folder, only, Number(values.reads), Number(values.cap))
  process.exit(0)
}

const key = process.env.SCRAPECREATORS_API_KEY
if (!values.offline && !key)
  throw new Error('SCRAPECREATORS_API_KEY is not set; run with --offline to read the lab’s saved answers')
const seller = key ? scrapecreatorsSeller(key) : null
let credits = 0

const slugs =
  only.length > 0
    ? only
    : (await readdir(folder, { withFileTypes: true })).filter((d) => d.isDirectory()).map((d) => d.name)
const rows: Row[] = []
for (const slug of slugs) {
  const lab = await readJson<LabCollected>(join(folder, slug, 'collected.json'))
  if (!lab) continue
  const labIds = (source: string) => lab.items.filter((item) => item.source === source).map((item) => item.id)
  const none = () => false

  const meta = values.offline
    ? {
        kind: 'text' as const,
        text: '',
        json: { results: (await readJson<unknown[]>(join(folder, slug, 'meta_raw.json'))) ?? [] },
      }
    : lab.page_id
      ? await scrape('ad-library', pageAdsCall(lab.page_id))
      : undefined
  rows.push(
    rowOf(
      slug,
      'meta',
      collectedMetaAds(metaAdsOf(meta), none).map((ad) => ad.sourceId),
      labIds('meta'),
    ),
  )

  if (!values.offline) {
    const posts = lab.brand.ig ? await scrape('posts', postsCall(lab.brand.ig)) : undefined
    rows.push(
      rowOf(
        slug,
        'instagram',
        collectedPosts(posts, none).map((post) => post.sourceId),
        labIds('instagram'),
      ),
    )
    const linkedin = lab.brand.linkedin
      ? await scrape('linkedin-ads', linkedinAdsCall({ name: lab.brand.linkedin }))
      : undefined
    const isBrand = (advertiser: string) => advertiser.toLowerCase().includes((lab.brand.linkedin ?? '').toLowerCase())
    rows.push(
      rowOf(
        slug,
        'linkedin',
        collectedLinkedinAds(linkedin, isBrand, none).map((ad) => ad.sourceId),
        labIds('linkedin'),
      ),
    )
  }
}

console.log(['brand', 'source', 'app', 'lab', 'only app', 'only lab'].join('\t'))
for (const row of rows) {
  console.log([row.brand, row.source, row.app, row.lab, row.onlyApp.length, row.onlyLab.length].join('\t'))
}
console.log(JSON.stringify({ credits, missing: rows.filter((row) => row.onlyLab.length > 0) }, null, 1))

/**
 * Writes the app's families call on each brand's items the lab read, in the lab's order, into its `app518` folder:
 * the grids, and the call's instructions, words and grid files.
 */
/** One look of the lab's `kit.json`, as the comparison reads it. */
interface LabLook {
  name: string
  designs: number
  creatives: number
  ads: number
  posts: number
  share: number
  ad_share: number
  post_share: number
  where_used: string
  backdrop_strengths: Record<string, number>
  longest_running_ad_days: number
  examples: string[]
}

/** Prints each brand's looks as the app's rules work them out from the lab's saved answers, beside the lab's kit. */
async function compareLooks(folder: string, only: string[]): Promise<void> {
  const slugs =
    only.length > 0
      ? only
      : (await readdir(folder, { withFileTypes: true })).filter((d) => d.isDirectory()).map((d) => d.name)
  for (const slug of slugs) {
    const dir = join(folder, slug, 'final')
    const lab = await readJson<LabCollected>(join(folder, slug, 'collected.json'))
    const reads = await readJson<Record<string, FullRead>>(join(dir, 'reads.json'))
    const screened = await readJson<Record<string, Screened>>(join(dir, 'screen.json'))
    const families = await readJson<unknown>(join(dir, 'families_grid.json'))
    const group = await readJson<unknown>(join(dir, 'group.json'))
    const kit = await readJson<{ styles: LabLook[] }>(join(dir, 'kit.json'))
    if (!lab || !reads || !screened || !group || !kit) continue
    const ads = lab.items.flatMap((item) => {
      const fullRead = screened[item.id]?.keep ? reads[item.id] : undefined
      return fullRead ? [{ id: item.id, source: item.source, daysRunning: item.days_running ?? null, fullRead }] : []
    })
    const text = (json: unknown): CallOutput => ({ kind: 'text', text: '', json })
    const designs = designsOf(ads, familiesOf(families ? text(families) : undefined, ads.length))
    const grouped = groupedOf(text(group), designs.length)
    const placed = new Map<number, { look: string; fit: number }>()
    for (let turn = 0; turn * DESIGNS_AN_ASSIGN < designs.length; turn++) {
      const answer = await readJson<unknown>(join(dir, 'calls', `assign_${turn}.json`))
      const count = Math.min(DESIGNS_AN_ASSIGN, designs.length - turn * DESIGNS_AN_ASSIGN)
      const names = grouped.map((look) => look.name)
      for (const [n, place] of placedOf(answer ? text(answer) : undefined, count, names)) {
        placed.set(turn * DESIGNS_AN_ASSIGN + n - 1, place)
      }
    }
    const looks = keptLooks(grouped, designs, placed)
    console.log(
      `\n${slug}: ${ads.length} read, ${designs.length} designs, ${looks.length} looks (lab ${kit.styles.length})`,
    )
    for (const look of looks) {
      const theirs = kit.styles.find((each) => each.name === look.grouped.name)
      const app = [look.designs, look.pastAdCount, look.ads, look.posts, look.share, look.adShare, look.postShare]
      const labs = theirs
        ? [theirs.designs, theirs.creatives, theirs.ads, theirs.posts, theirs.share, theirs.ad_share, theirs.post_share]
        : []
      const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
      const order = same(
        look.members.map((design) => design.lead.id),
        theirs?.examples ?? [],
      )
      console.log(
        `  ${look.grouped.name}: app ${app.join(' ')} | lab ${labs.join(' ')} |`,
        same(app, labs) ? 'counts same' : 'COUNTS DIFFER',
        look.whereUsed === theirs?.where_used ? '' : `where ${look.whereUsed}/${theirs?.where_used}`,
        same(look.backdropStrengths, theirs?.backdrop_strengths) ? '' : 'BACKDROPS DIFFER',
        look.longestRunningAdDays === theirs?.longest_running_ad_days ? '' : 'DAYS DIFFER',
        order ? 'order same' : 'ORDER DIFFERS',
      )
    }
  }
}

async function writeFamilies(folder: string, only: string[]): Promise<void> {
  const slugs =
    only.length > 0
      ? only
      : (await readdir(folder, { withFileTypes: true })).filter((d) => d.isDirectory()).map((d) => d.name)
  for (const slug of slugs) {
    const dir = join(folder, slug)
    const lab = await readJson<LabCollected>(join(dir, 'collected.json'))
    const reads = await readJson<Record<string, FullRead>>(join(dir, 'final', 'reads.json'))
    const screened = await readJson<Record<string, Screened>>(join(dir, 'final', 'screen.json'))
    if (!lab || !reads || !screened) continue
    const read = lab.items.filter((item) => screened[item.id]?.keep && reads[item.id])
    const out = join(dir, 'app518')
    await mkdir(out, { recursive: true })
    const grids = await drawGrids(await Promise.all(read.map((item) => readFile(join(dir, item.files[0] ?? '')))))
    const files = await Promise.all(
      grids.map(async (grid, i) => {
        const file = join(out, `grid_${i + 1}.jpg`)
        await writeFile(file, grid)
        return file
      }),
    )
    const creatives = read.map((item) => ({
      source: item.source,
      daysRunning: item.days_running ?? null,
      headline: headlineOf(reads[item.id] as FullRead),
    }))
    const preset = presetOf('design-families', 'terra')
    const call = familiesCall(creatives, files, preset ? (promptOf('design-families', preset) ?? '') : '')
    if (call.kind !== 'text') continue
    const request = {
      ids: read.map((item) => item.id),
      instructions: call.instructions,
      prompt: call.prompt,
      grids: files,
    }
    await writeFile(join(out, 'request.json'), JSON.stringify(request, null, 1))
    console.log(slug, read.length, 'items', files.length, 'grids')
  }
}

/** A row comparing the ids the app found with those the lab found. */
function rowOf(brand: string, source: string, app: string[], lab: string[]): Row {
  const appSet = new Set(app)
  const labSet = new Set(lab)
  return {
    brand,
    source,
    app: appSet.size,
    lab: labSet.size,
    onlyApp: [...appSet].filter((id) => !labSet.has(id)),
    onlyLab: [...labSet].filter((id) => !appSet.has(id)),
  }
}

/** The answer of a ScrapeCreators call of `fn`'s default preset; none when it fails. */
async function scrape(fn: 'ad-library' | 'posts' | 'linkedin-ads', input: CallInput): Promise<CallOutput | undefined> {
  const name = fn === 'ad-library' ? 'scrapecreators-pages' : 'scrapecreators'
  const preset = presetOf(fn, name)
  if (!seller || !preset) return undefined
  try {
    const answer = await seller.call({
      call: { job: 'brand-looks-compare', function: fn, preset: name, index: 0 },
      model: preset.model,
      input,
      options: preset.settings,
      signal: AbortSignal.timeout(180_000),
      readPicture: async () => new Uint8Array(),
      references: async () => [],
      keepRequestId: async () => undefined,
    })
    credits += Number(answer.usage['seller-credit'] ?? 0)
    return answer.output.kind === 'text' ? answer.output : undefined
  } catch (error) {
    console.error(JSON.stringify({ msg: 'scrape failed', fn, error: String(error) }))
    return undefined
  }
}

/** The JSON file at `path`; null when there is none. */
async function readJson<T>(path: string): Promise<T | null> {
  try {
    return JSON.parse(await readFile(path, 'utf8')) as T
  } catch {
    return null
  }
}

/**
 * Screens each brand's lab items with the app's screen calls, compares what they keep with the lab's two runs, reads
 * the first `reads` items the app keeps in full, and prints a row a brand and the rupees spent.
 */
async function compareScreens(folder: string, only: string[], reads: number, cap: number): Promise<void> {
  const key = process.env.OPENAI_API_KEY
  if (!key) throw new Error('OPENAI_API_KEY is not set')
  const openai = openaiSeller(key)
  let rupees = 0
  /** Makes one text call of `fn`'s luna preset through OpenAI; its output, with its spend added. */
  const ask = async (fn: 'screen' | 'full-read', input: CallInput): Promise<CallOutput> => {
    if (rupees >= cap) throw new Error(`the spend reached the cap of ₹${cap}`)
    const preset = presetOf(fn, 'luna')
    if (!preset) throw new Error(`no luna preset of ${fn}`)
    const answer = await openai.call({
      call: { job: 'brand-looks-compare', function: fn, preset: 'luna', index: 0 },
      model: preset.model,
      input,
      options: preset.settings,
      signal: AbortSignal.timeout(300_000),
      readPicture: async (path) => new Uint8Array(await readFile(path)),
      references: async () => [],
      keepRequestId: async () => undefined,
    })
    const used = (unit: string) =>
      Object.entries(answer.usage)
        .filter(([name]) => name.startsWith(unit))
        .reduce((sum, [, n]) => sum + Number(n), 0)
    const dollars =
      (used('input-token') * LUNA_PRICE.input +
        used('cached-input-token') * LUNA_PRICE.cached +
        used('output-token') * LUNA_PRICE.output) /
      1_000_000
    rupees += dollars * RUPEES_A_DOLLAR
    if (answer.output.kind !== 'text') throw new Error(`${fn} answered with no text`)
    return answer.output
  }
  const promptFor = (fn: 'screen' | 'full-read') => {
    const preset = presetOf(fn, 'luna')
    return preset ? (promptOf(fn, preset) ?? '') : ''
  }

  const slugs =
    only.length > 0
      ? only
      : (await readdir(folder, { withFileTypes: true })).filter((d) => d.isDirectory()).map((d) => d.name)
  console.log(['brand', 'items', 'app kept', 'lab kept', 'app=lab', 'app=rerun', 'lab=rerun'].join('\t'))
  for (const slug of slugs) {
    const lab = await readJson<LabCollected>(join(folder, slug, 'collected.json'))
    const labScreen = await readJson<Record<string, Screened>>(join(folder, slug, 'final', 'screen.json'))
    if (!lab || !labScreen) continue
    const rerun = (await readJson<Record<string, Screened>>(join(folder, slug, 'rerun517', 'screen.json'))) ?? {}
    const name = lab.brand.name ?? slug
    const items = (['meta', 'linkedin', 'instagram'] as const)
      .flatMap((source) => lab.items.filter((item) => item.source === source))
      .slice(0, MAX_SCREENED)
      .map((item) => itemOf(join(folder, slug), item))
    const out = join(folder, slug, 'app517')
    await mkdir(out, { recursive: true })

    const saved = await readJson<Record<string, Screened>>(join(out, 'screen.json'))
    const app: Record<string, Screened> = saved ?? {}
    if (!saved) {
      for (let from = 0; from < items.length; from += ITEMS_A_SCREEN) {
        const batch = items.slice(from, from + ITEMS_A_SCREEN)
        const pictures = batch.map((item) => item.pictures[0] ?? '')
        const output = await ask('screen', screenCall(name, batch, pictures, promptFor('screen')))
        for (const [item, screen] of screensOf(output, batch)) app[item.sourceId] = screen
      }
      await writeFile(join(out, 'screen.json'), JSON.stringify(app, null, 1))
    }

    const kept = (screens: Record<string, Screened>) => items.filter((item) => screens[item.sourceId]?.keep).length
    console.log(
      [
        slug,
        items.length,
        kept(app),
        kept(labScreen),
        agreement(items, app, labScreen),
        agreement(items, app, rerun),
        agreement(items, labScreen, rerun),
      ].join('\t'),
    )
    const differ = items
      .filter((item) => app[item.sourceId] && labScreen[item.sourceId])
      .filter((item) => app[item.sourceId]?.keep !== labScreen[item.sourceId]?.keep)
      .map((item) => ({
        id: item.sourceId,
        source: item.source,
        app: app[item.sourceId]?.kind,
        lab: labScreen[item.sourceId]?.kind,
        keptBy: app[item.sourceId]?.keep ? 'app' : 'lab',
      }))
    await writeFile(join(out, 'differ.json'), JSON.stringify(differ, null, 1))

    if (reads > 0 && !(await readJson(join(out, 'reads.json')))) {
      const toRead = items.filter((item) => app[item.sourceId]?.keep).slice(0, reads)
      const appReads: Record<string, unknown> = {}
      for (let from = 0; from < toRead.length; from += ITEMS_A_READ) {
        const batch = toRead.slice(from, from + ITEMS_A_READ)
        const pictures = batch.map((item) => item.pictures)
        const output = await ask('full-read', fullReadCall(name, batch, pictures, promptFor('full-read')))
        for (const [item, read] of fullReadsOf(output, batch)) appReads[item.sourceId] = read
      }
      await writeFile(join(out, 'reads.json'), JSON.stringify(appReads, null, 1))
    }
  }
  console.log(`spent about ₹${rupees.toFixed(2)}`)
}

/** How often two screens of `items` keep or set aside alike, of the items both answered. */
function agreement(items: readonly CollectedItem[], a: Record<string, Screened>, b: Record<string, Screened>): string {
  const both = items.filter((item) => a[item.sourceId] && b[item.sourceId])
  const same = both.filter((item) => a[item.sourceId]?.keep === b[item.sourceId]?.keep)
  return both.length === 0 ? '-' : `${Math.round((100 * same.length) / both.length)}% of ${both.length}`
}

/** A lab item as the app collects it, its pictures the lab's files under `dir`. */
function itemOf(dir: string, item: LabItem): CollectedItem {
  const carousel = (item.carousel ?? 0) > 1 && item.files.length > 1
  const notes = [
    ...(item.paid_partnership ? ['paid partnership'] : []),
    ...(item.coauthors?.length ? [`co-authors: ${item.coauthors.join(', ')}`] : []),
    ...(item.title ? [`ad title: ${item.title}`] : []),
    ...(item.cta ? [`button: ${item.cta}`] : []),
  ]
  return {
    source: item.source,
    sourceId: item.id,
    picture: '',
    link: null,
    startedAt: null,
    words: item.caption ?? '',
    pictures: item.files.slice(0, 4).map((file) => join(dir, file)),
    slides: item.carousel ?? 0,
    daysRunning: item.days_running ?? null,
    adType: item.format ?? (carousel ? 'CAROUSEL' : 'IMAGE'),
    caption: item.caption ?? '',
    notes: notes.join('\n'),
  }
}
