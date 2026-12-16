// Writes, for each brand of a local brand kit lab data folder, the app's card call of each look the app keeps, worked
// out through the app's rules from the lab's saved reads, screens, families, group and assign answers, so it can be set
// beside the call the lab sent: in each brand's `app519` folder, `card_<k>.json` with its words, labels, pictures (the
// lab's files) and views. It also draws each look's design sheet from the lab's saved card answer
// (`final/calls/card_<k>.json`), as `sheet_<k>.jpg`. It makes no call.
//
//   node apps/worker/src/scripts/brand-cards-compare.ts <lab data folder> [slug ...]
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { parseArgs } from 'node:util'

import {
  CARD_CAROUSELS,
  CARD_PICTURES,
  cardCall,
  type CardDesign,
  cardOf,
  type CollectedItem,
  designLabels,
  DESIGNS_AN_ASSIGN,
  designsOf,
  drawSheet,
  familiesOf,
  groupedOf,
  isCarousel,
  keptLooks,
  MORE_SLIDES,
  MORE_VERSIONS,
  notesOf,
  placedOf,
  presetOf,
  promptOf,
} from '@dazbee/ai'
import type { CallOutput, FullRead, PastAdSource } from '@dazbee/schema'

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

const { positionals } = parseArgs({ allowPositionals: true })
const [folder, ...only] = positionals
if (!folder) throw new Error('usage: brand-cards-compare.ts <lab data folder> [slug ...]')
const slugs =
  only.length > 0
    ? only
    : (await readdir(folder, { withFileTypes: true })).filter((d) => d.isDirectory()).map((d) => d.name)
const preset = presetOf('look-card', 'terra')
const instructions = preset ? (promptOf('look-card', preset) ?? '') : ''
for (const slug of slugs) await writeCards(slug)

/** Writes the app's card calls and sheets of the brand `slug`. */
async function writeCards(slug: string): Promise<void> {
  const dir = join(folder ?? '', slug)
  const final = join(dir, 'final')
  const lab = await readJson<{ brand: { name?: string }; items: LabItem[] }>(join(dir, 'collected.json'))
  const reads = await readJson<Record<string, FullRead>>(join(final, 'reads.json'))
  const screened = await readJson<Record<string, { keep: boolean }>>(join(final, 'screen.json'))
  const families = await readJson<unknown>(join(final, 'families_grid.json'))
  const group = await readJson<unknown>(join(final, 'group.json'))
  if (!lab || !reads || !screened || !group) return
  const ads = lab.items.flatMap((item) => {
    const fullRead = screened[item.id]?.keep ? reads[item.id] : undefined
    const collected = itemOf(dir, item)
    return fullRead
      ? [{ id: item.id, source: item.source, daysRunning: item.days_running ?? null, fullRead, item, collected }]
      : []
  })
  const text = (json: unknown): CallOutput => ({ kind: 'text', text: '', json })
  const designs = designsOf(ads, familiesOf(families ? text(families) : undefined, ads.length))
  const grouped = groupedOf(text(group), designs.length)
  const placed = new Map<number, { look: string; fit: number }>()
  for (let turn = 0; turn * DESIGNS_AN_ASSIGN < designs.length; turn++) {
    const answer = await readJson<unknown>(join(final, 'calls', `assign_${turn}.json`))
    const count = Math.min(DESIGNS_AN_ASSIGN, designs.length - turn * DESIGNS_AN_ASSIGN)
    const names = grouped.map((look) => look.name)
    for (const [n, place] of placedOf(answer ? text(answer) : undefined, count, names)) {
      placed.set(turn * DESIGNS_AN_ASSIGN + n - 1, place)
    }
  }
  const looks = keptLooks(grouped, designs, placed)
  const out = join(dir, 'app519')
  await mkdir(out, { recursive: true })
  const stored = []
  for (const [k, look] of looks.entries()) {
    const carousels = new Set(
      look.members
        .slice(0, CARD_PICTURES)
        .filter((design) => isCarousel(design.lead.collected))
        .slice(0, CARD_CAROUSELS),
    )
    const shown = look.members.map((design): CardDesign => ({
      source: design.lead.source,
      notes: notesOf(design.lead.collected),
      fullRead: design.lead.fullRead,
      versions: 1 + design.repeats.length,
      varies: design.varies,
      picture: design.lead.item.files[0] ?? '',
      others: design.repeats.slice(0, MORE_VERSIONS).map((ad) => ad.item.files[0] ?? ''),
      slides: carousels.has(design) ? design.lead.item.files.slice(1, 1 + MORE_SLIDES) : [],
    }))
    const backdrops = look.backdropStrengths
    const call = cardCall(
      lab.brand.name ?? slug,
      { name: look.grouped.name, whatMakesIt: look.grouped.what_makes_it, backdrops },
      shown,
      instructions,
    )
    if (call.kind !== 'text') continue
    const request = { prompt: call.prompt, labels: call.labels, pictures: call.pictures, views: call.views }
    await writeFile(join(out, `card_${k}.json`), JSON.stringify(request, null, 1))
    const card = cardOf(text(await readJson<unknown>(join(final, 'calls', `card_${k}.json`))))
    const layouts = (card?.kinds ?? []).map(({ name, designs: numbers }) => ({
      name,
      pastAds: numbers.flatMap((n) => look.members[n - 1]?.lead.id ?? []),
    }))
    stored.push({ name: look.grouped.name, layouts })
    console.log(slug, k, look.grouped.name, shown.length, 'designs', call.pictures.length, 'pictures')
  }
  const labels = designLabels(stored)
  const files = new Map(ads.map((ad) => [ad.id, ad.item.files[0] ?? '']))
  for (const [k, look] of stored.entries()) {
    const rows = await Promise.all(
      look.layouts.map(async (layout) => ({
        name: layout.name,
        designs: await Promise.all(
          layout.pastAds.map(async (id) => ({
            label: labels.get(id) ?? '',
            picture: await readFile(join(dir, files.get(id) ?? '')),
          })),
        ),
      })),
    )
    const sheet = await drawSheet(look.name, rows)
    if (sheet) await writeFile(join(out, `sheet_${k}.jpg`), sheet)
  }
}

/** The collected item the app would have collected for the lab's `item`, its pictures at most four. */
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

/** The JSON file at `path`; null when there is none. */
async function readJson<T>(path: string): Promise<T | null> {
  try {
    return JSON.parse(await readFile(path, 'utf8')) as T
  } catch {
    return null
  }
}
