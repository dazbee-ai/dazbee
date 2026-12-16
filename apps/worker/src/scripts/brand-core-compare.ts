// Writes, for each brand of a local brand kit lab data folder, the app's brand core call, worked out through the app's
// rules from the lab's saved site, screens and reads, so it can be set beside the call the lab sent: in each brand's
// `app529` folder, `core.json` with its words, pictures and views, and `logo.png`, the logo the app draws from the
// site's logo link. It makes no model call; it fetches each site's logo.
//
//   node apps/worker/src/scripts/brand-core-compare.ts <lab data folder> [slug ...]
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { parseArgs } from 'node:util'

import { coreCall, type CoreItem, logoPng, presetOf, promptOf, siteLogoFile, siteReadOf } from '@dazbee/ai'
import type { FullRead, PastAdSource } from '@dazbee/schema'

/** One item of the lab's `collected.json`, as the comparison reads it. */
interface LabItem {
  id: string
  source: PastAdSource
  caption?: string
  days_running?: number
}

/** One brand of the lab's brand list. */
interface LabBrand {
  slug: string
  name: string
  url: string
}

const { positionals } = parseArgs({ allowPositionals: true })
const [folder, brandsFile, ...only] = positionals
if (!folder || !brandsFile) throw new Error('usage: brand-core-compare.ts <lab data folder> <brands.json> [slug ...]')
const brands = (await readJson<LabBrand[]>(brandsFile)) ?? []
const slugs =
  only.length > 0
    ? only
    : (await readdir(folder, { withFileTypes: true })).filter((d) => d.isDirectory()).map((d) => d.name)
const preset = presetOf('brand-core', 'terra')
const instructions = preset ? (promptOf('brand-core', preset) ?? '') : ''
for (const slug of slugs) await writeCore(slug)

/** Writes the app's core call and logo of the brand `slug`. */
async function writeCore(slug: string): Promise<void> {
  const brand = brands.find((one) => one.slug === slug)
  const dir = join(folder ?? '', slug)
  const final = join(dir, 'final')
  const lab = await readJson<{ items: LabItem[] }>(join(dir, 'collected.json'))
  const reads = await readJson<Record<string, FullRead>>(join(final, 'reads.json'))
  const screened = await readJson<Record<string, { keep: boolean }>>(join(final, 'screen.json'))
  const siteJson = await readJson<unknown>(join(dir, 'site.json'))
  if (!brand || !lab || !reads || !screened || !siteJson) return
  const site = siteReadOf({ kind: 'text', text: '', json: siteJson })
  if (!site) return
  const items = lab.items.flatMap((item): CoreItem[] => {
    const fullRead = screened[item.id]?.keep ? reads[item.id] : undefined
    return fullRead
      ? [
          {
            source: item.source,
            daysRunning: item.days_running ?? null,
            caption: item.caption ?? '',
            texts: fullRead.texts.map((text) => text.words),
          },
        ]
      : []
  })
  const out = join(dir, 'app529')
  await mkdir(out, { recursive: true })
  const file = await siteLogoFile({ outside: {} }, site)
  const logo = file ? await logoPng(file.bytes) : null
  if (logo) await writeFile(join(out, 'logo.png'), logo)
  const call = coreCall({ name: brand.name, website: brand.url }, site, items, logo ? 'logo.png' : null, instructions)
  if (call.kind !== 'text') return
  const request = { prompt: call.prompt, pictures: call.pictures, views: call.views ?? [] }
  await writeFile(join(out, 'core.json'), JSON.stringify(request, null, 1))
  console.log(slug, items.length, 'items', logo ? 'logo' : 'no logo')
}

/** The JSON file at `path`; null when there is none. */
async function readJson<T>(path: string): Promise<T | null> {
  try {
    return JSON.parse(await readFile(path, 'utf8')) as T
  } catch {
    return null
  }
}
