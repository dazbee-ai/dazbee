// Commands for design-level Variants (attaching/detaching Brand Feeds, design-local columns/rows,
// 3-tier Design & Frame overrides, and Frame background bindings).
import { z } from 'zod'

import {
  bindableEntry,
  type Design,
  type DesignVariants,
  FeedVariableType,
  fitsProperty,
  FrameBindableProperty,
  FrameId,
  hasDesignVariants,
  Id,
  isBrandRef,
  MAX_FEED_ROWS,
  MAX_FEED_VARIABLES,
  type Paint,
  valueKindOf,
  VariableRef,
  VariantCellValue,
} from '@dazbee/schema'

import type { StoreWrite } from '../store.ts'
import { frameProblem } from './checks.ts'
import { defineCommand } from './define.ts'

/** Binds or unbinds a frame's background fill colour or image fill to a variable ref. */
export const frameBind = defineCommand({
  name: 'frame.bind',
  description:
    'Binds a frame’s background fill colour or image fill to a brand kit token or variant variable, or unbinds it with null.',
  step: 'bind',
  batchable: true,
  setsBindings: true,
  input: z.strictObject({
    frameId: FrameId.describe('The frame whose background to bind or unbind.'),
    property: FrameBindableProperty.describe('The background property to bind: fill or image.'),
    ref: VariableRef.nullable().describe('The variable ref to bind to, or null to unbind.'),
    value: z.string().optional().describe('Optional fallback colour (#RRGGBBAA) or image asset id.'),
  }),
  check: ({ design }, { frameId, property, ref, value }) => {
    const problem = frameProblem(design, frameId)
    if (problem) return problem
    if (ref && isBrandRef(ref) && value === undefined) return 'binding needs the value the token has now'
    if (value !== undefined && !fitsProperty(property, value)) return valueKindOf(property).unfit
    return undefined
  },
  apply: ({ w, design }, { frameId, property, ref, value }) => {
    if (!design.frames[frameId]) return
    if (ref) w.setFrameBinding(frameId, property, ref)
    else w.unsetFrameBinding(frameId, property)

    if (value === undefined) return
    const entry = bindableEntry(property)
    let props: Record<string, unknown> = { fills: (w.field('frame', frameId, 'fills') as Paint[] | undefined) ?? [] }
    if (ref && entry.added && entry.read(props) === undefined)
      props = { fills: [...((props.fills ?? []) as unknown[]), entry.added(value)] }
    w.set('frame', frameId, 'fills', entry.write(props, value).fills)
  },
})

/** Attaches a reusable Brand Feed to this design without mutating the Brand Feed. */
export const variantsAttachFeed = defineCommand({
  name: 'variants.attachFeed',
  description: 'Connects a reusable Brand Feed to this design, optionally clearing previous overrides.',
  step: 'editVariants',
  input: z.strictObject({
    feedId: Id.describe('The Brand Feed id to attach.'),
    clearOverrides: z.boolean().optional().describe('When true, clears previous design and frame overrides.'),
  }),
  apply: ({ w, design }, { feedId, clearOverrides }) => {
    const next = readVariants(design)
    next.feedId = feedId
    if (clearOverrides) {
      delete next.designOverrides
      delete next.frameOverrides
    }
    writeVariants(w, next)
  },
})

/** Detaches the Brand Feed from this design, keeping or clearing local rows and overrides. */
export const variantsDetachFeed = defineCommand({
  name: 'variants.detachFeed',
  description: 'Disconnects the Brand Feed from this design.',
  step: 'editVariants',
  input: z.strictObject({
    clearAll: z.boolean().optional().describe('When true, also clears local columns, local rows and overrides.'),
  }),
  apply: ({ w, design }, { clearAll }) => {
    if (clearAll) {
      writeVariants(w, undefined)
      return
    }
    const next = readVariants(design)
    delete next.feedId
    writeVariants(w, next)
  },
})

/** Sets a Design override (all frames) or Frame override (one specific frame) for one cell. */
export const variantsSetOverride = defineCommand({
  name: 'variants.setOverride',
  description: 'Sets a Design override (all frames) or Frame override (one frame) for a variant variable cell.',
  step: 'editVariants',
  input: z.strictObject({
    variantId: Id.describe('The variant row id.'),
    frameId: FrameId.optional().describe(
      'When set, writes a Frame override for this frame; otherwise a Design override.',
    ),
    variableId: Id.describe('The variable id.'),
    value: VariantCellValue.describe('The overridden cell value (string, boolean, or null to clear).'),
  }),
  check: ({ design }, { frameId }) => (frameId ? frameProblem(design, frameId) : undefined),
  apply: ({ w, design }, { variantId, frameId, variableId, value }) => {
    const next = readVariants(design)
    if (frameId) {
      const byVariant = { ...(next.frameOverrides ?? {}) }
      const byFrame = { ...(byVariant[variantId] ?? {}) }
      byFrame[frameId] = { ...(byFrame[frameId] ?? {}), [variableId]: value }
      byVariant[variantId] = byFrame
      next.frameOverrides = byVariant
    } else {
      const byVariant = { ...(next.designOverrides ?? {}) }
      byVariant[variantId] = { ...(byVariant[variantId] ?? {}), [variableId]: value }
      next.designOverrides = byVariant
    }
    writeVariants(w, next)
  },
})

