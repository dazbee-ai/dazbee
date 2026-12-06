// What the Projects page and the project page show of their designs and drafts: each project's
// latest designs for its card, the drafts shelf in the order they changed, the kind of size a design
// is (Social, Story, Ad, Banner), and a brief's paragraphs.
import { shapeOf } from '@dazbee/schema'

/** The kinds of size the project page filters its designs by, in the order its filters show them. */
export const SIZE_KINDS = ['social', 'story', 'ad', 'banner'] as const
export type SizeKind = (typeof SIZE_KINDS)[number]

/** How many designs a project card shows. */
export const CARD_DESIGNS = 4

/** The kind of size a frame `width` by `height` is: portrait is Social, tall is Story, square is Ad, wide is Banner. */
export function sizeKindOf(width: number, height: number): SizeKind {
  const shape = shapeOf(width, height)
  if (shape === 'portrait') return 'social'
  if (shape === 'tall') return 'story'
  if (shape === 'square') return 'ad'
  return 'banner'
}

/** The kinds of size among `covers`, in SIZE_KINDS' order, so the filters offer only kinds the project holds. */
export function kindsIn(covers: readonly ({ width: number; height: number } | null)[]): SizeKind[] {
  const found = new Set(covers.flatMap((cover) => (cover ? [sizeKindOf(cover.width, cover.height)] : [])))
  return SIZE_KINDS.filter((kind) => found.has(kind))
}

/** Each project's latest-changed designs, at most CARD_DESIGNS of them, by project id; drafts are left out. */
export function latestDesignsByProject<D extends { projectId?: string | null | undefined; updatedAt: string }>(
  designs: readonly D[],
): Map<string, D[]> {
  const byProject = new Map<string, D[]>()
  for (const design of [...designs].sort(byLatest)) {
    if (!design.projectId) continue
    const shown = byProject.get(design.projectId) ?? []
    if (shown.length < CARD_DESIGNS) byProject.set(design.projectId, [...shown, design])
  }
  return byProject
}

/** Draft designs and draft boards as one shelf, the latest changed first. */
export function draftShelf<D extends { updatedAt: string }, B extends { updatedAt: string }>(
  designs: readonly D[],
  boards: readonly B[],
): ({ kind: 'design'; item: D } | { kind: 'board'; item: B })[] {
  return [
    ...designs.map((item) => ({ kind: 'design' as const, item })),
    ...boards.map((item) => ({ kind: 'board' as const, item })),
  ].sort((a, b) => byLatest(a.item, b.item))
}

/** A brief's paragraphs, split at blank lines; the brief card shows the first in ink and the rest muted. */
export function briefParagraphs(brief: string): string[] {
  return brief
    .split(/\n\s*\n/)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean)
}

function byLatest(a: { updatedAt: string }, b: { updatedAt: string }): number {
  return Date.parse(b.updatedAt) - Date.parse(a.updatedAt)
}
