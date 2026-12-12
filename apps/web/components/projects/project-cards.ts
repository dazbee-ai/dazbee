import { shapeOf } from '@dazbee/schema'

/** The kinds of size the project page filters its designs by, in the order its filters show them. */
export const SIZE_KINDS = ['social', 'story', 'ad', 'banner'] as const
export type SizeKind = (typeof SIZE_KINDS)[number]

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

/** A brief's paragraphs, split at blank lines; the brief card shows the first in ink and the rest muted. */
export function briefParagraphs(brief: string): string[] {
  return brief
    .split(/\n\s*\n/)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean)
}