/** Resets a Frame override back to Design/Feed, or resets both Design and Frame overrides back to Feed. */
export const variantsResetOverride = defineCommand({
  name: 'variants.resetOverride',
  description:
    'Resets a Frame override (when frameId is given) or resets both Design and Frame overrides for a cell back to the Brand Feed.',
  step: 'editVariants',
  input: z.strictObject({
    variantId: Id.describe('The variant row id.'),
    frameId: FrameId.optional().describe(
      'When set, clears only this frame’s override; omitted clears Design and all Frame overrides.',
    ),
    variableId: Id.describe('The variable id to reset.'),
  }),
  apply: ({ w, design }, { variantId, frameId, variableId }) => {
    const next = readVariants(design)
    if (frameId) {
      const byFrame = next.frameOverrides?.[variantId]
      const cellMap = withoutKey(byFrame?.[frameId], variableId)
      const nextByFrame = cellMap ? { ...byFrame, [frameId]: cellMap } : withoutKey(byFrame, frameId)
      const nextFrameOverrides = nextByFrame
        ? { ...next.frameOverrides, [variantId]: nextByFrame }
        : withoutKey(next.frameOverrides, variantId)
      if (nextFrameOverrides) next.frameOverrides = nextFrameOverrides
      else delete next.frameOverrides
    } else {
      const nextDesignRow = withoutKey(next.designOverrides?.[variantId], variableId)
      const nextDesignOverrides = nextDesignRow
        ? { ...next.designOverrides, [variantId]: nextDesignRow }
        : withoutKey(next.designOverrides, variantId)
      if (nextDesignOverrides) next.designOverrides = nextDesignOverrides
      else delete next.designOverrides

      clearSizeOverrides(next, variantId, variableId)
    }
    writeVariants(w, next)
  },
})

/** Promotes a Frame override to a Design override ("Apply to all frames") and removes the Frame override. */
export const variantsPromoteOverride = defineCommand({
  name: 'variants.promoteOverride',
  description: 'Promotes a Frame override to a Design override across all frames and clears the Frame override.',
  step: 'editVariants',
  input: z.strictObject({
    variantId: Id.describe('The variant row id.'),
    frameId: FrameId.describe('The frame whose override to promote.'),
    variableId: Id.describe('The variable id to promote.'),
  }),
  check: ({ design }, { variantId, frameId, variableId }) => {
    const vars = design.meta.variants?.frameOverrides?.[variantId]?.[frameId]
    if (!vars || !Object.hasOwn(vars, variableId)) return 'there is no frame override to promote'
    return undefined
  },
  apply: ({ w, design }, { variantId, frameId, variableId }) => {
    const current = design.meta.variants?.frameOverrides?.[variantId]?.[frameId]
    if (!current || !Object.hasOwn(current, variableId)) return
    const value = current[variableId]
    if (value === undefined) return
    const next = readVariants(design)
    next.designOverrides = {
      ...(next.designOverrides ?? {}),
      [variantId]: { ...(next.designOverrides?.[variantId] ?? {}), [variableId]: value },
    }
    clearSizeOverrides(next, variantId, variableId)
    writeVariants(w, next)
  },
})

/** Adds or updates a design-local variable column (never mutating a connected Brand Feed). */
export const variantsUpsertLocalVariable = defineCommand({
  name: 'variants.upsertLocalVariable',
  description: 'Adds or updates a design-local variable column without changing the shared Brand Feed.',
  step: 'editVariants',
  input: z.strictObject({
    id: Id.describe('The variable id.'),
    name: z.string().trim().min(1).max(80).describe('The display name of the variable.'),
    type: FeedVariableType.describe('The variable type: text, image, color or boolean.'),
  }),
  check: ({ design }, { id }) => {
    const existing = design.meta.variants?.localVariables ?? []
    if (!existing.some((v) => v.id === id) && existing.length >= MAX_FEED_VARIABLES)
      return `a design holds at most ${MAX_FEED_VARIABLES} local variables`
    return undefined
  },
  apply: ({ w, design }, { id, name, type }) => {
    const next = readVariants(design)
    const list = [...(next.localVariables ?? [])]
    const index = list.findIndex((v) => v.id === id)
    if (index >= 0) list[index] = { id, name, type }
    else list.push({ id, name, type })
    next.localVariables = list
    writeVariants(w, next)
  },
})

