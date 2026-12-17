// A brand scan's progress, as the kit page plays it: changed at each of the scan's steps and written to the scan's job
// after any write before it, so the last written is always the latest. A write that fails is logged and left out: the
// scan goes on without it.
import { eq } from 'drizzle-orm'

import { aiJobs } from '@dazbee/db'
import type { BrandScanStep, PastAdSource, StoredScanProgress } from '@dazbee/schema'

import type { FeatureRun } from './types.ts'

/** A scan's progress as it goes, and its writes to the scan's job, one after another. */
export interface ProgressReport {
  progress: StoredScanProgress
  written: Promise<void>
}

/** An item the scan collected, with where its picture is stored and its past ad when one was kept before. */
export interface CollectedTile {
  source: PastAdSource
  sourceId: string
  pictureKey: string
  pastAdId: string | null
}

/** A scan's progress before its site is read. */
export function newProgress(): ProgressReport {
  return {
    progress: { step: 'site', colours: [], logo: null, looks: [], tiles: [], pictures: [] },
    written: Promise.resolve(),
  }
}

/** Changes `report`'s progress with `change`, then writes it to the scan's job after any write before it. */
export function reportProgress(
  on: FeatureRun,
  report: ProgressReport,
  change: (progress: StoredScanProgress) => void,
): Promise<void> {
  change(report.progress)
  const progress = structuredClone(report.progress)
  report.written = report.written.then(async () => {
    try {
      await on.db.update(aiJobs).set({ progress }).where(eq(aiJobs.id, on.job))
    } catch (error) {
      console.error(JSON.stringify({ msg: 'brand scan progress left out', job: on.job, error: String(error) }))
    }
  })
  return report.written
}

/** The progress at `step`. */
export const atStep =
  (step: BrandScanStep) =>
  (progress: StoredScanProgress): void => {
    progress.step = step
  }

/** The site read: its colours, its logo stored at `logoKey`, and the scan collecting. */
export const siteRead =
  (colours: readonly string[], logoKey: string | null) =>
  (progress: StoredScanProgress): void => {
    progress.step = 'collecting'
    progress.colours = [...colours]
    progress.logo = logoKey ? pictureOf(progress, logoKey) : null
  }

/** The items collected, in the order the scan screens them, and the scan screening them. */
export const collected =
  (items: readonly CollectedTile[]) =>
  (progress: StoredScanProgress): void => {
    progress.step = 'screening'
    progress.tiles = items.map((item) => ({
      key: tileKey(item),
      source: item.source,
      picture: pictureOf(progress, item.pictureKey),
      pastAdId: item.pastAdId,
      setAside: false,
      lead: null,
      look: null,
    }))
  }

/** What a screen call answered: the items it kept, each with its past ad, and those it set aside. */
export const screened =
  (
    kept: readonly { source: PastAdSource; sourceId: string; pastAdId: string }[],
    setAside: readonly { source: PastAdSource; sourceId: string }[],
  ) =>
  (progress: StoredScanProgress): void => {
    const keptIds = new Map(kept.map((ad) => [tileKey(ad), ad.pastAdId]))
    const aside = new Set(setAside.map(tileKey))
    for (const tile of progress.tiles) {
      const pastAdId = keptIds.get(tile.key)
      if (pastAdId) tile.pastAdId = pastAdId
      if (aside.has(tile.key)) tile.setAside = true
    }
  }

/** The designs found: each repeat's tile folded onto its lead's, and the scan grouping them into looks. */
export const folded =
  (versions: readonly { lead: { pastAdId: string }; repeats: readonly { pastAdId: string }[] }[]) =>
  (progress: StoredScanProgress): void => {
    progress.step = 'folding'
    const leadOf = new Map(
      versions.flatMap((design) => design.repeats.map((ad) => [ad.pastAdId, design.lead.pastAdId])),
    )
    for (const tile of progress.tiles) tile.lead = tile.pastAdId ? (leadOf.get(tile.pastAdId) ?? null) : null
  }

/** The looks kept, by name, each with the past ads of its designs' leads: each design's tiles placed in its look. */
export const grouped =
  (looks: readonly { name: string; leads: readonly string[] }[]) =>
  (progress: StoredScanProgress): void => {
    progress.step = 'grouping'
    progress.looks = looks.map((look) => look.name)
    const lookOf = new Map(looks.flatMap((look, place) => look.leads.map((lead) => [lead, place])))
    for (const tile of progress.tiles) {
      const design = tile.lead ?? tile.pastAdId
      tile.look = design ? (lookOf.get(design) ?? null) : null
    }
  }

/** The key of an item as a tile names it: where it came from and its id there. */
function tileKey(item: { source: PastAdSource; sourceId: string }): string {
  return `${item.source}:${item.sourceId}`
}

/** The place of the picture stored at `key` in the progress's pictures, added when it isn't there. */
function pictureOf(progress: StoredScanProgress, key: string): number {
  const at = progress.pictures.indexOf(key)
  if (at >= 0) return at
  progress.pictures.push(key)
  return progress.pictures.length - 1
}
