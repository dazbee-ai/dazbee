import { byCodeUnits, type Design, type Layer } from '@dazbee/schema'

import { boundsOf, type Box } from './geometry.ts'

/** The ids of the layers directly under a frame or layer, back to front. */
export type ChildIndex = (parentId: string) => readonly string[]

/** Shared empty list so leaf child-id lookups allocate nothing. */
const NO_CHILDREN: readonly string[] = Object.freeze([])

/** Child indexes by a design's `nodes` object. A design's layers are never changed in place, so an index stays right. */
const indexes = new WeakMap<object, ChildIndex>()

/** Ties in index break by id, the same on every device. */
export const siblingOrder = (nodes: Readonly<Record<string, Layer>> | ReadonlyMap<string, Layer>) => {
  const get = (id: string) => (nodes instanceof Map ? nodes.get(id) : (nodes as Record<string, Layer>)[id])
  return (a: string, b: string) => byCodeUnits(get(a)?.index ?? '', get(b)?.index ?? '') || byCodeUnits(a, b)
}

/** Every parent's children, sorted, from a set of layers. */
export function buildChildIndex(nodes: ReadonlyMap<string, Layer>): Map<string, string[]> {
  const index = new Map<string, string[]>()
  for (const [id, node] of nodes) {
    const list = index.get(node.parentId)
    if (list) list.push(id)
    else index.set(node.parentId, [id])
  }
  const order = siblingOrder(nodes)
  for (const list of index.values()) list.sort(order)
  return index
}

/** Lets a design that keeps its own index (the live design view) hand it out instead of having one built. */
export function registerChildIndex(nodes: object, index: ChildIndex) {
  indexes.set(nodes, index)
}

/** The ids of the layers directly under a frame or layer, back to front. Ties in index break by id, the same on every device. */
export function childIdsOf(design: Design, parentId: string): readonly string[] {
  let index = indexes.get(design.nodes)
  if (!index) {
    const built = buildChildIndex(new Map(Object.entries(design.nodes)))
    index = (id) => built.get(id) ?? NO_CHILDREN
    indexes.set(design.nodes, index)
  }
  return index(parentId)
}

/** The layers directly under a frame or layer, back to front. Ties in index break by id, the same on every device. */
export function childrenOf(design: Design, parentId: string): [string, Layer][] {
  const ids = childIdsOf(design, parentId)
  const out: [string, Layer][] = new Array(ids.length)
  for (let i = 0; i < ids.length; i++) {
    const id = ids[i] as string
    out[i] = [id, design.nodes[id] as Layer]
  }
  return out
}

/** The layers directly under a frame or layer as the layers panel lists them, topmost first, which Tab steps through. */
export function rowsOf(design: Design, parentId: string): [string, Layer][] {
  return childrenOf(design, parentId).reverse()
}

/** Every layer under a frame or layer, parents before children. */
export function descendants(design: Design, parentId: string): string[] {
  const out: string[] = []
  const visit = (id: string) => {
    const kids = childIdsOf(design, id)
    for (let i = 0; i < kids.length; i++) {
      const kid = kids[i] as string
      out.push(kid)
      visit(kid)
    }
  }
  visit(parentId)
  return out
}

/** The layers a layer sits in, its own parent first, up to its frame. */
export const ancestorsOf = (design: Design, parentId: string): string[] => {
  const out: string[] = []
  for (let up: string | undefined = parentId; up && design.nodes[up]; up = design.nodes[up]?.parentId) out.push(up)
  return out
}

/** Whether a layer fits its layers: a group or a boolean, which has no size of its own. */
export const fitsItsLayers = (layer: { type: string } | undefined) =>
  layer?.type === 'group' || layer?.type === 'boolean'

/**
 * The box a group or a boolean fits its layers in: the unturned one around the layers it holds, each
 * as `boxOf` has it, leaving out those in `without` and any `boxOf` has none for; null when no
 * other is left.
 */
export function fitOf(
  design: Design,
  id: string,
  boxOf: (id: string) => Box | null | undefined,
  without: readonly string[] = [],
): Box | null {
  const kids = childIdsOf(design, id)
  const boxes: Box[] = []
  for (let i = 0; i < kids.length; i++) {
    const child = kids[i] as string
    if (without.length > 0 && without.includes(child)) continue
    const box = boxOf(child)
    if (box) boxes.push(box)
  }
  return boxes.length > 0 ? boundsOf(boxes) : null
}

/** Whether layers share one parent, as layers wrapped together in a new group, box or boolean must. */
export const shareParent = (design: Design, ids: readonly string[]) => {
  if (ids.length <= 1) return true
  const first = design.nodes[ids[0] as string]?.parentId
  for (let i = 1; i < ids.length; i++) {
    if (design.nodes[ids[i] as string]?.parentId !== first) return false
  }
  return true
}

export const isInside = (design: Design, id: string, maybeAncestor: string) => {
  for (let up: string | undefined = id; up; up = design.nodes[up]?.parentId) if (up === maybeAncestor) return true
  return false
}