/** Removes a design-local variable column and cleans up its local values and overrides. */
export const variantsRemoveLocalVariable = defineCommand({
  name: 'variants.removeLocalVariable',
  description: 'Removes a design-local variable column and its stored values/overrides.',
  step: 'editVariants',
  input: z.strictObject({
    id: Id.describe('The local variable id to remove.'),
  }),
  apply: ({ w, design }, { id }) => {
    const next = readVariants(design)
    const list = (next.localVariables ?? []).filter((v) => v.id !== id)
    if (list.length > 0) next.localVariables = list
    else delete next.localVariables
    if (next.localRows) {
      next.localRows = next.localRows.map((row) => ({
        ...row,
        values: withoutKey(row.values, id) ?? {},
      }))
    }
    if (next.designOverrides) {
      const cleaned: Record<string, Record<string, VariantCellValue>> = {}
      for (const [vId, vars] of Object.entries(next.designOverrides)) {
        const rest = withoutKey(vars, id)
        if (rest) cleaned[vId] = rest
      }
      if (Object.keys(cleaned).length > 0) next.designOverrides = cleaned
      else delete next.designOverrides
    }
    if (next.frameOverrides) {
      const cleaned: Record<string, Record<string, Record<string, VariantCellValue>>> = {}
      for (const [vId, byFrame] of Object.entries(next.frameOverrides)) {
        const cleanedFrames: Record<string, Record<string, VariantCellValue>> = {}
        for (const [fId, vars] of Object.entries(byFrame)) {
          const rest = withoutKey(vars, id)
          if (rest) cleanedFrames[fId] = rest
        }
        if (Object.keys(cleanedFrames).length > 0) cleaned[vId] = cleanedFrames
      }
      if (Object.keys(cleaned).length > 0) next.frameOverrides = cleaned
      else delete next.frameOverrides
    }
    writeVariants(w, next)
  },
})

/** Adds or updates a design-local variant row (never mutating a connected Brand Feed). */
export const variantsUpsertLocalRow = defineCommand({
  name: 'variants.upsertLocalRow',
  description: 'Adds or updates a design-local variant row without changing the shared Brand Feed.',
  step: 'editVariants',
  input: z.strictObject({
    id: Id.describe('The local variant row id.'),
    values: z.record(Id, VariantCellValue).describe('Cell values keyed by variable id.'),
  }),
  check: ({ design }, { id }) => {
    const existing = design.meta.variants?.localRows ?? []
    if (!existing.some((r) => r.id === id) && existing.length >= MAX_FEED_ROWS)
      return `a design holds at most ${MAX_FEED_ROWS} local rows`
    return undefined
  },
  apply: ({ w, design }, { id, values }) => {
    const next = readVariants(design)
    const rows = [...(next.localRows ?? [])]
    const index = rows.findIndex((r) => r.id === id)
    if (index >= 0) rows[index] = { id, values }
    else rows.push({ id, values })
    next.localRows = rows
    writeVariants(w, next)
  },
})

/** Removes a design-local variant row and its overrides. */
export const variantsRemoveLocalRow = defineCommand({
  name: 'variants.removeLocalRow',
  description: 'Removes a design-local variant row and any overrides scoped to it.',
  step: 'editVariants',
  input: z.strictObject({
    id: Id.describe('The local variant row id to remove.'),
  }),
  apply: ({ w, design }, { id }) => {
    const next = readVariants(design)
    const rows = (next.localRows ?? []).filter((r) => r.id !== id)
    if (rows.length > 0) next.localRows = rows
    else delete next.localRows
    const nextDesign = withoutKey(next.designOverrides, id)
    if (nextDesign) next.designOverrides = nextDesign
    else delete next.designOverrides
    const nextFrame = withoutKey(next.frameOverrides, id)
    if (nextFrame) next.frameOverrides = nextFrame
    else delete next.frameOverrides
    writeVariants(w, next)
  },
})

/** Writes `next` into `meta.variants`, unsetting the key when empty so undo/redo stays minimal. */
function writeVariants(w: StoreWrite, next: DesignVariants | undefined) {
  w.setMeta('variants', next && hasDesignVariants(next) ? next : undefined)
}

/** Shallowly clones `design.meta.variants` (never mutating stored records in place). */
function readVariants(design: Design): DesignVariants {
  return design.meta.variants ? { ...design.meta.variants } : {}
}

/** Removes an entry from a nested record, pruning empty parents cleanly. */
function withoutKey<T>(map: Readonly<Record<string, T>> | undefined, key: string): Record<string, T> | undefined {
  if (!map || !Object.hasOwn(map, key)) return map ? { ...map } : undefined
  const entries = Object.entries(map).filter(([k]) => k !== key)
  return entries.length > 0 ? Object.fromEntries(entries) : undefined
}

function clearSizeOverrides(next: DesignVariants, variantId: string, variableId: string) {
  const byFrame = next.frameOverrides?.[variantId]
  if (!byFrame) return
  const remaining: Record<string, Record<string, VariantCellValue>> = {}
  for (const [id, values] of Object.entries(byFrame)) {
    const kept = withoutKey(values, variableId)
    if (kept) remaining[id] = kept
  }
  const frames = Object.keys(remaining).length
    ? { ...next.frameOverrides, [variantId]: remaining }
    : withoutKey(next.frameOverrides, variantId)
  if (frames) next.frameOverrides = frames
  else delete next.frameOverrides
}
