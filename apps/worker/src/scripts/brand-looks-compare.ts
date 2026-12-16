// Compares what the brand scan collects for its looks with what the brand kit lab collected, brand by brand and
// source by source: the items the app found that the lab didn't, and the reverse. It reads a local lab data folder,
// one folder a brand holding the lab's `collected.json` (and `meta_raw.json`, the ad library's answer the lab saved).
// With --offline it reads the lab's saved ad library answer through the app's reader, for free; otherwise it asks
// ScrapeCreators again for each brand's page ads, posts and LinkedIn ads, which costs a credit a page, with the key in
// SCRAPECREATORS_API_KEY. Prints a table a row a brand and source, and the credits used.
//   node apps/worker/src/scripts/brand-looks-compare.ts <lab data folder> [slug ...] [--offline]
import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { parseArgs } from 'node:util'

import {
  collectedLinkedinAds,
  collectedMetaAds,
  collectedPosts,
  linkedinAdsCall,
  metaAdsOf,
  pageAdsCall,
  postsCall,
  presetOf,
  scrapecreatorsSeller,
} from '@dazbee/ai'
import type { CallInput, CallOutput } from '@dazbee/schema'

/** What the lab's `collected.json` holds that the comparison reads. */
interface LabCollected {
  brand: { slug: string; ig?: string | null; linkedin?: string | null }
  page_id: string | null
  items: { id: string; source: 'instagram' | 'meta' | 'linkedin' }[]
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

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { offline: { type: 'boolean', default: false } },
})
const [folder, ...only] = positionals
if (!folder) throw new Error('usage: brand-looks-compare.ts <lab data folder> [slug ...] [--offline]')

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
