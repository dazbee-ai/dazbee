// A page's sections and connectors (ADR-0024): the two records, and where they are on a design. A
// section is a title and an order, drawn around the frames that name it; a connector joins two of
// a page's frames or sections. Their references are loose: readers take a missing one as absent.
import { z } from 'zod'

import { MAX_SECTION_TITLE } from './board.ts'
import { byCodeUnits, FractionalIndex, Id, PageId } from './primitives.ts'

export const SectionId = Id
export type SectionId = z.infer<typeof SectionId>
export const ConnectorId = Id
export type ConnectorId = z.infer<typeof ConnectorId>

/** A titled group of a page's frames: each frame in it names it (`sectionId`). Its outline fits around them. */
export const Section = z.object({
  pageId: PageId,
  /** Stored as written, so it is checked, not trimmed: commands trim what they take. */
  title: z
    .string()
    .min(1)
    .max(MAX_SECTION_TITLE)
    .refine((title) => title === title.trim(), 'a section title has no space at either end'),
  /** Orders the page's sections: a later one is drawn on top. */
  order: FractionalIndex,
})
export type Section = z.infer<typeof Section>

/** A curve from one of a page's frames or sections to another: `from` and `to` are each a frame's or a section's id. */
export const Connector = z.object({
  pageId: PageId,
  from: Id,
  to: Id,
  /** Orders the page's connectors. */
  order: FractionalIndex,
})
export type Connector = z.infer<typeof Connector>

/** A box on a page, in design pixels. */
export interface PageBox {
  x: number
  y: number
  width: number
  height: number
}

/** What the helpers read of a frame. */
type FrameLike = Readonly<PageBox> & {
  readonly pageId: string
  readonly order: string
  readonly sectionId?: string | undefined
}
type SectionLike = { readonly pageId: string; readonly order: string }
type ConnectorLike = { readonly pageId: string; readonly order: string; readonly from: string; readonly to: string }

type WithSections<F, S> = {
  readonly frames: Readonly<Record<string, F>>
  readonly sections: Readonly<Record<string, S>>
}

/** A page's sections that some frame of the page names, by order, ties broken by id: those drawn. */
export function sectionsOf<F extends FrameLike, S extends SectionLike>(
  design: WithSections<F, S>,
  pageId: string,
): [string, S][] {
  const named = new Set<string>()
  for (const frame of Object.values(design.frames)) {
    if (frame.pageId === pageId && frame.sectionId !== undefined) named.add(frame.sectionId)
  }
  if (named.size === 0) return []
  const out: [string, S][] = []
  for (const [id, section] of Object.entries(design.sections)) {
    if (section.pageId === pageId && named.has(id)) out.push([id, section])
  }
  return out.sort(byOrder)
}

/** The frames in section `sectionId`: those of its page that name it, by order; none for a missing section. */
export function framesInSection<F extends FrameLike, S extends SectionLike>(
  design: WithSections<F, S>,
  sectionId: string,
): [string, F][] {
  const section = own(design.sections, sectionId)
  if (!section) return []
  const out: [string, F][] = []
  for (const [id, frame] of Object.entries(design.frames)) {
    if (frame.sectionId === sectionId && frame.pageId === section.pageId) out.push([id, frame])
  }
  return out.sort(byOrder)
}

/** The section frame `frameId` is in: undefined when it names none, or one that is missing or on another page. */
export function sectionOf<F extends FrameLike, S extends SectionLike>(
  design: WithSections<F, S>,
  frameId: string,
): string | undefined {
  const frame = own(design.frames, frameId)
  const sectionId = frame?.sectionId
  if (sectionId === undefined) return undefined
  return own(design.sections, sectionId)?.pageId === frame?.pageId ? sectionId : undefined
}

/**
 * A page's connectors with both ends drawn on it, by order, ties broken by id: each end a frame of
 * the page or a section some frame of the page names.
 */
export function connectorsOf<F extends FrameLike, S extends SectionLike, C extends ConnectorLike>(
  design: WithSections<F, S> & { readonly connectors: Readonly<Record<string, C>> },
  pageId: string,
): [string, C][] {
  const out: [string, C][] = []
  const ends = new Set<string>()
  const namedSections = new Set<string>()
  for (const [id, frame] of Object.entries(design.frames)) {
    if (frame.pageId !== pageId) continue
    ends.add(id)
    if (frame.sectionId !== undefined) namedSections.add(frame.sectionId)
  }
  for (const id of namedSections) {
    if (own(design.sections, id)?.pageId === pageId) ends.add(id)
  }
  for (const [id, connector] of Object.entries(design.connectors)) {
    if (connector.pageId === pageId && ends.has(connector.from) && ends.has(connector.to)) out.push([id, connector])
  }
  return out.sort(byOrder)
}

/** Every connector with an end at `id`, a frame's or a section's, drawn or not, by order. */
export function connectorsTouching<C extends ConnectorLike>(
  design: { readonly connectors: Readonly<Record<string, C>> },
  id: string,
): [string, C][] {
  const out: [string, C][] = []
  for (const [cid, connector] of Object.entries(design.connectors)) {
    if (connector.from === id || connector.to === id) out.push([cid, connector])
  }
  return out.sort(byOrder)
}

/** The union of the boxes of the frames in section `sectionId`, on its page; undefined when it has none. */
export function sectionBox<F extends FrameLike, S extends SectionLike>(
  design: WithSections<F, S>,
  sectionId: string,
): PageBox | undefined {
  const section = own(design.sections, sectionId)
  if (!section) return undefined
  let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity]
  for (const frame of Object.values(design.frames)) {
    if (frame.sectionId !== sectionId || frame.pageId !== section.pageId) continue
    left = Math.min(left, frame.x)
    top = Math.min(top, frame.y)
    right = Math.max(right, frame.x + frame.width)
    bottom = Math.max(bottom, frame.y + frame.height)
  }
  return left === Infinity ? undefined : { x: left, y: top, width: right - left, height: bottom - top }
}

/** A page's drawn sections by the top of their box, then its left, then their order: as the Pages card and Export list them. */
export function sectionsByPlace<F extends FrameLike, S extends SectionLike>(
  design: WithSections<F, S>,
  pageId: string,
): [string, S][] {
  const edges = new Map<string, { left: number; top: number }>()
  for (const frame of Object.values(design.frames)) {
    if (frame.pageId !== pageId || frame.sectionId === undefined) continue
    const edge = edges.get(frame.sectionId)
    if (!edge) edges.set(frame.sectionId, { left: frame.x, top: frame.y })
    else {
      if (frame.x < edge.left) edge.left = frame.x
      if (frame.y < edge.top) edge.top = frame.y
    }
  }
  if (edges.size === 0) return []
  const placed: { entry: [string, S]; top: number; left: number }[] = []
  for (const [id, section] of Object.entries(design.sections)) {
    if (section.pageId !== pageId) continue
    const edge = edges.get(id)
    if (edge) placed.push({ entry: [id, section], top: edge.top, left: edge.left })
  }
  placed.sort((a, b) => a.top - b.top || a.left - b.left || byOrder(a.entry, b.entry))
  return placed.map(({ entry }) => entry)
}

/** Order comparator matching `inOrder`: by fractional index, ties broken by id. */
function byOrder<T extends { readonly order: string }>([a, x]: [string, T], [b, y]: [string, T]): number {
  return byCodeUnits(x.order, y.order) || byCodeUnits(a, b)
}

/** A record's own value at `id`: never one an object inherits, such as `constructor`. */
function own<T>(records: Readonly<Record<string, T>>, id: string): T | undefined {
  return Object.hasOwn(records, id) ? records[id] : undefined
}
